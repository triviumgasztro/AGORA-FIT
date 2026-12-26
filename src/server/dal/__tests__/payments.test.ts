import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import { activePaymentProvider, buildPaymentRequest, type PaymentEvent, type PaymentProvider } from "@/server/payments/provider";
import { handlePaymentWebhook } from "@/server/payments/webhook";
import { activeInvoiceIssuer, buildInvoiceDraft, sellerFromEnv, type InvoiceSource } from "@/server/invoicing/draft";
import { paymentOverview } from "@/server/dal/admin-payments";
import * as A from "@/server/dal/admin-orders";
import { POST } from "@/app/api/fizetes/webhook/route";
import { todayIso } from "@/lib/ordering/calendar";

vi.mock("server-only", () => ({}));

/*
 * H7 (2026-12-26): online payment and invoicing – integration points, no provider. Checked:
 *   – without a provider nothing starts and the webhook changes nothing (503);
 *   – a verified provider event (here from a TEST DOUBLE that exists only in this file – the product has no
 *     provider that reports success) is applied once, only with the exact amount and currency, only to an order that
 *     waits for payment; everything else is only recorded, with the reason;
 *   – nobody but the webhook (system context) records an event; only the admin reads them;
 *   – the invoice draft refuses while a VAT rate, the seller's or the buyer's data is missing. The VAT rates below
 *     are TEST VALUES that exercise the arithmetic only – not the restaurant's rates (decision D3, accountant).
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = todayIso(Date.now());
const u = {} as Record<"admin" | "bence" | "trainer" | "kitchen", AuthUser>;

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const as = (user: AuthUser, q: SQL) =>
  withContext(conn.db, contextOf(user), async (tx) => (await tx.execute(q)).rows as Record<string, unknown>[]).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
  });

/** TEST DOUBLE – exists only here. Accepts a body as valid when the test header says so. */
const testProvider: PaymentProvider = {
  id: "teszt",
  async startPayment() {
    throw new Error("A tesztdublőr nem indít fizetést.");
  },
  async verifyWebhook(body, headers) {
    if (headers.get("x-teszt-alairas") !== "ervenyes") throw new Error("aláírás");
    const e = JSON.parse(body) as PaymentEvent | { type: "egyeb" };
    return "type" in e ? null : e;
  },
};
const hook = (e: Partial<PaymentEvent> | { type: "egyeb" }, signature = "ervenyes") =>
  handlePaymentWebhook(conn.db, JSON.stringify(e), new Headers({ "x-teszt-alairas": signature }), {}, testProvider);
const order = async (n: string) =>
  (await sys(sql`select id, total, status::text as status, payment_status::text as payment from orders where number = ${n}`))[0] as {
    id: number;
    total: number;
    status: string;
    payment: string;
  };
const events = async () => Number((await sys(sql`select count(*)::int as n from payment_events`))[0].n);

let waiting = ""; // a demo order that waits for payment

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.admin = await login("admin@example.hu");
  u.bence = await login("toth.bence@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
  u.kitchen = await login("konyha@example.hu");
  waiting = String((await sys(sql`select number from orders where payment_status = 'fizetesre_var' and status <> 'lemondva' order by id limit 1`))[0].number);
}, 180_000);

afterAll(async () => {
  await conn?.close();
});

describe("szolgáltató nélkül", () => {
  it("nincs szolgáltató: online fizetés nem indul; ismeretlen név sem kapcsol be semmit", () => {
    expect(activePaymentProvider({})).toMatchObject({ ok: false, reason: "nincs_szolgaltato" });
    expect(activePaymentProvider({ PAYMENT_PROVIDER: "barion" })).toMatchObject({ ok: false, reason: "ismeretlen_szolgaltato" });
    expect(activeInvoiceIssuer({})).toMatchObject({ ok: false });
    expect(activeInvoiceIssuer({ INVOICE_PROVIDER: "szamlazz" })).toMatchObject({ ok: false });
  });

  it("a webhook 503-mal válaszol, és semmit nem változtat (a valódi útvonalon át is)", async () => {
    const before = await order(waiting);
    const r = await handlePaymentWebhook(conn.db, JSON.stringify({ providerRef: "x", kind: "fizetve", orderNumber: waiting, amount: before.total, currency: "HUF" }), new Headers(), {});
    expect(r.status).toBe(503);
    const res = await POST(new Request("https://preview.example.hu/api/fizetes/webhook", { method: "POST", body: "{}" }));
    expect(res.status).toBe(503);
    expect(await events()).toBe(0);
    expect(await order(waiting)).toEqual(before);
  });

  it("fizetési kérés: a tárolt végösszeg, forintban; lemondott, fizetett vagy 0 Ft-os rendelésre nem", () => {
    const base = { number: "AF-2026-0001", status: "visszaigazolva", paymentStatus: "fizetesre_var", total: 12340 };
    expect(buildPaymentRequest(base, "https://agora.example.hu")).toEqual({
      ok: true,
      request: {
        orderNumber: "AF-2026-0001",
        amount: 12340,
        currency: "HUF",
        description: "AGORA FIT rendelés AF-2026-0001",
        returnUrl: "https://agora.example.hu/rendeleseim?rendeles=AF-2026-0001",
      },
    });
    expect(buildPaymentRequest({ ...base, status: "lemondva" }, "https://agora.example.hu").ok).toBe(false);
    expect(buildPaymentRequest({ ...base, paymentStatus: "fizetve" }, "https://agora.example.hu").ok).toBe(false);
    expect(buildPaymentRequest({ ...base, total: 0 }, "https://agora.example.hu").ok).toBe(false);
    expect(buildPaymentRequest(base, "http://agora.example.hu").ok).toBe(false);
  });
});

describe("szolgáltatói esemény (tesztdublőrrel)", () => {
  it("érvénytelen aláírás: 400, semmi nem íródik; nem fizetési esemény: 200, semmi nem íródik", async () => {
    expect((await hook({ providerRef: "r0", kind: "fizetve", orderNumber: waiting, amount: 1, currency: "HUF" }, "hamis")).status).toBe(400);
    expect((await hook({ type: "egyeb" })).status).toBe(200);
    expect(await events()).toBe(0);
  });

  it("eltérő összeg vagy pénznem, ismeretlen rendelés, sikertelen fizetés: csak rögzítve, okkal", async () => {
    const o = await order(waiting);
    expect(await hook({ providerRef: "r1", kind: "fizetve", orderNumber: waiting, amount: o.total - 1, currency: "HUF" })).toEqual({ status: 200, body: "rogzitve" });
    expect(await hook({ providerRef: "r2", kind: "fizetve", orderNumber: waiting, amount: o.total, currency: "EUR" })).toEqual({ status: 200, body: "rogzitve" });
    expect(await hook({ providerRef: "r3", kind: "fizetve", orderNumber: "AF-1999-9999", amount: 1000, currency: "HUF" })).toEqual({ status: 200, body: "rogzitve" });
    expect(await hook({ providerRef: "r4", kind: "sikertelen", orderNumber: waiting, amount: o.total, currency: "HUF" })).toEqual({ status: 200, body: "rogzitve" });
    expect((await sys(sql`select provider_ref, result, reason from payment_events order by id`)).map((r) => [r.provider_ref, r.result, r.reason])).toEqual([
      ["r1", "rogzitve", "osszeg_elter"],
      ["r2", "rogzitve", "penznem_elter"],
      ["r3", "rogzitve", "ismeretlen_rendeles"],
      ["r4", "rogzitve", "sikertelen_fizetes"],
    ]);
    expect((await order(waiting)).payment).toBe("fizetesre_var");
  });

  it("pontos összeg: fizetve, naplózva a szolgáltatóval; ugyanaz az esemény másodszor nem hat; második fizetés sem", async () => {
    const o = await order(waiting);
    expect(await hook({ providerRef: "r5", kind: "fizetve", orderNumber: waiting, amount: o.total, currency: "HUF" })).toEqual({ status: 200, body: "alkalmazva" });
    expect((await order(waiting)).payment).toBe("fizetve");
    const [h] = await sys(sql`select from_payment, to_payment, role, note from order_status_history where order_id = ${o.id} order by id desc limit 1`);
    expect(h).toMatchObject({ from_payment: "fizetesre_var", to_payment: "fizetve", role: "system", note: "Fizetési szolgáltató: teszt, azonosító: r5" });
    expect(await hook({ providerRef: "r5", kind: "fizetve", orderNumber: waiting, amount: o.total, currency: "HUF" })).toEqual({ status: 200, body: "ismetelt" });
    expect(await hook({ providerRef: "r6", kind: "fizetve", orderNumber: waiting, amount: o.total, currency: "HUF" })).toEqual({ status: 200, body: "rogzitve" });
    expect((await sys(sql`select reason from payment_events where provider_ref = 'r6'`))[0].reason).toBe("nem_var_fizetesre");
    expect(Number((await sys(sql`select count(*)::int as n from audit_log where action = 'fizetesi_esemeny'`))[0].n)).toBe(6);
  });

  it("lemondott rendelés: a fizetés nem alkalmazható, csak rögzítve (visszatérítés kézi)", async () => {
    const [c] = await sys(sql`select o.number from orders o where o.payment_status = 'fizetesre_var' and o.status <> 'lemondva' and o.number <> ${waiting} order by o.id limit 1`);
    const n = String(c.number);
    const o = await order(n);
    expect((await A.cancelOrder(conn.db, u.admin, o.id, "teszt")).ok).toBe(true);
    const after = await order(n);
    expect(await hook({ providerRef: "r7", kind: "fizetve", orderNumber: n, amount: o.total, currency: "HUF" })).toEqual({ status: 200, body: "rogzitve" });
    expect((await sys(sql`select reason from payment_events where provider_ref = 'r7'`))[0].reason).toBe("lemondott_rendeles");
    expect(await order(n)).toEqual(after);
  });
});

describe("jogosultság", () => {
  it("eseményt csak a webhook rögzíthet: vendég, edző, konyha nem hívhatja; az admin sem", async () => {
    for (const who of [u.bence, u.trainer, u.kitchen]) {
      await expect(as(who, sql`select app_payment_event('teszt', 'x', 'fizetve', ${waiting}, 1, 'HUF')`)).rejects.toThrow(/permission denied/);
      await expect(as(who, sql`select id from payment_events limit 1`)).rejects.toThrow(/permission denied/);
    }
    await expect(as(u.admin, sql`select app_payment_event('teszt', 'x', 'fizetve', ${waiting}, 1, 'HUF')`)).rejects.toThrow(/webhookja rögzíthet/);
    expect((await as(u.admin, sql`select id from payment_events`)).length).toBeGreaterThan(0);
    await expect(as(u.admin, sql`update payment_events set result = 'alkalmazva'`)).rejects.toThrow(/permission denied/);
    await expect(as(u.admin, sql`delete from payment_events`)).rejects.toThrow(/permission denied/);
  });

  it("az admin rendelési oldala: szolgáltató nincs, az események, a számla hiányzó feltételei; más nem olvashatja", async () => {
    const o = await order(waiting);
    const p = (await paymentOverview(conn.db, u.admin, o.id, {}))!;
    expect(p.provider).toEqual({ configured: false, message: "Online fizetés nincs bekötve: a fizetést az admin rögzíti." });
    expect(p.events.map((e) => e.result)).toEqual(["rogzitve", "rogzitve", "rogzitve", "alkalmazva", "rogzitve"]);
    expect(p.invoice.issuer.configured).toBe(false);
    expect(p.invoice.missing).toEqual(expect.arrayContaining(["ÁFA-kulcs: étel (könyvelő)", "Eladó adatai: név, adószám, cím", "Vevő számlázási címe"]));
    for (const who of [u.bence, u.trainer, u.kitchen]) await expect(paymentOverview(conn.db, who, o.id, {})).rejects.toThrow();
  });
});

describe("számlavázlat (szolgáltató nélkül, tesztértékekkel)", () => {
  const src: InvoiceSource = {
    orderNumber: "AF-2026-0002",
    total: 2 * 3490 + 1290 + 300 + 990 - 500,
    lines: [
      { description: "Ebéd", quantity: 2, unitGross: 3490 },
      { description: "Uzsonna", quantity: 1, unitGross: 1290 },
    ],
    packagingTotal: 300,
    deliveryTotal: 990,
    discountTotal: 500,
    buyer: { name: "Próba Vendég", billingAddress: "2800 Tatabánya, Próba utca 1.", taxNumber: null },
  };
  const seller = { name: "Teszt Eladó", taxNumber: "00000000-0-00", address: "Teszt cím" };

  it("hiányzó ÁFA-kulcs, eladó vagy vevő: nem készül vázlat, a hiány megnevezve", () => {
    expect(buildInvoiceDraft(src, { vatRates: { etel: null, csomagolas: null, kiszallitas: null }, seller: null })).toEqual({
      ok: false,
      missing: ["ÁFA-kulcs: étel (könyvelő)", "ÁFA-kulcs: csomagolás (könyvelő)", "ÁFA-kulcs: kiszállítás (könyvelő)", "Eladó adatai: név, adószám, cím"],
    });
    expect(buildInvoiceDraft({ ...src, buyer: { ...src.buyer, billingAddress: null } }, { vatRates: { etel: 0.1, csomagolas: 0.2, kiszallitas: 0.2 }, seller })).toEqual({
      ok: false,
      missing: ["Vevő számlázási címe"],
    });
    expect(sellerFromEnv({ INVOICE_SELLER_NAME: "x" })).toBeNull();
  });

  it("minden adattal (TESZTÉRTÉKEK): a tételek a tárolt bruttó árak, az összeg egyezik; eltérés esetén nincs vázlat", () => {
    const r = buildInvoiceDraft(src, { vatRates: { etel: 0.1, csomagolas: 0.2, kiszallitas: 0.2 }, seller });
    if (!r.ok) throw new Error(r.missing.join());
    expect(r.draft.lines.map((l) => [l.description, l.gross, l.vatCategory])).toEqual([
      ["Ebéd", 6980, "etel"],
      ["Uzsonna", 1290, "etel"],
      ["Csomagolás", 300, "csomagolas"],
      ["Kiszállítás", 990, "kiszallitas"],
    ]);
    expect(r.draft.total).toBe(src.total);
    expect(buildInvoiceDraft({ ...src, total: src.total + 1 }, { vatRates: { etel: 0.1, csomagolas: 0.2, kiszallitas: 0.2 }, seller }).ok).toBe(false);
  });
});
