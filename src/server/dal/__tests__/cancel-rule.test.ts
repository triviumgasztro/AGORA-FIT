import { forcedToday } from "./test-clock";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext, type DbContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import * as A from "@/server/dal/admin-orders";
import { getOrderRefunds } from "@/server/dal/admin-refunds";
import { cancelMyOrder, cancelMyOrderDay, getMyOrderDetail } from "@/server/dal/orders";
import { todayIso } from "@/lib/ordering/calendar";
import { pinDatabaseToday } from "./test-clock";

/*
 * 0031 – the approved cancellation rule (2026-12-26): the guest cancels until 12:00 on the day before the order day;
 * after that only an admin; every cancellation is logged; the refund is manual (no money moves). Day cancellation by
 * the guest is prepared but off by default (a business decision). The clock is set by redefining app_local_now() in
 * this test database only.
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
  (await sys(sql`select id, status::text as status, payment_status::text as payment, total from orders where number = ${number}`))[0] as {
    id: number;
    status: string;
    payment: string;
    total: number;
  };
const liveDays = async (id: number) =>
  (await sys(sql`select distinct date::text as d from order_items where order_id = ${id} and status <> 'lemondva' order by 1`)).map((r) => String(r.d));
const prices = async (id: number) =>
  (await sys(sql`select string_agg(id || ':' || unit_price || 'x' || quantity, ',' order by id) as p, (select total from orders where id = ${id}) as t from order_items where order_id = ${id}`))[0];
const plus = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Sets this test database's local clock (app_local_now); null restores the real one. */
const clock = (at: string | null) =>
  conn.db.execute(
    sql.raw(
      at
        ? `create or replace function app_local_now() returns timestamp language sql stable as $$ select '${at}'::timestamp $$`
        : `create or replace function app_local_now() returns timestamp language sql stable as $$ select app_today() + (now() at time zone 'Europe/Budapest')::time $$`,
    ),
  );
const rule = (over: Partial<Parameters<typeof A.setGuestCancelSettings>[2]> = {}) =>
  A.setGuestCancelSettings(conn.db, u.admin, {
    enabled: true,
    minDaysBefore: 1,
    cutoffTime: "12:00",
    allowConfirmed: true,
    allowPaid: true,
    allowPartial: false,
    basis: TEST_BASIS,
    ...over,
  });
const notes = async (number: string, event: string) =>
  (await sys(sql`select u.role::text as role, n.status::text as status, n.payload from notifications n join users u on u.id = n.user_id
                 where n.event::text = ${event} and n.payload ->> 'orderNumber' = ${number} order by n.id`)) as {
    role: string;
    status: string;
    payload: Record<string, unknown>;
  }[];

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

afterEach(async () => {
  await clock(null);
});

afterAll(async () => {
  await conn?.close();
});

describe("the approved rule", () => {
  it("is set by the migration: the day before the order day, 12:00; confirmed and paid orders too; whole orders only; logged", async () => {
    expect(await A.getGuestCancelSettings(conn.db, u.admin)).toMatchObject({
      enabled: true,
      minDaysBefore: 1,
      cutoffTime: "12:00",
      allowConfirmed: true,
      allowPaid: true,
      allowPartial: false,
      updatedBy: null,
    });
    const [l] = await sys(sql`select role, user_id, details from audit_log where action = 'lemondasi_szabaly' order by id limit 1`);
    expect(l).toMatchObject({ role: "system", user_id: null, details: { new: { enabled: true, minDays: 1, cutoff: "12:00", partial: false } } });
  });

  it("the deadline is 12:00 local time on the day before the first live day: 11:59 yes, 12:00 no", async () => {
    // AF-2026-0421 (Bence): placed, first day in 2 days.
    const o = await order("AF-2026-0421");
    const first = (await liveDays(o.id))[0];
    const eve = plus(first, -1);
    await clock(`${eve} 11:59:59`);
    const c = (await getMyOrderDetail(conn.db, u.bence, "AF-2026-0421"))?.cancel;
    expect(c).toMatchObject({ allowed: true, code: null, cutoff: "12:00", lastDay: eve, deadline: `${eve}T12:00`, partial: false });
    await clock(`${eve} 12:00:00`);
    expect((await getMyOrderDetail(conn.db, u.bence, "AF-2026-0421"))?.cancel).toMatchObject({ allowed: false, code: "hatarido" });
    await expect(cancelMyOrder(conn.db, u.bence, "AF-2026-0421", "")).resolves.toEqual({ ok: false, error: "A lemondási határidő lejárt." });
    // Directly in SQL as well.
    await expect(raw(contextOf(u.bence), sql`select app_my_order_cancel(${o.id}, 'x')`)).rejects.toThrow(/határidő lejárt/);
    expect((await order("AF-2026-0421")).status).toBe("leadva");
  });

  it("without a time of day the deadline is the end of that day (the 0026 behaviour)", async () => {
    const o = await order("AF-2026-0421");
    const eve = plus((await liveDays(o.id))[0], -1);
    expect(await rule({ cutoffTime: null })).toEqual({ ok: true, value: undefined });
    const next = plus(eve, 1);
    await clock(`${eve} 23:59:00`);
    expect((await getMyOrderDetail(conn.db, u.bence, "AF-2026-0421"))?.cancel).toMatchObject({ allowed: true, cutoff: null, deadline: `${next}T00:00` });
    await clock(`${next} 00:00:00`);
    expect((await getMyOrderDetail(conn.db, u.bence, "AF-2026-0421"))?.cancel).toMatchObject({ allowed: false, code: "hatarido" });
    expect(await rule()).toEqual({ ok: true, value: undefined });
  });

  it("refuses a malformed time; only an admin may set the rule", async () => {
    await expect(rule({ cutoffTime: "25:00" })).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/óó:pp/) });
    for (const who of [u.eszter, u.trainer, u.kitchen]) {
      await expect(A.setGuestCancelSettings(conn.db, who, { enabled: true, minDaysBefore: 0, allowConfirmed: true, allowPaid: true, basis: "x" })).rejects.toThrow(/jogosultság/);
      await expect(raw(contextOf(who), sql`select app_guest_cancel_rule_set(true, 0, '23:00'::time, true, true, true, 'x')`)).rejects.toThrow(/permission denied|csak admin/);
    }
  });
});

describe("single days", () => {
  it("off by default: each live day is listed with its own deadline, but the guest cannot cancel one – not even directly", async () => {
    const o = await order("AF-2026-0419");
    const days = await liveDays(o.id);
    expect(days.length).toBeGreaterThan(1);
    const c = (await getMyOrderDetail(conn.db, u.eszter, "AF-2026-0419"))?.cancel;
    expect(c?.allowed).toBe(true);
    expect(c?.days?.map((d) => d.date)).toEqual(days);
    expect(c?.days?.every((d) => d.code === "reszleges_ki" && d.deadline === `${plus(d.date, -1)}T12:00`)).toBe(true);
    await expect(cancelMyOrderDay(conn.db, u.eszter, "AF-2026-0419", days[1], "")).resolves.toEqual({
      ok: false,
      error: "Egy-egy nap lemondása jelenleg csak ügyfélszolgálatunkon keresztül lehetséges.",
    });
    await expect(raw(contextOf(u.eszter), sql`select app_my_order_cancel_day(${o.id}, ${days[1]}::date, 'x')`)).rejects.toThrow(/Egy-egy nap/);
    expect(await liveDays(o.id)).toEqual(days);
  });

  it("switched on: the guest cancels one day – only its lines, prices kept, logged twice, the guest and the admins told", async () => {
    expect(await rule({ allowPartial: true })).toEqual({ ok: true, value: undefined });
    const o = await order("AF-2026-0419");
    const days = await liveDays(o.id);
    const before = await prices(o.id);
    const [{ n, v }] = (await sys(sql`select count(*)::int as n, sum(unit_price * quantity)::int as v from order_items where order_id = ${o.id} and date = ${days[1]}::date`)) as {
      n: number;
      v: number;
    }[];
    // Another guest's order, and a day that is not in the order: "not found".
    await expect(cancelMyOrderDay(conn.db, u.bence, "AF-2026-0419", days[1], "")).resolves.toEqual({ ok: false, error: "Nincs ilyen rendelésed." });
    await expect(raw(contextOf(u.bence), sql`select app_my_order_cancel_day(${o.id}, ${days[1]}::date, 'x')`)).rejects.toThrow(/Nincs ilyen rendelésed/);
    await expect(cancelMyOrderDay(conn.db, u.eszter, "AF-2026-0419", today, "")).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/nincs lemondható/) });

    const r = await cancelMyOrderDay(conn.db, u.eszter, "AF-2026-0419", days[1], "  Aznap nem leszek itthon. ");
    expect(r).toEqual({ ok: true, orderCancelled: false, paymentStatus: "fizetesre_var" });
    expect(await liveDays(o.id)).toEqual(days.filter((d) => d !== days[1]));
    expect((await order("AF-2026-0419")).status).toBe("leadva");
    expect(await prices(o.id)).toEqual(before);
    const [c] = await sys(sql`select scope, day::text as day, by_role, reason, item_count, item_value, payment_status, guest_deadline::text as dl
                               from order_cancellations where order_id = ${o.id}`);
    expect(c).toEqual({
      scope: "nap",
      day: days[1],
      by_role: "ugyfel",
      reason: "Aznap nem leszek itthon.",
      item_count: n,
      item_value: v,
      payment_status: "fizetesre_var",
      dl: `${plus(days[1], -1)} 12:00:00`,
    });
    const [l] = await sys(sql`select role, details from audit_log where action = 'rendeles_nap_lemondva' and entity_id = ${o.id}`);
    expect(l).toMatchObject({ role: "ugyfel", details: { number: "AF-2026-0419", date: days[1], items: n, value: v, by: "ugyfel", orderCancelled: false } });
    const sent = await notes("AF-2026-0419", "nap_lemondva");
    expect(sent.filter((x) => x.role === "ugyfel")).toHaveLength(1);
    const admins = Number((await sys(sql`select count(*) as n from users where role = 'admin' and active`))[0].n);
    expect(sent.filter((x) => x.role === "admin" && x.status === "belso")).toHaveLength(admins);
    // Not confirmed: the kitchen had not planned it.
    expect(sent.filter((x) => x.role === "konyha")).toHaveLength(0);
    // The same day again: nothing left on it.
    await expect(cancelMyOrderDay(conn.db, u.eszter, "AF-2026-0419", days[1], "")).resolves.toMatchObject({ ok: false });
  });

  it("each day has its own deadline: once a day's 12:00 has passed, that day (and every earlier one) is closed", async () => {
    const o = await order("AF-2026-0419");
    const days = await liveDays(o.id);
    const target = days[days.length - 1];
    await clock(`${plus(target, -1)} 12:00:00`);
    const c = (await getMyOrderDetail(conn.db, u.eszter, "AF-2026-0419"))?.cancel;
    expect(c?.days?.every((d) => d.code === "hatarido")).toBe(true);
    expect(c).toMatchObject({ allowed: false, code: "hatarido" });
    await expect(cancelMyOrderDay(conn.db, u.eszter, "AF-2026-0419", target, "")).resolves.toEqual({ ok: false, error: "Erre a napra a lemondási határidő lejárt." });
    await clock(`${plus(target, -1)} 11:00:00`);
    const open = (await getMyOrderDetail(conn.db, u.eszter, "AF-2026-0419"))?.cancel?.days;
    expect(open?.find((d) => d.date === target)).toMatchObject({ allowed: true, code: null });
    expect(open?.filter((d) => d.date < plus(target, -1)).every((d) => d.code === "hatarido")).toBe(true);
  });

  it("the last live day cancels the order: a paid one waits for a manual refund; the kitchen is told for a confirmed one", async () => {
    // AF-2026-0412 (Eszter): confirmed, days tomorrow and the two after. Made paid (system context: test setup only).
    const o = await order("AF-2026-0412");
    await sys(sql`update orders set payment_status = 'fizetve' where id = ${o.id}`);
    const before = await prices(o.id);
    await clock(`${today} 08:00:00`);
    const days = await liveDays(o.id);
    expect(days[0]).toBe(plus(today, 1));
    for (const [i, d] of days.entries()) {
      const r = await cancelMyOrderDay(conn.db, u.eszter, "AF-2026-0412", d, "");
      expect(r).toEqual({ ok: true, orderCancelled: i === days.length - 1, paymentStatus: i === days.length - 1 ? "visszateritesre_var" : "fizetve" });
    }
    expect(await order("AF-2026-0412")).toMatchObject({ status: "lemondva", payment: "visszateritesre_var" });
    expect(await prices(o.id)).toEqual(before);
    const rows = await sys(sql`select scope, payment_status from order_cancellations where order_id = ${o.id} order by id`);
    expect(rows).toEqual(days.map(() => ({ scope: "nap", payment_status: "fizetve" })));
    expect((await notes("AF-2026-0412", "nap_lemondva")).filter((x) => x.role === "konyha").length).toBeGreaterThanOrEqual(days.length);
    // The guest: one notice per day, and one that the order is cancelled.
    expect((await notes("AF-2026-0412", "nap_lemondva")).filter((x) => x.role === "ugyfel")).toHaveLength(days.length);
    expect((await notes("AF-2026-0412", "rendeles_lemondva")).filter((x) => x.role === "ugyfel")).toHaveLength(1);
    // The admin sees the manual refund to do: in the list and among the order's refundable lines. No money moved.
    const due = await A.listCancellations(conn.db, u.admin, { refundDue: true });
    expect(due.filter((r) => r.orderNumber === "AF-2026-0412")).toHaveLength(days.length);
    const refunds = await getOrderRefunds(conn.db, u.admin, o.id);
    expect(refunds.refunds).toHaveLength(0);
    expect(refunds.cancelledLines.length).toBeGreaterThan(0);
  });
});

describe("after the deadline: only an admin", () => {
  it("the admin cancels a day after the guest's deadline – with a reason; the guest is told (without the reason)", async () => {
    const o = await order("AF-2026-0421");
    const days = await liveDays(o.id);
    await clock(`${plus(days[0], -1)} 13:00:00`);
    await expect(cancelMyOrderDay(conn.db, u.bence, "AF-2026-0421", days[0], "")).resolves.toMatchObject({ ok: false });
    await expect(A.cancelOrderDay(conn.db, u.admin, o.id, days[0], "  ")).resolves.toMatchObject({ ok: false, error: "Add meg a lemondás okát." });
    const detail = await A.getOrderForAdmin(conn.db, u.admin, o.id);
    expect(detail?.cancelDays.map((d) => d.date)).toEqual(days);
    expect(detail?.cancelDays[0]).toMatchObject({ guestCanStill: false });
    const r = await A.cancelOrderDay(conn.db, u.admin, o.id, days[0], "A vendég telefonon kérte.");
    expect(r).toEqual({ ok: true, value: { orderCancelled: false } });
    expect(await liveDays(o.id)).toEqual(days.slice(1));
    const [c] = await sys(sql`select by_role, by_user, reason from order_cancellations where order_id = ${o.id}`);
    expect(c).toEqual({ by_role: "admin", by_user: u.admin.userId, reason: "A vendég telefonon kérte." });
    const toGuest = (await notes("AF-2026-0421", "nap_lemondva")).filter((x) => x.role === "ugyfel");
    expect(toGuest).toHaveLength(1);
    expect(toGuest[0].payload).toMatchObject({ by: "admin", date: days[0] });
    expect(JSON.stringify(toGuest[0].payload)).not.toContain("telefonon");
    // The order page shows it.
    expect((await A.getOrderForAdmin(conn.db, u.admin, o.id))?.cancellations).toEqual([
      expect.objectContaining({ scope: "nap", day: days[0], byRole: "admin", reason: "A vendég telefonon kérte." }),
    ]);
  });

  it("not a day in the past, not a finished order, and nobody but an admin – not even directly", async () => {
    const o = await order("AF-2026-0421");
    const day = (await liveDays(o.id))[0];
    await expect(A.cancelOrderDay(conn.db, u.admin, o.id, plus(today, -1), "x")).resolves.toMatchObject({ ok: false, error: "Elmúlt nap nem mondható le." });
    const done = await order("AF-2026-0398");
    await expect(A.cancelOrderDay(conn.db, u.admin, done.id, today, "x")).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/Teljesített/) });
    for (const who of [u.bence, u.trainer, u.kitchen]) {
      await expect(A.cancelOrderDay(conn.db, who, o.id, day, "x")).rejects.toThrow(/jogosultság/);
      await expect(raw(contextOf(who), sql`select app_admin_cancel_day(${o.id}, ${day}::date, 'x')`)).rejects.toThrow(/permission denied|csak admin/);
    }
    // The inner function is not callable by any role, the admin's included.
    for (const who of [u.admin, u.bence, u.trainer, u.kitchen])
      await expect(raw(contextOf(who), sql`select app_cancel_order_day(${o.id}, ${day}::date, 'x', 'admin')`)).rejects.toThrow(/permission denied/);
    expect(await liveDays(o.id)).toEqual([day]);
  });

  it("an admin's whole-order cancellation is in the same log, with its reason", async () => {
    const o = await order("AF-2026-0421");
    const live = Number((await sys(sql`select count(*) as n from order_items where order_id = ${o.id} and status <> 'lemondva'`))[0].n);
    expect(await A.cancelOrder(conn.db, u.admin, o.id, "Teszt: a vendég kérésére")).toMatchObject({ ok: true });
    const [c] = await sys(sql`select scope, by_role, reason, item_count from order_cancellations where order_id = ${o.id} order by id desc limit 1`);
    expect(c).toEqual({ scope: "rendeles", by_role: "admin", reason: "Lemondás: Teszt: a vendég kérésére", item_count: live });
  });
});

describe("the log", () => {
  it("the guest's own whole-order cancellation is logged with the guest's reason", async () => {
    const o = await order("AF-2026-0419");
    expect((await getMyOrderDetail(conn.db, u.eszter, "AF-2026-0419"))?.cancel.allowed).toBe(true);
    expect(await cancelMyOrder(conn.db, u.eszter, "AF-2026-0419", "Mégsem kérem.")).toEqual({ ok: true, paymentStatus: "fizetesre_var" });
    const [c] = await sys(sql`select scope, by_role, reason from order_cancellations where order_id = ${o.id} order by id desc limit 1`);
    expect(c).toEqual({ scope: "rendeles", by_role: "ugyfel", reason: "Mégsem kérem." });
  });

  it("the admin's list filters by who cancelled; nobody else can read the log", async () => {
    const all = await A.listCancellations(conn.db, u.admin);
    const guest = await A.listCancellations(conn.db, u.admin, { by: "vendeg" });
    const admin = await A.listCancellations(conn.db, u.admin, { by: "admin" });
    expect(all.length).toBe(guest.length + admin.length);
    expect(guest.every((r) => r.byRole === "ugyfel")).toBe(true);
    expect(admin.every((r) => r.byRole === "admin")).toBe(true);
    expect(all[0].at >= all[all.length - 1].at).toBe(true);
    for (const who of [u.eszter, u.trainer, u.kitchen]) {
      await expect(A.listCancellations(conn.db, who)).rejects.toThrow(/jogosultság/);
      await expect(raw(contextOf(who), sql`select * from order_cancellations`)).rejects.toThrow(/permission denied/);
    }
    await expect(raw(contextOf(u.admin), sql`delete from order_cancellations`)).rejects.toThrow(/permission denied/);
    await expect(raw(contextOf(u.admin), sql`update order_cancellations set reason = 'x'`)).rejects.toThrow(/permission denied/);
  });
});
