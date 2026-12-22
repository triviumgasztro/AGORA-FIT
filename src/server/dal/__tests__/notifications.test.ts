import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext, type DbContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, registerCustomer, resolveSession, type AuthUser } from "@/server/auth/core";
import { requestPasswordReset, resetPassword, resetTokenUsable } from "@/server/auth/reset";
import * as A from "@/server/dal/admin-orders";
import * as N from "@/server/dal/notifications";
import * as trainer from "@/server/dal/trainer";
import * as diets from "@/server/dal/trainer-diets";
import { deliverPending } from "@/server/notifications/deliver";
import { activeTransport, type Transport } from "@/server/notifications/transport";
import { renderNotification } from "@/server/notifications/templates";
import { todayIso } from "@/lib/ordering/calendar";

/*
 * Package 6: notifications. Every event writes its message to the outbox in the same transaction
 * (orders and diets by database triggers); the sender is provider-independent and in Preview mode
 * sends nothing. Password reset by a one-time link. Run on the demo data.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const SITE = "https://preview.example.hu";
const today = todayIso(Date.now());
const u = {} as Record<"admin" | "bence" | "eszter" | "szabo" | "konyha", AuthUser>;

async function login(email: string, password = PASSWORD) {
  const r = await authenticate(conn.db, email, password);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const raw = (ctx: DbContext, q: SQL) =>
  withContext(conn.db, ctx, async (tx) => (await tx.execute(q)).rows as Record<string, unknown>[]).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
  });
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const queued = (where: SQL) => sys(sql`select id, event, email, payload, status, user_id from notifications where ${where} order by id`);
const orderId = async (number: string) => (await sys(sql`select id from orders where number = ${number}`))[0].id as number;

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.admin = await login("admin@example.hu");
  u.bence = await login("toth.bence@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.szabo = await login("szabo.daniel@example.hu");
  u.konyha = await login("konyha@example.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("the outbox", () => {
  it("the demo data (system) queued nothing", async () => {
    expect(await sys(sql`select count(*)::int as n from notifications`)).toEqual([{ n: 0 }]);
  });

  it("only the admin reads it: not the guest, the trainer or the kitchen", async () => {
    for (const who of [u.bence, u.szabo, u.konyha]) {
      await expect(raw(contextOf(who), sql`select id from notifications`)).rejects.toThrow(/permission denied/);
      await expect(raw(contextOf(who), sql`select id from password_resets`)).rejects.toThrow(/permission denied/);
    }
    await expect(raw(contextOf(u.admin), sql`delete from notifications`)).rejects.toThrow(/permission denied/);
    await expect(raw(contextOf(u.admin), sql`select id from password_resets`)).resolves.toEqual([]);
    await expect(N.listNotifications(conn.db, u.bence, N.parseNotificationFilter({}))).rejects.toThrow();
  });

  it("registration queues a welcome message", async () => {
    const r = await registerCustomer(conn.db, {
      lastName: "Új",
      firstName: "Olga",
      email: "uj.olga@pelda.hu",
      phone: "+36 30 222 3333",
      password: "uj-olga-jelszo-1",
      passwordConfirm: "uj-olga-jelszo-1",
      trainerCode: "SZABO-D-24",
      acceptTerms: true,
      acceptHealthData: true,
    });
    expect(r.ok).toBe(true);
    const [n] = await queued(sql`event = 'regisztracio'`);
    expect(n).toMatchObject({ email: "uj.olga@pelda.hu", status: "varakozik" });
    const text = renderNotification("regisztracio", n.payload as Record<string, unknown>);
    expect(text.text).toContain("Kedves Olga!");
    expect(text.text).toContain("Szabó Dániel");
  });
});

describe("order events (database triggers)", () => {
  it("a state change tells the guest the new state, without the admin's internal note", async () => {
    const id = await orderId("AF-2026-0421");
    expect((await A.setOrderStatus(conn.db, u.admin, id, "visszaigazolva", "belső: telefonon egyeztetve")).ok).toBe(true);
    const [n] = await queued(sql`event = 'rendeles_allapot'`);
    expect(n.email).toBe("toth.bence@example.hu");
    expect(n.payload).toMatchObject({ orderNumber: "AF-2026-0421", from: "leadva", to: "visszaigazolva" });
    const m = renderNotification("rendeles_allapot", n.payload as Record<string, unknown>);
    expect(m.subject).toBe("Rendelésed állapota: Visszaigazolva – AF-2026-0421");
    expect(JSON.stringify(n.payload) + m.text).not.toContain("telefonon");
  });

  it("a payment-only change sends nothing; cancelling sends the cancellation (with the refund line if paid)", async () => {
    const id = await orderId("AF-2026-0421");
    const before = (await sys(sql`select count(*)::int as n from notifications`))[0].n;
    expect((await A.setPaymentStatus(conn.db, u.admin, id, "fizetve")).ok).toBe(true);
    expect((await sys(sql`select count(*)::int as n from notifications`))[0].n).toBe(before);
    expect((await A.cancelOrder(conn.db, u.admin, id, "belső ok, nem a vendégnek")).ok).toBe(true);
    const [n] = await queued(sql`event = 'rendeles_lemondva'`);
    expect(n.payload).toMatchObject({ orderNumber: "AF-2026-0421", to: "lemondva", payment: "visszateritesre_var" });
    const m = renderNotification("rendeles_lemondva", n.payload as Record<string, unknown>);
    expect(m.text).toContain("visszatérítjük");
    expect(m.text).not.toContain("belső ok");
  });
});

describe("diet published", () => {
  it("the guest is told when the trainer publishes (not when withdrawn)", async () => {
    const [d] = await sys(sql`
      select d.id, d.title from diets d join customers c on c.id = d.customer_id join users us on us.id = c.user_id
      where us.email = 'toth.bence@example.hu' and d.status = 'jovahagyva' order by d.id limit 1`);
    expect((await diets.setDietStatus(conn.db, u.szabo, d.id as number, "piszkozat")).ok).toBe(true);
    expect(await queued(sql`event = 'etrend_kozzeteve'`)).toEqual([]);
    expect((await diets.setDietStatus(conn.db, u.szabo, d.id as number, "jovahagyva")).ok).toBe(true);
    const [n] = await queued(sql`event = 'etrend_kozzeteve'`);
    expect(n.email).toBe("toth.bence@example.hu");
    expect(n.payload).toMatchObject({ dietTitle: d.title, trainerName: "Szabó Dániel" });
  });
});

describe("trainer invitation", () => {
  it("queues the database-written message with the trainer's own code and link, with limits", async () => {
    const r = await trainer.sendInvite(conn.db, u.szabo, " Leendo.Vendeg@Pelda.hu ", SITE);
    if (!r.ok) throw new Error(r.error);
    const [n] = await queued(sql`event = 'edzoi_meghivo'`);
    expect(n).toMatchObject({ email: "leendo.vendeg@pelda.hu", user_id: null });
    expect(n.payload).toMatchObject({ trainerName: "Szabó Dániel", code: "SZABO-D-24", link: `${SITE}/regisztracio?kod=SZABO-D-24` });
    expect(await trainer.sendInvite(conn.db, u.szabo, "leendo.vendeg@pelda.hu", SITE)).toEqual({ ok: false, error: "Erre a címre ma már küldtél meghívót." });
    expect(await trainer.sendInvite(conn.db, u.szabo, "kovacs.eszter@example.hu", SITE)).toEqual({
      ok: false,
      error: "Ezzel az e-mail-címmel már van fiók: kérd az AGORA-t, hogy rendelje hozzád.",
    });
    expect((await trainer.sendInvite(conn.db, u.szabo, "nem-email", SITE)).ok).toBe(false);
    expect((await trainer.sendInvite(conn.db, u.szabo, "masik@pelda.hu", "javascript:alert(1)")).ok).toBe(false);
    await expect(raw(contextOf(u.bence), sql`select app_trainer_invite('x@pelda.hu', ${SITE})`)).rejects.toThrow(/Meghívót csak edző küldhet/);
    await expect(trainer.sendInvite(conn.db, u.bence, "y@pelda.hu", SITE)).rejects.toThrow();
  });
});

describe("delivery", () => {
  it("Preview mode keeps every message here and sends nothing", async () => {
    expect(activeTransport({}).ok).toBe(true);
    const waiting = (await sys(sql`select count(*)::int as n from notifications where status = 'varakozik'`))[0].n as number;
    expect(waiting).toBeGreaterThan(0);
    const r = await deliverPending(conn.db, { env: {} });
    expect(r).toEqual({ processed: waiting, failed: 0 });
    // 0022: the staff's and the kitchen's in-app notices ("belso") are never handed to a transport: they stay as they
    // were written (this expectation counted every row before in-app notices existed).
    expect(await sys(sql`select distinct status, transport from notifications where status <> 'belso'`)).toEqual([{ status: "elfogva", transport: "preview" }]);
    expect(await sys(sql`select distinct transport, processed_at from notifications where status = 'belso'`)).toEqual(
      (await sys(sql`select 1 from notifications where status = 'belso' limit 1`)).length ? [{ transport: "", processed_at: null }] : [],
    );
    const list = await N.listNotifications(conn.db, u.admin, N.parseNotificationFilter({ esemeny: "rendeles_allapot" }));
    expect(list.preview).toBe(true);
    expect(list.rows.map((x) => x.subject)).toEqual(["Rendelésed állapota: Visszaigazolva – AF-2026-0421"]);
  });

  it("an unapproved provider never sends: the messages wait with the reason", async () => {
    await requestPasswordReset(conn.db, "kovacs.eszter@example.hu", SITE);
    const r = await deliverPending(conn.db, { env: { NOTIFY_TRANSPORT: "smtp" } });
    expect(r.processed).toBe(0);
    const [n] = await queued(sql`status = 'varakozik'`);
    expect(n).toBeTruthy();
    expect((await sys(sql`select error from notifications where id = ${n.id}`))[0].error).toMatch(/Nincs jóváhagyott e-mail-szolgáltató/);
  });

  it("a real provider (here a test double) gets the text, and the one-time link is then removed from the log", async () => {
    const sent: { to: string; subject: string; text: string }[] = [];
    const fake: Transport = { name: "teszt", delivers: true, send: async (m) => void sent.push(m) };
    await deliverPending(conn.db, { transport: fake });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("kovacs.eszter@example.hu");
    expect(sent[0].text).toMatch(/jelszo-visszaallitas\?token=/);
    const [n] = await queued(sql`event = 'jelszo_visszaallitas'`);
    expect(n.status).toBe("elkuldve");
    expect(n.payload).not.toHaveProperty("link");
  });
});

describe("password reset", () => {
  const tokenOf = async (email: string) => {
    const [n] = await sys(sql`select payload ->> 'link' as link from notifications where event = 'jelszo_visszaallitas' and email = ${email} order by id desc limit 1`);
    return new URL(n.link as string).searchParams.get("token")!;
  };

  it("sets a new password with the link once; the old password and the sessions stop working", async () => {
    await requestPasswordReset(conn.db, "Toth.Bence@example.hu ", SITE);
    const token = await tokenOf("toth.bence@example.hu");
    expect(await resetTokenUsable(conn.db, token)).toBe(true);
    expect(await resetPassword(conn.db, token, { next: "rovid", confirm: "rovid" })).toMatchObject({ ok: false });
    expect(await resetPassword(conn.db, token, { next: "uj-bence-jelszo-1", confirm: "masik-jelszo-12" })).toMatchObject({ ok: false, errors: { confirm: "A két jelszó nem egyezik." } });
    expect(await resetPassword(conn.db, token, { next: "uj-bence-jelszo-1", confirm: "uj-bence-jelszo-1" })).toEqual({ ok: true });
    expect((await authenticate(conn.db, "toth.bence@example.hu", "uj-bence-jelszo-1")).ok).toBe(true);
    expect((await authenticate(conn.db, "toth.bence@example.hu", PASSWORD)).ok).toBe(false);
    expect((await sys(sql`select count(*)::int as n from sessions where user_id = ${u.bence.userId}`))[0].n).toBe(0);
    expect(await resetTokenUsable(conn.db, token)).toBe(false);
    expect(await resetPassword(conn.db, token, { next: "harmadik-jelszo-1", confirm: "harmadik-jelszo-1" })).toMatchObject({ ok: false, errors: { form: expect.stringMatching(/lejárt/) } });
  });

  it("queues nothing for an unknown address, a staff account, or after three requests an hour", async () => {
    const count = async () => (await sys(sql`select count(*)::int as n from password_resets`))[0].n as number;
    const before = await count();
    await requestPasswordReset(conn.db, "nincs.ilyen@pelda.hu", SITE);
    await requestPasswordReset(conn.db, "admin@example.hu", SITE);
    await requestPasswordReset(conn.db, "konyha@example.hu", SITE);
    expect(await count()).toBe(before);
    for (let i = 0; i < 4; i++) await requestPasswordReset(conn.db, "uj.olga@pelda.hu", SITE);
    expect((await sys(sql`select count(*)::int as n from password_resets r join users us on us.id = r.user_id where us.email = 'uj.olga@pelda.hu'`))[0].n).toBe(3);
  });

  it("an expired link cannot be used", async () => {
    const later = new Date(Date.now() + 61 * 60_000);
    const token = await tokenOf("uj.olga@pelda.hu");
    expect(await resetTokenUsable(conn.db, token)).toBe(true);
    expect(await resetTokenUsable(conn.db, token, later)).toBe(false);
    expect((await resetPassword(conn.db, token, { next: "uj-olga-jelszo-2", confirm: "uj-olga-jelszo-2" }, later)).ok).toBe(false);
    expect(await resetTokenUsable(conn.db, "nem-letezo-token-ami-eleg-hosszu")).toBe(false);
  });
});
