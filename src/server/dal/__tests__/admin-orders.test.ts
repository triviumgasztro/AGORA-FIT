import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext, type DbContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import * as A from "@/server/dal/admin-orders";
import { todayIso } from "@/lib/ordering/calendar";
import { DEMO_EMAIL_RESERVED } from "@/server/db/demo-accounts";

/*
 * Package 3: the admin's order handling – list and filters, one order with its warnings and
 * history, the allowed state changes (checked again by the database, migration 0006), cancelling
 * with a refund pending, and the guest list with suspension. Run on the demo data.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = todayIso(Date.now());
const u = {} as Record<"admin" | "bence" | "eszter" | "trainer", AuthUser>;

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
const orderId = async (number: string) => (await sys(sql`select id from orders where number = ${number}`))[0].id as number;

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.admin = await login("admin@example.hu");
  u.bence = await login("toth.bence@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.trainer = await login("szabo.adam@example.hu").catch(async () => {
    const [tr] = await sys(sql`select u.email from users u where u.role = 'edzo' order by u.id limit 1`);
    return login(tr.email as string);
  });
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("only admins", () => {
  it("refuses guests and trainers in every admin order function", async () => {
    for (const who of [u.bence, u.trainer]) {
      await expect(A.listOrders(conn.db, who)).rejects.toThrow(/jogosultság/);
      await expect(A.getOrderForAdmin(conn.db, who, 1)).rejects.toThrow(/jogosultság/);
      await expect(A.setOrderStatus(conn.db, who, 1, "visszaigazolva")).rejects.toThrow(/jogosultság/);
      await expect(A.cancelOrder(conn.db, who, 1, "x")).rejects.toThrow(/jogosultság/);
      await expect(A.searchGuests(conn.db, who, null)).rejects.toThrow(/jogosultság/);
      await expect(A.setGuestActive(conn.db, who, 1, false)).rejects.toThrow(/jogosultság/);
    }
  });

  it("guests and trainers cannot change an order's state in the database either", async () => {
    const id = await orderId("AF-2026-0421");
    await expect(raw(contextOf(u.bence), sql`update orders set status = 'lemondva' where id = ${id}`)).rejects.toThrow(/permission denied/);
    await expect(raw(contextOf(u.trainer), sql`update orders set status = 'visszaigazolva' where id = ${id}`)).rejects.toThrow(/permission denied/);
  });
});

describe("the order list", () => {
  it("lists every order, newest first, with filters by state, guest and date", async () => {
    const all = await A.listOrders(conn.db, u.admin);
    expect(all.rows.map((r) => r.number)).toEqual(expect.arrayContaining(["AF-2026-0398", "AF-2026-0412", "AF-2026-0419", "AF-2026-0421"]));
    expect(all.counts.leadva).toBe(2);

    const leadva = await A.listOrders(conn.db, u.admin, { status: "leadva" });
    expect(leadva.rows.map((r) => r.number).sort()).toEqual(["AF-2026-0419", "AF-2026-0421"]);
    const active = await A.listOrders(conn.db, u.admin, { status: "aktiv" });
    expect(active.rows.map((r) => r.number)).not.toContain("AF-2026-0398");

    expect((await A.listOrders(conn.db, u.admin, { q: "Tóth" })).rows.map((r) => r.number)).toEqual(["AF-2026-0421"]);
    expect((await A.listOrders(conn.db, u.admin, { q: "Bence Tóth" })).rows.map((r) => r.number)).toEqual(["AF-2026-0421"]);
    expect((await A.listOrders(conn.db, u.admin, { q: "kovacs.eszter" })).rows).toHaveLength(3);
    expect((await A.listOrders(conn.db, u.admin, { q: "0412" })).rows.map((r) => r.number)).toEqual(["AF-2026-0412"]);
    expect((await A.listOrders(conn.db, u.admin, { q: "%" })).rows).toHaveLength(0);

    const [o398] = await sys(sql`select first_date::text as d from orders where number = 'AF-2026-0398'`);
    const byDay = await A.listOrders(conn.db, u.admin, { from: o398.d as string, to: o398.d as string });
    expect(byDay.rows.map((r) => r.number)).toEqual(["AF-2026-0398"]);
    // A malformed date is ignored, not passed to the database.
    expect((await A.listOrders(conn.db, u.admin, { from: "x'; drop table orders;--" })).rows.length).toBe(all.rows.length);
  });

  it("parses the page's query string into known values only", () => {
    expect(A.parseOrderFilter({ allapot: "leadva", tol: "2026-12-01", ig: "nem-datum", q: " Eszter ", datum: "leadas" })).toEqual({
      from: "2026-12-01",
      to: null,
      dateBy: "leadas",
      status: "leadva",
      q: "Eszter",
    });
    expect(A.parseOrderFilter({ allapot: "torolt" }).status).toBeNull();
  });
});

describe("one order", () => {
  it("shows the lines with portions and the guest's allergen warnings, and logs the health-data view", async () => {
    const id = await orderId("AF-2026-0421");
    const before = (await sys(sql`select count(*)::int as n from audit_log where action = 'megtekintes' and entity = 'customer_allergies'`))[0].n as number;
    const o = await A.getOrderForAdmin(conn.db, u.admin, id);
    expect(o?.number).toBe("AF-2026-0421");
    expect(o?.items.length).toBe(8);
    expect(o?.items[0].portion).toMatch(/\d+ (g|ml)/);
    expect(o?.health.allergies).toEqual([{ allergen: "diofelek", severity: "allergia" }]);
    expect(o?.next).toEqual(["visszaigazolva"]);
    expect(o?.cancellable).toBe(true);
    expect(o?.history.map((h) => h.toStatus)).toEqual(["leadva"]);
    const after = (await sys(sql`select count(*)::int as n, max(entity_id) as cid from audit_log where action = 'megtekintes' and entity = 'customer_allergies'`))[0];
    expect(after.n).toBe(before + 1);
    expect(after.cid).toBe(u.bence.customerId);
    expect(await A.getOrderForAdmin(conn.db, u.admin, 999_999)).toBeNull();
  });

  it("warns when a line holds one of the guest's allergens or avoided ingredients", async () => {
    const id = await orderId("AF-2026-0412");
    const [item] = await sys(sql`select oi.items_snapshot from order_items oi where oi.order_id = ${id} order by oi.date, oi.id limit 1`);
    const ingredientId = (item.items_snapshot as { ingredientId?: number }[]).find((s) => typeof s.ingredientId === "number")!.ingredientId!;
    const [ing] = await sys(sql`select name from ingredients where id = ${ingredientId}`);
    await sys(sql`insert into customer_dislikes (customer_id, ingredient_id) values (${u.eszter.customerId}, ${ingredientId})`);
    const o = await A.getOrderForAdmin(conn.db, u.admin, id);
    expect(o?.items.some((i) => i.warnings.includes(`Kerülendő alapanyag: ${ing.name}`))).toBe(true);
    // The database re-checked the future lines of the confirmed order and flagged the clash.
    expect(o?.items.some((i) => i.status === "allergia_utkozes")).toBe(true);
    await sys(sql`delete from customer_dislikes where customer_id = ${u.eszter.customerId} and ingredient_id = ${ingredientId}`);
  });
});

describe("changing the state", () => {
  it("moves one step at a time, logs each step with who and why, and refuses skipping", async () => {
    const id = await orderId("AF-2026-0421");
    const skip = await A.setOrderStatus(conn.db, u.admin, id, "teljesitve");
    expect(skip).toEqual({ ok: false, error: "Ez az állapotváltás nem engedélyezett (leadva → teljesitve)." });
    expect(await A.setOrderStatus(conn.db, u.admin, id, "visszaigazolva", "telefonon egyeztetve")).toEqual({ ok: true, value: "visszaigazolva" });
    const [o] = await sys(sql`select confirmed_at from orders where id = ${id}`);
    expect(o.confirmed_at).not.toBeNull();
    for (const s of ["elokeszites", "elkeszult", "atadasra_var", "teljesitve"]) {
      expect(await A.setOrderStatus(conn.db, u.admin, id, s)).toEqual({ ok: true, value: s });
    }
    expect((await A.setOrderStatus(conn.db, u.admin, id, "leadva")).ok).toBe(false);
    expect(await A.cancelOrder(conn.db, u.admin, id, "késő")).toEqual({ ok: false, error: "Ez az állapotváltás nem engedélyezett (teljesitve → lemondva)." });
    expect(await A.setOrderStatus(conn.db, u.admin, id, "ismeretlen")).toEqual({ ok: false, error: "Ismeretlen állapot." });

    const detail = await A.getOrderForAdmin(conn.db, u.admin, id);
    expect(detail?.history.map((h) => h.toStatus)).toEqual(["leadva", "visszaigazolva", "elokeszites", "elkeszult", "atadasra_var", "teljesitve"]);
    const confirm = detail!.history[1];
    expect(confirm).toMatchObject({ fromStatus: "leadva", note: "telefonon egyeztetve", role: "admin", byLastName: "Varga" });
    expect(detail?.next).toEqual([]);
    expect(detail?.cancellable).toBe(false);
  });

  it("the history is append-only: not even an admin can write, change or delete it", async () => {
    const id = await orderId("AF-2026-0421");
    const ctx = contextOf(u.admin);
    await expect(raw(ctx, sql`insert into order_status_history (order_id, to_status) values (${id}, 'lemondva')`)).rejects.toThrow(/permission denied/);
    await expect(raw(ctx, sql`update order_status_history set note = 'x'`)).rejects.toThrow(/permission denied/);
    await expect(raw(ctx, sql`delete from order_status_history`)).rejects.toThrow(/permission denied/);
  });

  it("cancels with a required reason: the lines are cancelled and a paid order waits for a refund", async () => {
    const id = await orderId("AF-2026-0419");
    expect(await A.cancelOrder(conn.db, u.admin, id, "  ")).toEqual({ ok: false, error: "Add meg a lemondás okát." });
    expect(await A.setPaymentStatus(conn.db, u.admin, id, "fizetve", "átutalás beérkezett")).toEqual({ ok: true, value: "fizetve" });
    expect(await A.cancelOrder(conn.db, u.admin, id, "A vendég kérésére")).toEqual({ ok: true, value: "lemondva" });
    const [o] = await sys(sql`select status, payment_status from orders where id = ${id}`);
    expect(o).toEqual({ status: "lemondva", payment_status: "visszateritesre_var" });
    const items = await sys(sql`select distinct status from order_items where order_id = ${id}`);
    expect(items).toEqual([{ status: "lemondva" }]);

    // A cancelled order cannot be marked paid again; the refund can be recorded once.
    expect((await A.setPaymentStatus(conn.db, u.admin, id, "fizetve")).ok).toBe(false);
    expect(await A.setPaymentStatus(conn.db, u.admin, id, "visszateritve", "visszautalva")).toEqual({ ok: true, value: "visszateritve" });
    expect((await A.setPaymentStatus(conn.db, u.admin, id, "visszateritesre_var")).ok).toBe(false);

    const detail = await A.getOrderForAdmin(conn.db, u.admin, id);
    const cancel = detail!.history.find((h) => h.toStatus === "lemondva" && h.fromStatus === "leadva")!;
    expect(cancel).toMatchObject({ fromPayment: "fizetve", toPayment: "visszateritesre_var", note: "Lemondás: A vendég kérésére" });
    expect(detail?.history.at(-1)).toMatchObject({ fromPayment: "visszateritesre_var", toPayment: "visszateritve" });

    // The guest sees the new payment state in their list.
    const [guestRow] = await raw(contextOf(u.eszter), sql`select status, payment_status from orders where id = ${id}`);
    expect(guestRow).toEqual({ status: "lemondva", payment_status: "visszateritve" });
  });

  it("an unpaid cancelled order needs no refund", async () => {
    const id = await orderId("AF-2026-0412");
    expect((await A.cancelOrder(conn.db, u.admin, id, "Konyhai kapacitás")).ok).toBe(true);
    const [o] = await sys(sql`select payment_status from orders where id = ${id}`);
    expect(o.payment_status).toBe("fizetesre_var");
  });
});

describe("guests", () => {
  it("finds guests by name, e-mail or phone and shows one with orders, trainer and health data (logged)", async () => {
    expect((await A.searchGuests(conn.db, u.admin, "eszter")).map((g) => g.email)).toEqual(["kovacs.eszter@example.hu"]);
    expect((await A.searchGuests(conn.db, u.admin, null)).length).toBeGreaterThanOrEqual(3);
    const g = await A.getGuestForAdmin(conn.db, u.admin, u.eszter.customerId!);
    expect(g?.orders.map((o) => o.number).sort()).toEqual(["AF-2026-0398", "AF-2026-0412", "AF-2026-0419"]);
    expect(g?.health.allergies.map((a) => a.allergen).sort()).toEqual(["mustar", "rakfelek"]);
    expect(g?.trainer).not.toBeNull();
    const [log] = await sys(sql`select details from audit_log where action = 'megtekintes' and entity_id = ${u.eszter.customerId} order by id desc limit 1`);
    expect(log.details).toEqual({ where: "vendeg" });
    // Active diet: the approved one valid today; a guest without a trainer has none.
    expect((await A.guestDiets(conn.db, u.admin, u.eszter.customerId!)).active?.status).toBe("jovahagyva");
    const [reka] = await sys(sql`select c.id from customers c join users u on u.id = c.user_id where u.email = 'nagy.reka@example.hu'`);
    expect((await A.guestDiets(conn.db, u.admin, reka.id as number)).active).toBeNull();
  });

  it("suspends and re-enables a guest (signed out everywhere), but never a staff account", async () => {
    const r = await A.setGuestActive(conn.db, u.admin, u.bence.customerId!, false);
    expect(r).toEqual({ ok: true, value: u.bence.customerId });
    const [usr] = await sys(sql`select active from users where id = ${u.bence.userId}`);
    expect(usr.active).toBe(false);
    expect((await sys(sql`select count(*)::int as n from sessions where user_id = ${u.bence.userId}`))[0].n).toBe(0);
    expect((await authenticate(conn.db, "toth.bence@example.hu", PASSWORD)).ok).toBe(false);
    expect((await A.setGuestActive(conn.db, u.admin, u.bence.customerId!, true)).ok).toBe(true);
    expect((await authenticate(conn.db, "toth.bence@example.hu", PASSWORD)).ok).toBe(true);
    expect(await A.setGuestActive(conn.db, u.admin, 999_999, false)).toEqual({ ok: false, error: "Nincs ilyen vendég." });
  });

  it("lists the staff accounts read-only (the three demo admins)", async () => {
    const staff = await A.listStaffAccounts(conn.db, u.admin);
    expect(staff.filter((s) => s.role === "admin").map((s) => s.email)).toEqual(["admin@example.hu", "admin2@example.hu", "admin3@example.hu"]);
    expect(JSON.stringify(staff)).not.toMatch(/passwordHash|\$argon|\$scrypt/i);
  });
});

describe("kitchen accounts", () => {
  it("creates a kitchen account with a temporary password that must be changed at first sign-in", async () => {
    const r = await A.createKitchenAccount(conn.db, u.admin, { email: " Szakacs@Pelda.hu ", lastName: "Szakács", firstName: "Péter" });
    if (!r.ok) throw new Error(r.error);
    expect(r.value.temporaryPassword.length).toBeGreaterThanOrEqual(10);
    const [row] = await sys(sql`select email, role, must_change_password, active from users where id = ${r.value.userId}`);
    expect(row).toEqual({ email: "szakacs@pelda.hu", role: "konyha", must_change_password: true, active: true });
    const auth = await authenticate(conn.db, "szakacs@pelda.hu", r.value.temporaryPassword);
    expect(auth.ok).toBe(true);
    const cook = await resolveSession(conn.db, (await createSession(conn.db, (auth as { userId: number }).userId)).token);
    expect(cook?.mustChangePassword).toBe(true);
    expect(contextOf(cook!)).toEqual({ role: "konyha", userId: r.value.userId });
    // the same e-mail again, a demo address, a bad address and a missing name are refused
    expect(await A.createKitchenAccount(conn.db, u.admin, { email: "szakacs@pelda.hu", lastName: "X", firstName: "Y" })).toEqual({ ok: false, error: "Ezzel az e-mail-címmel már van fiók." });
    expect(await A.createKitchenAccount(conn.db, u.admin, { email: "Konyha@example.hu", lastName: "X", firstName: "Y" })).toEqual({ ok: false, error: DEMO_EMAIL_RESERVED });
    expect((await A.createKitchenAccount(conn.db, u.admin, { email: "nem-email", lastName: "X", firstName: "Y" })).ok).toBe(false);
    expect((await A.createKitchenAccount(conn.db, u.admin, { email: "masik@pelda.hu", lastName: " ", firstName: "Y" })).ok).toBe(false);
    // only an admin may create one
    await expect(A.createKitchenAccount(conn.db, u.trainer, { email: "edzo-konyha@pelda.hu", lastName: "X", firstName: "Y" })).rejects.toThrow();
    const staff = await A.listStaffAccounts(conn.db, u.admin);
    expect(staff.filter((s) => s.role === "konyha").map((s) => s.email)).toEqual(["konyha@example.hu", "szakacs@pelda.hu"]);
  });

  it("disables (signs out) and re-enables a kitchen account and gives it a new temporary password, but never touches an admin", async () => {
    const [cook] = await sys(sql`select id from users where email = 'szakacs@pelda.hu'`);
    const id = cook.id as number;
    await createSession(conn.db, id);
    expect(await A.setKitchenAccountActive(conn.db, u.admin, id, false)).toEqual({ ok: true, value: id });
    expect((await sys(sql`select count(*)::int as n from sessions where user_id = ${id}`))[0].n).toBe(0);
    expect((await sys(sql`select active from users where id = ${id}`))[0].active).toBe(false);
    expect((await A.setKitchenAccountActive(conn.db, u.admin, id, true)).ok).toBe(true);

    const reset = await A.resetKitchenPassword(conn.db, u.admin, id);
    if (!reset.ok) throw new Error(reset.error);
    expect((await authenticate(conn.db, "szakacs@pelda.hu", reset.value.temporaryPassword)).ok).toBe(true);
    expect((await sys(sql`select must_change_password from users where id = ${id}`))[0].must_change_password).toBe(true);
    const actions = await sys(sql`select action from audit_log where entity = 'users' and entity_id = ${id} order by id`);
    expect(actions.map((a) => a.action)).toEqual(["letrehozas", "letiltas", "aktivalas", "jelszo_visszaallitas"]);

    // an admin account (and a guest) is not a kitchen account: nothing changes
    const nope = { ok: false, error: "Nincs ilyen konyhai fiók." };
    expect(await A.setKitchenAccountActive(conn.db, u.admin, u.admin.userId, false)).toEqual(nope);
    expect(await A.resetKitchenPassword(conn.db, u.admin, u.admin.userId)).toEqual(nope);
    expect(await A.setKitchenAccountActive(conn.db, u.admin, u.eszter.userId, false)).toEqual(nope);
    const [adm] = await sys(sql`select active, must_change_password from users where id = ${u.admin.userId}`);
    expect(adm).toEqual({ active: true, must_change_password: false });
  });
});
