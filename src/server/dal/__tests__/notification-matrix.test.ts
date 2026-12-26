import { forcedToday, pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, createSession, registerCustomer, resolveSession, type AuthUser } from "@/server/auth/core";
import { requestPasswordReset } from "@/server/auth/reset";
import { cancelMyOrder, getOrderContext, placeMyOrder, quoteMyOrder, type OrderRequest } from "@/server/dal/orders";
import { saveMyHealthProfile } from "@/server/dal/allergies";
import * as A from "@/server/dal/admin-orders";
import * as H from "@/server/dal/admin-holds";
import * as K from "@/server/dal/admin-kinalat";
import * as R from "@/server/dal/admin-refunds";
import * as U from "@/server/dal/diet-uploads";
import * as N from "@/server/dal/notifications";
import { assignTrainer } from "@/server/dal/admin";
import { sendInvite } from "@/server/dal/trainer";
import { setDietStatus } from "@/server/dal/trainer-diets";
import { deliverPending } from "@/server/notifications/deliver";
import { NOTIFICATION_EVENTS, renderNotification, type NotificationEvent } from "@/server/notifications/templates";
import { addDays, todayIso } from "@/lib/ordering/calendar";

/*
 * H6 (2026-12-26): who is told what, and how – every notification event, for the guest, the trainer, the admin and
 * the kitchen, each caused by the real action on the demo data.
 *
 *   – the matrix: every (event, recipient's role, channel) is one the documentation lists (docs/ertesitesek.md);
 *     staff and kitchen notices are in-app only ("belso"), never e-mail;
 *   – every event occurs at least once here;
 *   – the kitchen is told a short guest label only (no name, price or payment); the trainer no price, payment or contact;
 *   – every message renders for its audience;
 *   – delivery in Preview mode sends nothing: no real e-mail leaves (no provider is integrated – decision pending);
 *   – each user's inbox holds only their own messages.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const SITE = "https://preview.example.hu";
const today = forcedToday ?? todayIso(Date.now());
const u = {} as Record<"admin" | "bence" | "eszter" | "szabo" | "molnar" | "kitchen", AuthUser>;
let baseline = 0;
let mark = 0;

type Role = "ugyfel" | "edzo" | "admin" | "konyha" | "kulso";
type Channel = "varakozik" | "belso";
/** The documented matrix: for each event, who gets it and how (varakozik = e-mail and inbox, belso = inbox only). */
const MATRIX: Record<NotificationEvent, Partial<Record<Role, Channel>>> = {
  regisztracio: { ugyfel: "varakozik" },
  rendeles_leadva: { ugyfel: "varakozik" },
  rendeles_allapot: { ugyfel: "varakozik" },
  rendeles_lemondva: { ugyfel: "varakozik", admin: "belso", konyha: "belso" },
  edzoi_meghivo: { kulso: "varakozik" },
  etrend_kozzeteve: { ugyfel: "varakozik" },
  jelszo_visszaallitas: { ugyfel: "varakozik" },
  tetel_visszatartva: { ugyfel: "varakozik", konyha: "belso" },
  tetel_feloldva: { ugyfel: "varakozik", konyha: "belso" },
  tetel_lemondva: { ugyfel: "varakozik" },
  etel_csere: { ugyfel: "varakozik" },
  edzo_hozzarendelve: { ugyfel: "varakozik", edzo: "varakozik" },
  recept_visszavonva: { ugyfel: "belso", edzo: "varakozik" },
  uj_rendeles: { admin: "belso" },
  allergen_problema: { admin: "belso" },
  visszaterites: { ugyfel: "varakozik" },
  etrend_feltoltes: { admin: "belso", ugyfel: "belso" },
  nap_lemondva: { ugyfel: "varakozik", admin: "belso", konyha: "belso" },
};
const KITCHEN_KEYS = new Set(["audience", "orderNumber", "firstDate", "lastDate", "date", "slot", "meal", "kind", "mealCount", "guestLabel"]);
/** Never in a trainer's message: money and contact data. (The guest's name is: the trainer sees their own guests.) */
const MONEY_OR_CONTACT = ["total", "value", "amount", "payment", "price", "email", "phone"];

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
interface Row {
  id: number;
  event: NotificationEvent;
  role: Role;
  status: string;
  userId: number | null;
  payload: Record<string, unknown>;
}
const rowsAfter = async (id: number) =>
  (
    await sys(sql`select n.id, n.event::text as event, coalesce(us.role::text, 'kulso') as role, n.status::text as status, n.user_id as "userId", n.payload
      from notifications n left join users us on us.id = n.user_id where n.id > ${id} order by n.id`)
  ).map((r) => ({ ...r, id: Number(r.id) })) as Row[];
const lastId = async () => Number((await sys(sql`select coalesce(max(id), 0) as id from notifications`))[0].id);
/** What the step since the last mark wrote, as distinct "event role channel" triples. */
async function step(): Promise<string[]> {
  const rows = await rowsAfter(mark);
  mark = await lastId();
  return [...new Set(rows.map((r) => `${r.event} ${r.role} ${r.status}`))].sort();
}
const orderId = async (n: string) => Number((await sys(sql`select id from orders where number = ${n}`))[0].id);
const customerId = async (email: string) => Number((await sys(sql`select c.id from customers c join users us on us.id = c.user_id where us.email = ${email}`))[0].id);

function request(choices: OrderRequest["choices"]): OrderRequest {
  return {
    choices,
    mode: "szemelyes_atvetel",
    frequency: "naponta",
    packaging: "komposztalhato",
    timeSlotId: "atvetel-17-20",
    address: { postalCode: "", city: "", street: "", note: "" },
    discount: "nincs",
    code: "",
  };
}
async function place(user: AuthUser, req: OrderRequest) {
  const ctx = await getOrderContext(conn.db, user);
  const q = await quoteMyOrder(conn.db, user, req);
  const r = await placeMyOrder(conn.db, user, { ...req, riskNoticeId: ctx.riskNotice?.id ?? 0, acceptRisk: true, acceptSevere: false, expectedTotal: q.quote?.total ?? 0 });
  if (!r.ok) throw new Error(JSON.stringify(r) + JSON.stringify(q.errors));
  return r.number;
}
async function freeDays(user: AuthUser, n: number) {
  const taken = new Set((await getOrderContext(conn.db, user)).taken.map((x) => x.split("|")[0]));
  const out: string[] = [];
  for (let day = addDays(today, 3); out.length < n; day = addDays(day, 1)) if (!taken.has(day)) out.push(day);
  return out;
}

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.admin = await login("admin@example.hu");
  u.bence = await login("toth.bence@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.szabo = await login("szabo.daniel@example.hu");
  u.molnar = await login("molnar.kata@example.hu");
  u.kitchen = await login("konyha@example.hu");
  baseline = await lastId();
  mark = baseline;
}, 180_000);

afterAll(async () => {
  await conn?.close();
});

let bOrder = "";
let bDays: string[] = [];
let allergen = "";
let originalAllergies: Record<string, string> = {};

describe("értesítési mátrix – eseményenként, valódi művelettel", () => {
  it("fiók: regisztráció, edzői meghívó, jelszó-visszaállítás, edző-hozzárendelés", async () => {
    const r = await registerCustomer(conn.db, {
      lastName: "Próba",
      firstName: "Értesítés",
      email: "ertesites.proba@proba.example",
      phone: "+36 30 000 0099",
      password: PASSWORD,
      passwordConfirm: PASSWORD,
      trainerCode: "",
      acceptTerms: true,
      acceptHealthData: true,
    });
    expect(r.ok).toBe(true);
    expect(await step()).toEqual(["regisztracio ugyfel varakozik"]);
    expect((await sendInvite(conn.db, u.szabo, "meghivott@proba.example", SITE)).ok).toBe(true);
    expect(await step()).toEqual(["edzoi_meghivo kulso varakozik"]);
    await requestPasswordReset(conn.db, "kovacs.eszter@example.hu", SITE);
    expect(await step()).toEqual(["jelszo_visszaallitas ugyfel varakozik"]);
    const molnar = Number((await sys(sql`select id from trainers where user_id = ${u.molnar.userId}`))[0].id);
    expect((await assignTrainer(conn.db, u.admin, await customerId("kovacs.eszter@example.hu"), molnar, "Próbaüzem (teszt)")).ok).toBe(true);
    expect(await step()).toEqual(["edzo_hozzarendelve edzo varakozik", "edzo_hozzarendelve ugyfel varakozik"]);
  });

  it("étrend: közzététel (visszavonáskor nem), feltöltött étrend beküldése és elbírálása", async () => {
    const [d] = await sys(sql`select d.id from diets d join customers c on c.id = d.customer_id join users us on us.id = c.user_id
      where us.email = 'toth.bence@example.hu' and d.status = 'jovahagyva' order by d.id limit 1`);
    expect((await setDietStatus(conn.db, u.szabo, Number(d.id), "piszkozat")).ok).toBe(true);
    expect(await step()).toEqual([]);
    expect((await setDietStatus(conn.db, u.szabo, Number(d.id), "jovahagyva")).ok).toBe(true);
    expect(await step()).toEqual(["etrend_kozzeteve ugyfel varakozik"]);

    const PDF = new Uint8Array([...Buffer.from("%PDF-1.4\n% teszt\n"), ...new Uint8Array(200).fill(32)]);
    const up = await U.startMyDietUpload(conn.db, u.eszter, { trainerName: "Külső Edző", trainerEmail: "", title: "Teszt étrend", validFrom: today, note: "" });
    if (!up.ok) throw new Error(up.error);
    expect((await U.addMyDietUploadFile(conn.db, u.eszter, up.value, "etrend.pdf", PDF)).ok).toBe(true);
    expect(await step()).toEqual([]);
    expect((await U.submitMyDietUpload(conn.db, u.eszter, up.value)).ok).toBe(true);
    expect(await step()).toEqual(["etrend_feltoltes admin belso"]);
    expect((await U.reviewDietUpload(conn.db, u.admin, up.value, "elutasitva", "Nem olvasható (teszt).", null)).ok).toBe(true);
    expect(await step()).toEqual(["etrend_feltoltes ugyfel belso"]);
  });

  it("rendelés: leadás, visszaigazolás, fizetés (nincs értesítés), egy nap lemondása az admin által", async () => {
    const ctx = await getOrderContext(conn.db, u.bence);
    const dish = ctx.menu.ebed.find((x) => x.blocked === null && x.allergens.length > 0);
    if (!dish) throw new Error("nincs allergént tartalmazó, rendelhető ebéd");
    allergen = dish.allergens[0];
    bDays = await freeDays(u.bence, 4);
    bOrder = await place(u.bence, request(bDays.map((date) => ({ date, slot: "ebed" as const, source: "etlap" as const, recipeId: dish.recipeId }))));
    const admins = Number((await sys(sql`select count(*)::int as n from users where role = 'admin' and active`))[0].n);
    const placed = await rowsAfter(mark);
    expect(placed.filter((r) => r.event === "uj_rendeles")).toHaveLength(admins);
    expect(await step()).toEqual(["rendeles_leadva ugyfel varakozik", "uj_rendeles admin belso"]);
    const id = await orderId(bOrder);
    expect((await A.setOrderStatus(conn.db, u.admin, id, "visszaigazolva")).ok).toBe(true);
    expect(await step()).toEqual(["rendeles_allapot ugyfel varakozik"]);
    expect((await A.setPaymentStatus(conn.db, u.admin, id, "fizetve")).ok).toBe(true);
    expect(await step()).toEqual([]);
    expect((await A.cancelOrderDay(conn.db, u.admin, id, bDays[3], "A vendég telefonon jelezte (teszt).")).ok).toBe(true);
    // Cancelled by the admin: the admins are not told about their own action; the kitchen is (confirmed, day ahead).
    expect(await step()).toEqual(["nap_lemondva konyha belso", "nap_lemondva ugyfel varakozik"]);
  });

  it("a vendég lemondja a visszaigazolt rendelését: vendég, admin, konyha", async () => {
    const days = await freeDays(u.eszter, 1);
    const ctx = await getOrderContext(conn.db, u.eszter);
    const dish = ctx.menu.ebed.find((x) => x.blocked === null)!;
    const n = await place(u.eszter, request([{ date: days[0], slot: "ebed", source: "etlap", recipeId: dish.recipeId }]));
    expect((await A.setOrderStatus(conn.db, u.admin, await orderId(n), "visszaigazolva")).ok).toBe(true);
    mark = await lastId();
    const r = await cancelMyOrder(conn.db, u.eszter, n, "Közbejött valami (teszt).");
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(await step()).toEqual(["rendeles_lemondva admin belso", "rendeles_lemondva konyha belso", "rendeles_lemondva ugyfel varakozik"]);
  });

  it("allergiaütközés: visszatartás, csere, tétel lemondása, feloldás; visszatérítés", async () => {
    const ctx = await getOrderContext(conn.db, u.bence);
    originalAllergies = Object.fromEntries(ctx.allergies.map((a) => [a.allergen, a.severity]));
    expect((await saveMyHealthProfile(conn.db, u.bence, { allergies: { ...originalAllergies, [allergen]: "allergia" }, dislikes: [], consent: true })).ok).toBe(true);
    const held = await step();
    expect(held).toEqual(expect.arrayContaining(["allergen_problema admin belso", "tetel_visszatartva konyha belso", "tetel_visszatartva ugyfel varakozik"]));
    const lines = (await sys(sql`select i.id, i.date::text as date, i.unit_price from order_items i join orders o on o.id = i.order_id
      where o.number = ${bOrder} and i.status = 'allergia_utkozes' order by i.date`)) as { id: number; date: string; unit_price: number }[];
    expect(lines.map((l) => l.date)).toEqual(bDays.slice(0, 3));

    const candidates = await H.listSwapCandidates(conn.db, u.admin, Number(lines[0].id));
    const safe = candidates.find((c) => c.problem === null);
    if (!safe) throw new Error("nincs cseréhez megfelelő étel");
    expect((await H.swapOrderItem(conn.db, u.admin, Number(lines[0].id), safe.recipeId, "A vendéggel egyeztetve (teszt).")).ok).toBe(true);
    expect(await step()).toEqual(["etel_csere ugyfel varakozik"]);

    expect((await H.cancelHeldItem(conn.db, u.admin, Number(lines[1].id), "A vendég nem kér helyette mást (teszt).")).ok).toBe(true);
    expect(await step()).toEqual(["tetel_lemondva ugyfel varakozik"]);

    expect((await saveMyHealthProfile(conn.db, u.bence, { allergies: originalAllergies, dislikes: [], consent: true })).ok).toBe(true);
    mark = await lastId();
    expect((await H.releaseHeldItem(conn.db, u.admin, Number(lines[2].id), "Az allergiát tévesen rögzítette (teszt).")).ok).toBe(true);
    expect(await step()).toEqual(["tetel_feloldva konyha belso", "tetel_feloldva ugyfel varakozik"]);

    const rid = await R.prepareRefund(conn.db, u.admin, await orderId(bOrder), Number(lines[1].id), Number(lines[1].unit_price), "Lemondott tétel (teszt).");
    if (!rid.ok) throw new Error(rid.error);
    expect(await step()).toEqual([]);
    expect((await R.closeRefund(conn.db, u.admin, rid.value, true, "átutalás (teszt, valódi pénzmozgás nincs)", "")).ok).toBe(true);
    expect(await step()).toEqual(["visszaterites ugyfel varakozik"]);
  });

  it("recept visszavonása: az edző e-mailt, a vendég belső értesítést kap", async () => {
    const [r] = await sys(sql`select dm.recipe_id from diet_meals dm join diets d on d.id = dm.diet_id join customers c on c.id = d.customer_id
      join users us on us.id = c.user_id where us.email = 'toth.bence@example.hu' and d.status = 'jovahagyva' and d.valid_to >= ${today}
      and dm.recipe_id is not null limit 1`);
    expect((await K.setRecipeStatus(conn.db, u.admin, Number(r.recipe_id), "archivalt")).ok).toBe(true);
    const got = await step();
    expect(got).toEqual(expect.arrayContaining(["recept_visszavonva edzo varakozik", "recept_visszavonva ugyfel belso"]));
    // Orders of that recipe may be held as well; nothing else.
    for (const t of got) expect(["recept_visszavonva", "tetel_visszatartva"]).toContain(t.split(" ")[0]);
  });
});

describe("értesítési mátrix – összesítés", () => {
  it("minden esemény előfordult, és mindegyik sor a dokumentált mátrixban van", async () => {
    const rows = await rowsAfter(baseline);
    expect(new Set(rows.map((r) => r.event))).toEqual(new Set(NOTIFICATION_EVENTS));
    for (const r of rows) expect(MATRIX[r.event][r.role], `${r.event} → ${r.role}`).toBe(r.status);
    // Staff and kitchen: never by e-mail.
    expect(rows.filter((r) => (r.role === "admin" || r.role === "konyha") && r.status !== "belso")).toEqual([]);
  });

  it("a konyha csak rövid vendégcímkét kap (nevet, árat, fizetést nem); az edző árat, fizetési adatot, elérhetőséget nem", async () => {
    const rows = await rowsAfter(baseline);
    for (const r of rows.filter((x) => x.role === "konyha")) for (const k of Object.keys(r.payload)) expect(KITCHEN_KEYS.has(k), `${r.event}: ${k}`).toBe(true);
    for (const r of rows.filter((x) => x.role === "edzo")) for (const k of MONEY_OR_CONTACT) expect(Object.keys(r.payload), `${r.event}`).not.toContain(k);
  });

  it("minden üzenet megjeleníthető a címzettjének (tárgy és szöveg, hiányzó érték nélkül)", async () => {
    for (const r of await rowsAfter(baseline)) {
      const m = renderNotification(r.event, r.payload);
      expect(m.subject.trim().length, r.event).toBeGreaterThan(0);
      expect(m.text.trim().length, r.event).toBeGreaterThan(0);
      expect(m.subject + m.text, `${r.event} → ${r.role}`).not.toMatch(/undefined|NaN|\[object Object\]/);
    }
  });

  it("mindenki csak a saját értesítéseit látja", async () => {
    for (const who of [u.bence, u.eszter, u.szabo, u.molnar, u.admin, u.kitchen]) {
      const mine = await N.listMyNotifications(conn.db, who);
      const ids = (await sys(sql`select id from notifications where user_id = ${who.userId}`)).map((r) => Number(r.id));
      expect(mine.items.length, who.email).toBeGreaterThan(0);
      for (const i of mine.items) expect(ids, who.email).toContain(i.id);
    }
  });

  it("Preview mód: semmi nem megy ki; a belső értesítés soha nem kerül átvitelre", async () => {
    const waiting = Number((await sys(sql`select count(*)::int as n from notifications where status = 'varakozik'`))[0].n);
    const r = await deliverPending(conn.db, { env: {} });
    expect(r).toEqual({ processed: waiting, failed: 0 });
    expect(await sys(sql`select distinct status::text as status, transport from notifications where status <> 'belso'`)).toEqual([{ status: "elfogva", transport: "preview" }]);
    expect(await sys(sql`select count(*)::int as n from notifications where status = 'elkuldve'`)).toEqual([{ n: 0 }]);
    expect(await sys(sql`select distinct transport from notifications where status = 'belso'`)).toEqual([{ transport: "" }]);
  });
});
