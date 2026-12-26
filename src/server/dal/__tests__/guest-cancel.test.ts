import { forcedToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext, type DbContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import * as A from "@/server/dal/admin-orders";
import { cancelMyOrder, getMyOrderDetail } from "@/server/dal/orders";
import { todayIso } from "@/lib/ordering/calendar";
import { pinDatabaseToday } from "./test-clock";

/*
 * 0026: the guest cancels their own order by the admin's rule. Off by default with no deadline (none is invented);
 * only an admin sets it, with a basis, logged. The database decides (owner, state, payment, deadline) – also when
 * called directly. Prices stay as placed; the lines are cancelled, the guest, the admins (and for a confirmed order the
 * kitchen) are notified; a paid order waits for a refund. The deadline values used here are TEST DATA.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = forcedToday ?? todayIso(Date.now());
const u = {} as Record<"admin" | "bence" | "eszter" | "trainer" | "kitchen", AuthUser>;
const TEST_BASIS = "tesztadat – nem üzleti szabály";

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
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
const order = async (number: string) =>
  (await sys(sql`select id, status::text as status, payment_status::text as payment, total, first_date::text as first from orders where number = ${number}`))[0] as {
    id: number;
    status: string;
    payment: string;
    total: number;
    first: string;
  };
const prices = async (id: number) =>
  (await sys(sql`select string_agg(id || ':' || unit_price || 'x' || quantity, ',' order by id) as p, (select total from orders where id = ${id}) as t from order_items where order_id = ${id}`))[0];
const setRule = (enabled: boolean, days: number | null, confirmed = false, paid = false) =>
  A.setGuestCancelSettings(conn.db, u.admin, { enabled, minDaysBefore: days, allowConfirmed: confirmed, allowPaid: paid, basis: TEST_BASIS });
const plus = (n: number) => {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.admin = await login("admin@example.hu");
  u.bence = await login("toth.bence@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
  u.kitchen = await login("konyha@example.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("off by default: no deadline is invented", () => {
  // 2026-12-26: since 0031 the database starts with the approved rule (the day before, 12:00; cancel-rule.test.ts).
  // This file checks the switched-off state and the configurable rule of 0026, so it switches the rule off first –
  // an admin can do the same at any time. The checks themselves are unchanged.
  beforeAll(async () => {
    expect(await setRule(false, null)).toEqual({ ok: true, value: undefined });
  });

  it("starts switched off with no deadline; the guest sees no cancel option and cannot cancel, even directly", async () => {
    const s = await A.getGuestCancelSettings(conn.db, u.admin);
    expect(s).toMatchObject({ enabled: false, minDaysBefore: null, allowConfirmed: false, allowPaid: false });
    const d = await getMyOrderDetail(conn.db, u.eszter, "AF-2026-0419");
    expect(d?.cancel).toMatchObject({ allowed: false, code: "kikapcsolva" });
    const r = await cancelMyOrder(conn.db, u.eszter, "AF-2026-0419", "");
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/ügyfélszolgálat/) });
    const o = await order("AF-2026-0419");
    await expect(raw(contextOf(u.eszter), sql`select app_my_order_cancel(${o.id}, 'x')`)).rejects.toThrow(/ügyfélszolgálat/);
    expect((await order("AF-2026-0419")).status).toBe("leadva");
  });

  it("cannot be switched on without a deadline, nor changed without a basis; only an admin may set it", async () => {
    await expect(setRule(true, null)).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/határidőt/) });
    await expect(A.setGuestCancelSettings(conn.db, u.admin, { enabled: true, minDaysBefore: 3, allowConfirmed: false, allowPaid: false, basis: " " })).resolves.toMatchObject({
      ok: false,
      error: expect.stringMatching(/alapját/),
    });
    await expect(setRule(true, 61)).resolves.toMatchObject({ ok: false });
    for (const who of [u.eszter, u.trainer, u.kitchen]) {
      await expect(A.setGuestCancelSettings(conn.db, who, { enabled: true, minDaysBefore: 1, allowConfirmed: true, allowPaid: true, basis: "x" })).rejects.toThrow(/jogosultság/);
      await expect(raw(contextOf(who), sql`select app_guest_cancel_settings_set(true, 0, true, true, 'x')`)).rejects.toThrow(/permission denied|csak admin/);
      await expect(raw(contextOf(who), sql`select * from guest_cancellation_settings`)).rejects.toThrow(/permission denied/);
      await expect(raw(contextOf(who), sql`update guest_cancellation_settings set enabled = true, min_days_before = 0`)).rejects.toThrow(/permission denied/);
    }
    // The trainer and the kitchen cannot cancel a guest's order through the guest's function either.
    const o = await order("AF-2026-0419");
    for (const who of [u.trainer, u.kitchen]) await expect(raw(contextOf(who), sql`select app_my_order_cancel(${o.id}, 'x')`)).rejects.toThrow(/permission denied/);
    expect((await A.getGuestCancelSettings(conn.db, u.admin)).enabled).toBe(false);
  });
});

describe("switched on (test deadline)", () => {
  beforeAll(async () => {
    expect(await setRule(true, 3)).toEqual({ ok: true, value: undefined });
  });

  it("logs the rule change with the old and new values and the basis", async () => {
    const [l] = await sys(sql`select role, details from audit_log where action = 'lemondasi_szabaly' order by id desc limit 1`);
    expect(l.role).toBe("admin");
    expect(l.details).toMatchObject({ old: { enabled: false, minDays: null }, new: { enabled: true, minDays: 3 }, note: TEST_BASIS });
  });

  it("another guest's order reads as not found – through the app and directly", async () => {
    const o = await order("AF-2026-0419");
    expect(await getMyOrderDetail(conn.db, u.bence, "AF-2026-0419")).toBeNull();
    await expect(cancelMyOrder(conn.db, u.bence, "AF-2026-0419", "")).resolves.toEqual({ ok: false, error: "Nincs ilyen rendelésed." });
    await expect(raw(contextOf(u.bence), sql`select app_my_order_cancel(${o.id}, 'x')`)).rejects.toThrow(/Nincs ilyen rendelésed/);
    expect((await raw(contextOf(u.bence), sql`select app_my_order_cancel_check(${o.id}) as c`))[0].c).toMatchObject({ allowed: false, code: "nincs" });
    expect((await order("AF-2026-0419")).status).toBe("leadva");
  });

  it("refuses a confirmed order (unless allowed), one in the kitchen, and one inside the deadline", async () => {
    // 0412: confirmed, first day tomorrow. 0421 (Bence): placed, first day in 2 days – inside a 3-day deadline; then
    // moved on to the kitchen (system context: test setup only).
    expect((await getMyOrderDetail(conn.db, u.eszter, "AF-2026-0412"))?.cancel).toMatchObject({ allowed: false, code: "visszaigazolt" });
    expect((await getMyOrderDetail(conn.db, u.bence, "AF-2026-0421"))?.cancel).toMatchObject({ allowed: false, code: "hatarido" });
    const bence = await order("AF-2026-0421");
    const status = bence.status;
    await sys(sql`update orders set status = 'elokeszites', confirmed_at = now() where id = ${bence.id}`);
    await setRule(true, 0, true);
    expect((await getMyOrderDetail(conn.db, u.bence, "AF-2026-0421"))?.cancel).toMatchObject({ allowed: false, code: "allapot" });
    await expect(raw(contextOf(u.bence), sql`select app_my_order_cancel(${bence.id}, 'x')`)).rejects.toThrow(/már nem mondható le/);
    await sys(sql`update orders set status = ${status}::order_status, confirmed_at = null where id = ${bence.id}`);
    await setRule(true, 3, true);
    const c = (await getMyOrderDetail(conn.db, u.eszter, "AF-2026-0412"))?.cancel;
    expect(c).toMatchObject({ allowed: false, code: "hatarido", minDays: 3 });
    await expect(cancelMyOrder(conn.db, u.eszter, "AF-2026-0412", "")).resolves.toEqual({ ok: false, error: "A lemondási határidő lejárt." });
    await expect(cancelMyOrder(conn.db, u.bence, "AF-2026-0421", "")).resolves.toMatchObject({ ok: false });
    expect((await order("AF-2026-0412")).status).toBe("visszaigazolva");
    expect((await order("AF-2026-0421")).status).toBe(status);
    await setRule(true, 3);
  });

  it("the deadline counts from the first live line: on the last day allowed, then not a day later", async () => {
    const o = await order("AF-2026-0419");
    const first = o.first;
    const gap = Math.round((Date.parse(first) - Date.parse(today)) / 86_400_000);
    expect(gap).toBeGreaterThanOrEqual(3);
    await setRule(true, gap);
    expect((await getMyOrderDetail(conn.db, u.eszter, "AF-2026-0419"))?.cancel).toMatchObject({ allowed: true, code: null, lastDay: today });
    await setRule(true, gap + 1);
    expect((await getMyOrderDetail(conn.db, u.eszter, "AF-2026-0419"))?.cancel).toMatchObject({ allowed: false, code: "hatarido", lastDay: plus(-1) });
    await setRule(true, 3);
  });

  it("the guest cancels their own placed order: prices kept, lines cancelled, history, log and notifications", async () => {
    const o = await order("AF-2026-0419");
    const before = await prices(o.id);
    const notesBefore = Number((await sys(sql`select count(*) as n from notifications`))[0].n);
    expect((await getMyOrderDetail(conn.db, u.eszter, "AF-2026-0419"))?.cancel.allowed).toBe(true);
    const r = await cancelMyOrder(conn.db, u.eszter, "AF-2026-0419", "  Elutazom.  ");
    expect(r).toEqual({ ok: true, paymentStatus: "fizetesre_var" });
    const after = await order("AF-2026-0419");
    expect(after.status).toBe("lemondva");
    expect(await prices(o.id)).toEqual(before);
    expect(Number((await sys(sql`select count(*) as n from order_items where order_id = ${o.id} and status <> 'lemondva'`))[0].n)).toBe(0);
    const [h] = await sys(sql`select from_status, to_status, role, note from order_status_history where order_id = ${o.id} order by id desc limit 1`);
    expect(h).toMatchObject({ from_status: "leadva", to_status: "lemondva", role: "ugyfel", note: "Vendég lemondta: Elutazom." });
    const [l] = await sys(sql`select role, details from audit_log where action = 'rendeles_lemondva_vendeg' and entity_id = ${o.id}`);
    expect(l).toMatchObject({ role: "ugyfel", details: { number: "AF-2026-0419", reason: "Elutazom.", payment: "fizetesre_var" } });
    const notes = await sys(sql`select n.event::text as event, u.role::text as role, n.status::text as status, n.payload from notifications n join users u on u.id = n.user_id
                                where n.id > (select coalesce(max(id), 0) - 50 from notifications) and n.payload ->> 'orderNumber' = 'AF-2026-0419' order by n.id`);
    expect(Number((await sys(sql`select count(*) as n from notifications`))[0].n)).toBeGreaterThan(notesBefore);
    expect(notes.filter((n) => n.role === "ugyfel" && n.event === "rendeles_lemondva")).toHaveLength(1);
    const admins = Number((await sys(sql`select count(*) as n from users where role = 'admin' and active`))[0].n);
    expect(notes.filter((n) => n.role === "admin" && n.event === "rendeles_lemondva" && n.status === "belso")).toHaveLength(admins);
    // Not confirmed: the kitchen had not planned it, so it is not told.
    expect(notes.filter((n) => n.role === "konyha")).toHaveLength(0);
    // Once cancelled: no second time.
    expect((await getMyOrderDetail(conn.db, u.eszter, "AF-2026-0419"))?.cancel).toMatchObject({ allowed: false, code: "allapot" });
    await expect(cancelMyOrder(conn.db, u.eszter, "AF-2026-0419", "")).resolves.toMatchObject({ ok: false });
  });

  it("the guest still cannot change the order's status, payment or prices directly", async () => {
    const o = await order("AF-2026-0412");
    await expect(raw(contextOf(u.eszter), sql`update orders set status = 'lemondva' where id = ${o.id}`)).rejects.toThrow(/permission denied/);
    await expect(raw(contextOf(u.eszter), sql`update order_items set unit_price = 1 where order_id = ${o.id}`)).rejects.toThrow(/permission denied/);
  });

  it("a paid order: refused unless allowed; when allowed it waits for a refund (no money moves), the kitchen is told if confirmed", async () => {
    const o = await order("AF-2026-0412");
    // Make it a confirmed, paid order outside the deadline (system context: test setup only).
    await sys(sql`update order_items set date = date + 10 where order_id = ${o.id}`);
    await sys(sql`update orders set first_date = first_date + 10, last_date = last_date + 10, payment_status = 'fizetve' where id = ${o.id}`);
    await setRule(true, 3, true);
    expect((await getMyOrderDetail(conn.db, u.eszter, "AF-2026-0412"))?.cancel).toMatchObject({ allowed: false, code: "fizetett" });
    await setRule(true, 3, true, true);
    const before = await prices(o.id);
    const r = await cancelMyOrder(conn.db, u.eszter, "AF-2026-0412", "");
    expect(r).toEqual({ ok: true, paymentStatus: "visszateritesre_var" });
    expect(await prices(o.id)).toEqual(before);
    const [h] = await sys(sql`select note, to_payment from order_status_history where order_id = ${o.id} order by id desc limit 1`);
    expect(h).toMatchObject({ note: "Vendég lemondta", to_payment: "visszateritesre_var" });
    const kitchen = await sys(sql`select n.event::text as event from notifications n join users u on u.id = n.user_id where u.role = 'konyha' and n.payload ->> 'orderNumber' = 'AF-2026-0412'`);
    expect(kitchen.map((k) => k.event)).toContain("rendeles_lemondva");
    // It is in the admin's order list as waiting for a refund.
    const list = await A.listOrders(conn.db, u.admin);
    expect(list.rows.find((x) => x.number === "AF-2026-0412")).toMatchObject({ status: "lemondva", paymentStatus: "visszateritesre_var" });
  });

  it("switched off again: no guest cancellation, the rule kept in the log", async () => {
    await setRule(false, 3);
    expect((await getMyOrderDetail(conn.db, u.bence, "AF-2026-0421"))?.cancel).toMatchObject({ allowed: false, code: "kikapcsolva" });
    // Every successful change is logged (11 in this file, plus the approved rule set by migration 0031); refused ones are not.
    expect(Number((await sys(sql`select count(*) as n from audit_log where action = 'lemondasi_szabaly'`))[0].n)).toBe(12);
  });
});
