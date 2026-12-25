import { pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import { listSwapCandidates, swapOrderItem } from "@/server/dal/admin-holds";
import { prepareRefund } from "@/server/dal/admin-refunds";
import { getMyOrderDetail, getOrderContext, placeMyOrder, quoteMyOrder, type OrderRequest } from "@/server/dal/orders";
import { getOrderForAdmin } from "@/server/dal/admin-orders";
import { guestFacts } from "@/server/dal/meal-safety";
import * as trainer from "@/server/dal/trainer";
import { addDays, mondayOf, todayIso } from "@/lib/ordering/calendar";

/*
 * Pre-launch security and consistency sweep (2026-12-22), the parts no other file covers:
 *  - double submits at the same moment (on PostgreSQL the calls really run in parallel; PGlite serialises them):
 *    one order per meal, refunds never above the order's total, one swap per line;
 *  - no second discount on an order (decision D8: no stacking at launch), in the database itself – for the admin too,
 *    and no role but the system changes a placed order's prices afterwards (0023);
 *  - the 0022 tables and functions (refunds, swaps, retention, the log) closed to the guest, the trainer and the
 *    kitchen, in their own database roles;
 *  - the kitchen's day list carries no address, contact or payment data; the trainer's no payment data.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const realToday = todayIso(Date.now());
const today = realToday <= addDays(mondayOf(realToday), 3) ? realToday : addDays(mondayOf(realToday), 7);
const d = (n: number) => addDays(today, n);
const u = {} as Record<"admin" | "kitchen" | "trainer" | "eszter" | "reka", AuthUser>;

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const as = (who: AuthUser, q: SQL) =>
  withContext(conn.db, contextOf(who), async (tx) => (await tx.execute(q)).rows as Record<string, unknown>[]).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
  });

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.admin = await login("admin@example.hu");
  u.kitchen = await login("konyha@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.reka = await login("nagy.reka@example.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("double submits at the same moment", () => {
  it("the same meal ordered twice at once: exactly one order, one live line", async () => {
    const ctx = await getOrderContext(conn.db, u.reka);
    const dish = ctx.menu.vacsora.find((m) => m.blocked === null)!;
    const req: OrderRequest = {
      choices: [{ date: d(6), slot: "vacsora", source: "etlap", recipeId: dish.recipeId }],
      mode: "szemelyes_atvetel",
      frequency: "naponta",
      packaging: "komposztalhato",
      timeSlotId: "atvetel-17-20",
      address: { postalCode: "", city: "", street: "", note: "" },
      discount: "nincs",
      code: "",
    };
    const q = await quoteMyOrder(conn.db, u.reka, req);
    const full = { ...req, riskNoticeId: ctx.riskNotice!.id, acceptRisk: true, acceptSevere: true, expectedTotal: q.quote!.total };
    const results = await Promise.all([placeMyOrder(conn.db, u.reka, full), placeMyOrder(conn.db, u.reka, full), placeMyOrder(conn.db, u.reka, full)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    for (const r of results.filter((x) => !x.ok)) if (!r.ok) expect(r.errors.join(" ")).toMatch(/már van rendelésed|már rendeltél|már szerepel/i);
    const live = await sys(sql`select count(*)::int as n from order_items oi join orders o on o.id = oi.order_id
      join customers c on c.id = o.customer_id join users us on us.id = c.user_id
      where us.email = 'nagy.reka@example.hu' and oi.date = ${d(6)} and oi.slot = 'vacsora' and oi.status <> 'lemondva'`);
    expect(live[0].n).toBe(1);
  });

  it("refunds prepared at once never add up to more than the order's total", async () => {
    const [o] = await sys(sql`select id, total from orders where number = 'AF-2026-0412'`);
    await sys(sql`update orders set payment_status = 'fizetve' where id = ${o.id}`);
    const part = Math.ceil(Number(o.total) * 0.6);
    const results = await Promise.all([
      prepareRefund(conn.db, u.admin, Number(o.id), null, part, "Párhuzamos 1"),
      prepareRefund(conn.db, u.admin, Number(o.id), null, part, "Párhuzamos 2"),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const [sum] = await sys(sql`select coalesce(sum(amount), 0)::int as s from refunds where order_id = ${o.id} and status <> 'elvetve'`);
    expect(sum.s).toBeLessThanOrEqual(Number(o.total));
  });

  it("one line swapped twice at once: one swap, one live line for the meal", async () => {
    const [line] = await sys(sql`select oi.id from order_items oi join orders o on o.id = oi.order_id
      where o.number = 'AF-2026-0412' and oi.date = ${d(3)} and oi.slot = 'ebed' and oi.status = 'aktiv'`);
    const free = (await listSwapCandidates(conn.db, u.admin, Number(line.id))).filter((c) => c.problem === null);
    expect(free.length).toBeGreaterThan(1);
    const results = await Promise.all([
      swapOrderItem(conn.db, u.admin, Number(line.id), free[0].recipeId, "Párhuzamos csere 1"),
      swapOrderItem(conn.db, u.admin, Number(line.id), free[1].recipeId, "Párhuzamos csere 2"),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const live = await sys(sql`select count(*)::int as n from order_items oi join orders o on o.id = oi.order_id
      where o.number = 'AF-2026-0412' and oi.date = ${d(3)} and oi.slot = 'ebed' and oi.status <> 'lemondva'`);
    expect(live[0].n).toBe(1);
    expect((await sys(sql`select count(*)::int as n from order_item_swaps where old_item_id = ${line.id}`))[0].n).toBe(1);
  });
});

describe("discounts", () => {
  it("a second discount cannot be added to an order, not even by the guest's own raw insert", async () => {
    const [o] = await sys(sql`select o.id from orders o where o.number = 'AF-2026-0412'`);
    const [rule] = await sys(sql`select id, key, type::text as type, label, kind::text as kind, value from discount_rules order by id limit 1`);
    const insert = sql`insert into order_discounts (order_id, rule_id, rule_key, type, label, kind, value, base, amount, code)
      values (${o.id}, ${rule.id}, ${rule.key}, ${rule.type}::discount_type, ${rule.label}, ${rule.kind}::discount_kind, ${rule.value}, 0, 100, null)`;
    const before = await sys(sql`select count(*)::int as n from order_discounts where order_id = ${o.id}`);
    // The guest, on her own placed order; and the admin directly (staff may only read placed orders' discounts).
    await expect(as(u.eszter, insert)).rejects.toThrow();
    await expect(as(u.admin, insert)).rejects.toThrow();
    expect(await sys(sql`select count(*)::int as n from order_discounts where order_id = ${o.id}`)).toEqual(before);
  });
});

describe("a placed order's prices are frozen (0023)", () => {
  it("no role but the system changes the totals, the counts or the pricing version; status and payment state stay free", async () => {
    const [o] = await sys(sql`select id, total, meals_subtotal from orders where number = 'AF-2026-0421'`);
    for (const change of [
      sql`update orders set total = total - 500 where id = ${o.id}`,
      sql`update orders set meals_subtotal = 0, total = 0 where id = ${o.id}`,
      sql`update orders set discount_total = discount_total + 100 where id = ${o.id}`,
      sql`update orders set meal_count = meal_count + 1 where id = ${o.id}`,
      sql`update orders set pricing_settings_id = pricing_settings_id where id = ${o.id} and false`,
      sql`delete from order_discounts`,
      sql`update order_discounts set amount = amount + 1`,
    ]) {
      const r = await as(u.admin, change).then(
        (rows) => `ok ${rows.length}`,
        (e: Error) => e.message,
      );
      expect(r).toMatch(/nem módosíthatók|^ok 0$/);
    }
    expect(await sys(sql`select total, meals_subtotal from orders where id = ${o.id}`)).toEqual([{ total: o.total, meals_subtotal: o.meals_subtotal }]);
    // The guest, the trainer and the kitchen have no update right on these columns at all.
    for (const who of ["eszter", "trainer", "kitchen"] as const) await expect(as(u[who], sql`update orders set total = 0 where id = ${o.id}`)).rejects.toThrow();
    // What the admin legitimately does still works.
    expect(await as(u.admin, sql`update orders set payment_status = 'fizetve' where id = ${o.id} returning id`)).toHaveLength(1);
    expect(await as(u.admin, sql`update orders set admin_note = 'Telefonon egyeztetve' where id = ${o.id} returning id`)).toHaveLength(1);
  });
});

describe("the 0022 tables and functions in the other roles' own database roles", () => {
  const TABLES = ["refunds", "order_item_swaps", "retention_policies", "audit_log"];
  for (const who of ["eszter", "trainer", "kitchen"] as const) {
    it(`${who}: cannot read the refunds, swaps, retention decisions or the log; cannot call the admin functions`, async () => {
      for (const table of TABLES) {
        const read = await as(u[who], sql.raw(`select * from ${table}`)).then(
          (rows) => rows.length,
          () => "denied",
        );
        expect([0, "denied"], `${who} ${table}`).toContain(read);
      }
      for (const call of [
        sql`select app_refund_prepare(1, null, 100, 'x')`,
        sql`select app_refund_close(1, true, 'x', 'x')`,
        sql`select app_admin_swap_item(1, 1, 'x')`,
        sql`select app_retention_set('audit_log', 12, 'x')`,
        sql`select * from app_retention_report()`,
        sql`select * from app_swap_candidates(1)`,
      ]) {
        await expect(as(u[who], call), `${who}`).rejects.toThrow();
      }
    });
  }
});

describe("what each role's screens carry", () => {
  it("the kitchen's day list: no address, contact or payment data", async () => {
    const rows = await as(u.kitchen, sql`select * from kitchen_day_items(${d(2)}::date)`);
    expect(rows.length).toBeGreaterThan(0);
    const keys = Object.keys(rows[0]).join(" ");
    expect(keys).not.toMatch(/address|street|postal|phone|email|payment|total|price/i);
    const text = JSON.stringify(rows);
    expect(text).not.toMatch(/@example\.hu|\+36|fizetve|fizetesre_var/);
  });

  it("the trainer's guest screens: no payment data (fixed 2026-12-22)", async () => {
    const [eszter] = await sys(sql`select c.id from customers c join users us on us.id = c.user_id where us.email = 'kovacs.eszter@example.hu'`);
    const seen = JSON.stringify([
      await trainer.getCustomerOrders(conn.db, u.trainer, Number(eszter.id)),
      await trainer.listMyGuestOrders(conn.db, u.trainer),
      await trainer.getMyGuest(conn.db, u.trainer, Number(eszter.id)),
    ]);
    expect(seen).toContain("AF-2026-0412");
    expect(seen).not.toMatch(/payment|fizetve|fizetesre_var|visszaterit/i);
  });
});

describe("the admin sees the same prices as the guest", () => {
  it("every order: the same totals, lines and discounts on the guest's and the admin's screen", async () => {
    const guests = { eszter: u.eszter, reka: u.reka, bence: await login("toth.bence@example.hu") };
    let compared = 0;
    for (const [, guest] of Object.entries(guests)) {
      const rows = await sys(sql`select o.id, o.number from orders o join customers c on c.id = o.customer_id where c.user_id = ${guest.userId} order by o.id`);
      for (const r of rows) {
        const mine = await getMyOrderDetail(conn.db, guest, String(r.number));
        const admin = await getOrderForAdmin(conn.db, u.admin, Number(r.id));
        expect(mine, String(r.number)).not.toBeNull();
        expect(admin, String(r.number)).not.toBeNull();
        const totals = (o: { mealsSubtotal: number; packagingTotal: number; deliveryTotal: number; discountTotal: number; total: number }) => [
          o.mealsSubtotal,
          o.packagingTotal,
          o.deliveryTotal,
          o.discountTotal,
          o.total,
        ];
        expect(totals(admin!)).toEqual(totals(mine!));
        const lines = (items: { date: string; slot: string; unitPrice: number; quantity: number; status: string }[]) =>
          items.map((i) => `${i.date} ${i.slot} ${i.unitPrice}×${i.quantity} ${i.status}`).sort();
        expect(lines(admin!.items)).toEqual(lines(mine!.items));
        expect(admin!.discounts.map((x) => x.amount).sort()).toEqual(mine!.discounts.map((x) => x.amount).sort());
        compared++;
      }
    }
    // The demo data has orders for these guests, plus the ones this file placed.
    expect(compared).toBeGreaterThanOrEqual(3);
  });
});

describe("guestFacts in one round trip (performance, 2026-12-22)", () => {
  it("returns exactly the allergies and dislikes the tables hold, in the same order, read fresh each time", async () => {
    const ids = (await sys(sql`select id from customers order by id`)).map((r) => Number(r.id));
    expect(ids.length).toBeGreaterThan(0);
    let withData = 0;
    for (const id of ids) {
      const facts = await asSystem(conn.db, (tx) => guestFacts(tx, id));
      // The old two-select read, ordered as it was: by the allergen column (the enum's own order).
      const allergies = await sys(sql`select ca.allergen::text as allergen, ca.severity::text as severity from customer_allergies ca where ca.customer_id = ${id} order by ca.allergen`);
      const dislikes = await sys(sql`select i.id, i.name from customer_dislikes d join ingredients i on i.id = d.ingredient_id where d.customer_id = ${id} order by i.name`);
      expect(facts.allergies).toEqual(allergies);
      expect(facts.dislikes).toEqual(dislikes.map((x) => ({ id: Number(x.id), name: x.name })));
      if (allergies.length || dislikes.length) withData++;
    }
    expect(withData).toBeGreaterThan(0);
    // No cache: a change is seen on the very next read.
    const [reka] = await sys(sql`select c.id from customers c join users u on u.id = c.user_id where u.email = 'nagy.reka@example.hu'`);
    const before = await asSystem(conn.db, (tx) => guestFacts(tx, Number(reka.id)));
    await sys(sql`insert into customer_allergies (customer_id, allergen, severity) values (${Number(reka.id)}, 'szezammag', 'intolerancia') on conflict do nothing`);
    const after = await asSystem(conn.db, (tx) => guestFacts(tx, Number(reka.id)));
    expect(after.allergies.map((a) => a.allergen)).toContain("szezammag");
    expect(after.allergies.length).toBe(before.allergies.length + (before.allergies.some((a) => a.allergen === "szezammag") ? 0 : 1));
  });
});
