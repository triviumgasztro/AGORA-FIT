import { pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import { getOrderContext, placeMyOrder, quoteMyOrder, type OrderRequest } from "@/server/dal/orders";
import { setDietStatus } from "@/server/dal/trainer-diets";
import { addDays, dayKeyOf, mondayOf, todayIso } from "@/lib/ordering/calendar";
import { dietOn, type LiveChoice } from "@/lib/ordering/live";
import type { MealSlot } from "@/lib/types";

/*
 * Several consecutive approved diets (0020). Before, the order screen loaded only the first approved diet that
 * overlapped the four-week window, and an order belonged to one diet: while one diet lasted, the guest could not order
 * the next one's weeks. Now every approved diet in the window is offered, each day from the diet in force that day,
 * one order may span them (each line keeps its own diet), and the database checks each line against its own diet.
 * The deadline (two days), the window (four weeks) and the minimum (2000 Ft) are unchanged.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const realToday = todayIso(Date.now());
// Mon–Thu: the next diet (from the Monday two weeks on) starts inside the four-week window.
const today = realToday <= addDays(mondayOf(realToday), 3) ? realToday : addDays(mondayOf(realToday), 7);
const at = Date.parse(`${today}T08:00:00Z`);
const d = (n: number) => addDays(today, n);
const u = {} as Record<"bence" | "trainer" | "eszter", AuthUser>;

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const base = (choices: LiveChoice[]): OrderRequest => ({
  choices,
  mode: "szemelyes_atvetel",
  frequency: "naponta",
  packaging: "komposztalhato",
  timeSlotId: "atvetel-17-20",
  address: { postalCode: "", city: "", street: "", note: "" },
  discount: "nincs",
  code: "",
});
const plan = (date: string, ...slots: MealSlot[]): LiveChoice[] => slots.map((slot) => ({ date, slot, source: "terv", recipeId: null }));

let nextId = 0;

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.bence = await login("toth.bence@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  // The trainer publishes the next period's diet (it follows the current one, without overlap).
  const [next] = await sys(sql`select id from diets where customer_id = ${u.bence.customerId} and status = 'piszkozat' order by valid_from limit 1`);
  nextId = next.id as number;
  expect(await setDietStatus(conn.db, u.trainer, nextId, "jovahagyva")).toMatchObject({ ok: true });
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("consecutive approved diets", () => {
  it("both are offered, each day from the diet in force that day; the earlier one does not hide the later weeks", async () => {
    const ctx = await getOrderContext(conn.db, u.bence, at);
    expect(ctx.diets.map((x) => x.id)).toHaveLength(2);
    const [first, second] = ctx.diets;
    expect(second.id).toBe(nextId);
    expect(ctx.diet?.id).toBe(first.id);
    expect(first.validTo < second.validFrom).toBe(true);
    expect(second.validFrom <= ctx.window.last).toBe(true);
    expect(dietOn(ctx.diets, first.validTo)?.id).toBe(first.id);
    expect(dietOn(ctx.diets, second.validFrom)?.id).toBe(second.id);
    expect(Object.keys(second.meals).length).toBeGreaterThan(0);
  });

  it("one order spans both: each line keeps its own diet, checked by the database; the order keeps the first", async () => {
    const ctx = await getOrderContext(conn.db, u.bence, at);
    const [first, second] = ctx.diets;
    const taken = new Set(ctx.taken.map((k) => k.split("|")[0]));
    let a = ctx.window.first;
    while (taken.has(a) || !first.meals[dayKeyOf(a)]?.ebed) a = addDays(a, 1);
    expect(a <= first.validTo).toBe(true);
    const b = second.validFrom;
    const choices = [...plan(a, "ebed", "vacsora"), ...plan(b, "ebed", "vacsora")];
    const q = await quoteMyOrder(conn.db, u.bence, base(choices), at);
    expect(q.errors).toEqual([]);
    expect(q.ok).toBe(true);
    // A line of the later diet carries that diet's dish (not the earlier diet's meal of the same weekday).
    expect(q.quote!.lines.find((l) => l.date === b && l.slot === "ebed")!.name).toBe(second.meals[dayKeyOf(b)]!.ebed!.name);

    const placed = await placeMyOrder(
      conn.db,
      u.bence,
      { ...base(choices), riskNoticeId: ctx.riskNotice!.id, acceptRisk: true, acceptSevere: false, expectedTotal: q.quote!.total },
      at,
    );
    expect(placed).toMatchObject({ ok: true });
    const number = (placed as { number: string }).number;
    const lines = await sys(sql`select oi.date::text as date, oi.diet_id, o.diet_id as order_diet from order_items oi join orders o on o.id = oi.order_id
      where o.number = ${number} order by oi.date, oi.slot`);
    expect(lines).toHaveLength(4);
    for (const l of lines) expect(l.diet_id).toBe(l.date === b ? second.id : first.id);
    expect(lines[0].order_diet).toBe(first.id);
    // Ordered days are taken now.
    const after = await getOrderContext(conn.db, u.bence, at);
    expect(after.taken).toEqual(expect.arrayContaining([`${a}|ebed`, `${b}|vacsora`]));
  });

  it("the rules stay: two-day deadline, four-week window, 2000 Ft minimum, a day outside every diet", async () => {
    const ctx = await getOrderContext(conn.db, u.bence, at);
    const second = ctx.diets[1];
    expect((await quoteMyOrder(conn.db, u.bence, base(plan(d(1), "ebed")), at)).errors.join(" ")).toMatch(/lejárt a rendelési határidő/);
    expect((await quoteMyOrder(conn.db, u.bence, base(plan(d(29), "ebed")), at)).errors.join(" ")).toMatch(/4 hétre előre/);
    const free = addDays(second.validFrom, 1);
    const small = await quoteMyOrder(conn.db, u.bence, base(plan(free, "tizorai")), at);
    expect(small.ok).toBe(false);
    expect(small.errors.join(" ")).toMatch(/minimális kosárérték 2.?000 Ft/);
    const after = addDays(second.validTo, 1);
    if (after <= ctx.window.last) {
      expect((await quoteMyOrder(conn.db, u.bence, base(plan(after, "ebed")), at)).errors.join(" ")).toMatch(/nem szerepel a jóváhagyott étrendedben/);
    }
  });

  it("the database refuses a line pointing at another guest's diet, or a diet on a menu line", async () => {
    const [h] = await sys(sql`select (select id from pricing_settings where active) as pricing, (select id from risk_notices where active) as notice`);
    const [foreign] = await sys(sql`select id from diets where customer_id = ${u.eszter.customerId} and status = 'jovahagyva' limit 1`);
    const ctx = await getOrderContext(conn.db, u.bence, at);
    const second = ctx.diets[1];
    // A day of the later diet with a lunch, not ordered yet (one dish per meal is checked first).
    let date = second.validFrom;
    while (ctx.taken.includes(`${date}|ebed`) || !second.meals[dayKeyOf(date)]?.ebed) date = addDays(date, 1);
    expect(date <= second.validTo).toBe(true);
    const dish = second.meals[dayKeyOf(date)]!.ebed!;
    const menu = ctx.menu.ebed.find((m) => m.blocked === null && m.price !== null)!;
    const insert = (item: SQL) =>
      withContext(conn.db, contextOf(u.bence), async (tx) => {
        const a = (await tx.execute(sql`insert into risk_acknowledgements (customer_id, notice_id) values (${u.bence.customerId}, ${h.notice}) returning id`)).rows[0] as { id: number };
        const o = (
          await tx.execute(sql`insert into orders (number, customer_id, mode, time_slot_id, time_slot_label, frequency, packaging, first_date, last_date,
            meal_count, meals_subtotal, packaging_total, drop_count, delivery_total, discount_total, total, pricing_settings_id, diet_id, risk_acknowledgement_id)
            values ('', ${u.bence.customerId}, 'szemelyes_atvetel', 'x', 'x', 'naponta', 'komposztalhato', ${date}, ${date}, 1, 3000, 0, 1, 0, 0, 3000, ${h.pricing}, ${second.id}, ${a.id})
            returning id`)
        ).rows[0] as { id: number };
        await tx.execute(sql`insert into order_items (order_id, date, slot, meal_name, items_snapshot, unit_price, source, recipe_id, diet_id) values (${o.id}, ${item})`);
      }).catch((e: unknown) => {
        throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
      });
    await expect(insert(sql`${date}, 'ebed', ${dish.name}, '[]'::jsonb, 3000, 'terv', ${dish.recipeId}, ${foreign.id}`)).rejects.toThrow(/nem szerepel a jóváhagyott étrendedben/);
    await expect(insert(sql`${date}, 'ebed', ${menu.name}, '[]'::jsonb, 3000, 'etlap', ${menu.recipeId}, ${second.id}`)).rejects.toThrow(/nem tartozik étrend/);
  });
});
