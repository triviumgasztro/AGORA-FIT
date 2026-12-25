import { pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import { getKitchenDay } from "@/server/dal/kitchen";
import { getOrderContext, placeMyOrder, quoteMyOrder } from "@/server/dal/orders";
import { cancelOrder, setOrderStatus } from "@/server/dal/admin-orders";
import { addDays, mondayOf, todayIso } from "@/lib/ordering/calendar";

/*
 * Package 4: the kitchen's day – only confirmed orders are produced, counts and portion sizes per dish,
 * the ingredient needs with the yield, allergen data from the ingredients, lines held for an allergy
 * clash, severe-allergy measures, the packing list and the labels; and what the kitchen does not see.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
// The demo data puts Eszter's next-week order on next Monday–Friday; from Friday on, "today + 2/3" would fall
// into it. The reference day is therefore today from Monday to Thursday, otherwise the coming Monday.
const realToday = todayIso(Date.now());
const today = realToday <= addDays(mondayOf(realToday), 3) ? realToday : addDays(mondayOf(realToday), 7);
const d = (n: number) => addDays(today, n);
const u = {} as Record<"kitchen" | "admin" | "bence" | "eszter" | "reka" | "trainer", AuthUser>;

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const orderId = async (number: string) => (await sys(sql`select id from orders where number = ${number}`))[0].id as number;

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.kitchen = await login("konyha@example.hu");
  u.admin = await login("admin@example.hu");
  u.bence = await login("toth.bence@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.reka = await login("nagy.reka@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("who sees the kitchen's day", () => {
  it("the kitchen and the admin; not guests or trainers", async () => {
    expect((await getKitchenDay(conn.db, u.kitchen, d(2))).date).toBe(d(2));
    expect((await getKitchenDay(conn.db, u.admin, d(2))).date).toBe(d(2));
    for (const who of [u.bence, u.trainer]) await expect(getKitchenDay(conn.db, who, d(2))).rejects.toThrow(/jogosultság/);
    await expect(getKitchenDay(conn.db, u.kitchen, "2026-13-45'; --")).rejects.toThrow(/Hibás dátum/);
  });

  it("carries no prices, contact data, addresses or other health data", async () => {
    const day = await getKitchenDay(conn.db, u.kitchen, d(2));
    const json = JSON.stringify(day);
    for (const secret of ["example.hu", "+36", "Budapest", "unitPrice", "\"total\":", "Price", "rakfelek", "mustar", "Kovács Eszter"]) {
      expect(json).not.toContain(secret);
    }
    expect(json).toContain("Kovács E.");
  });
});

describe("the production of one day", () => {
  it("produces only confirmed orders and counts the ones still waiting for confirmation", async () => {
    // Day +2: Eszter's 0412 (confirmed, 5 meals) and Bence's 0421 (placed, 4 meals).
    const day = await getKitchenDay(conn.db, u.kitchen, d(2));
    expect(day.totals).toMatchObject({ portions: 5, orders: 1, pendingOrders: 1, pendingPortions: 4 });
    expect(day.dishes.map((x) => x.slot)).toEqual(["reggeli", "tizorai", "ebed", "uzsonna", "vacsora"]);
    expect(day.dishes.every((x) => x.portions === 1 && x.variants.length === 1)).toBe(true);
    expect(day.packing).toHaveLength(1);
    expect(day.packing[0]).toMatchObject({ orderNumber: "AF-2026-0412", guestLabel: "Kovács E.", fulfilment: "kiszallitas" });
    expect(day.labels).toHaveLength(5);

    expect(await setOrderStatus(conn.db, u.admin, await orderId("AF-2026-0421"), "visszaigazolva")).toMatchObject({ ok: true });
    const after = await getKitchenDay(conn.db, u.kitchen, d(2));
    expect(after.totals).toMatchObject({ portions: 9, orders: 2, pendingOrders: 0, pendingPortions: 0 });
    expect(after.labels).toHaveLength(9);
  });

  it("adds up the ingredients: what is portioned and the raw need with the yield", async () => {
    const day = await getKitchenDay(conn.db, u.kitchen, d(2));
    const [ing] = await sys(sql`select id, yield_factor::float as y, amount_basis from ingredients where slug = 'csirkemell'`);
    const need = day.needs.find((n) => n.ingredientId === ing.id);
    if (need) {
      expect(need.basis).toBe(ing.amount_basis);
      expect(need.raw).toBe(Math.round(need.portioned / (ing.y as number)));
    }
    expect(day.needs.length).toBeGreaterThan(5);
    for (const n of day.needs.filter((x) => x.raw !== null)) expect(n.raw).toBeGreaterThan(0);
  });

  it("takes allergens from the ingredient data and traces from the recorded cross-contact only", async () => {
    const day = await getKitchenDay(conn.db, u.kitchen, d(2));
    const egg = day.labels.find((l) => /tojás/i.test(l.name));
    if (egg) expect(egg.allergens).toContain("tojas");
    // Bence's hummus is a recipe with a recorded "may contain tree nuts". The recipe-less meals have no recipe
    // record and the demo records nothing on their ingredients: no trace, but flagged as not assessed
    // (the ingredient-level path is covered in cross-contact.test.ts).
    // The demo diet gives meals by weekday, so the hummus falls on day +2 or +3 depending on today's weekday (a
    // date-dependent assumption that failed on some weekdays): look on both days of Bence's order.
    const hummus = [...day.dishes, ...(await getKitchenDay(conn.db, u.kitchen, d(3))).dishes].find((x) => x.recipeId !== null && /Hummusz/.test(x.name));
    expect(hummus?.traces).toEqual(["diofelek"]);
    expect(day.dishes.filter((x) => x.recipeId === null).every((x) => x.traces.length === 0 && x.crossContactUnassessed)).toBe(true);
    for (const l of day.labels) {
      expect(l.ingredients.length).toBeGreaterThan(0);
      expect(l.allergenDataMissing).toBe(false);
    }
    // The storage note only as the admin recorded it on the recipe; a composed meal has none (blank on the label).
    const fromRecipe = new Set(day.dishes.filter((x) => x.recipeId !== null).map((x) => x.name));
    for (const l of day.labels) expect(l.storageNote).toBe(fromRecipe.has(l.name) ? "Hűtve, 0–5 °C között." : "");
  });

  it("holds the lines of an allergy clash out of production and lists them", async () => {
    const [item] = await sys(sql`select oi.items_snapshot from order_items oi join orders o on o.id = oi.order_id
      where o.number = 'AF-2026-0412' and oi.date = ${d(3)} and oi.slot = 'ebed'`);
    const ingredientId = (item.items_snapshot as { ingredientId?: number }[]).find((s) => typeof s.ingredientId === "number")!.ingredientId!;
    await sys(sql`insert into customer_dislikes (customer_id, ingredient_id) values (${u.eszter.customerId}, ${ingredientId})`);
    const day = await getKitchenDay(conn.db, u.kitchen, d(3));
    expect(day.held.length).toBeGreaterThan(0);
    expect(day.held.every((h) => h.orderNumber === "AF-2026-0412")).toBe(true);
    const produced = day.labels.filter((l) => l.orderNumber === "AF-2026-0412").length;
    expect(produced + day.held.reduce((n, h) => n + h.quantity, 0)).toBe(5);
    // Not what the guest avoids: only that the line is held.
    expect(JSON.stringify(day.held)).not.toMatch(/kerül|dislike/i);
    await sys(sql`delete from customer_dislikes where customer_id = ${u.eszter.customerId} and ingredient_id = ${ingredientId}`);
  });

  it("shows the approved measures for a severe-allergy portion, and only the severe allergen", async () => {
    const ctx = await getOrderContext(conn.db, u.reka);
    const dish = ctx.menu.vacsora.find((m) => m.blocked === null)!;
    const day = d(5);
    const req = {
      choices: [{ date: day, slot: "vacsora" as const, source: "etlap" as const, recipeId: dish.recipeId }],
      mode: "szemelyes_atvetel" as const,
      frequency: "naponta" as const,
      packaging: "komposztalhato" as const,
      timeSlotId: "atvetel-17-20",
      address: { postalCode: "", city: "", street: "", note: "" },
      discount: "nincs" as const,
      code: "",
    };
    const q = await quoteMyOrder(conn.db, u.reka, req);
    const placed = await placeMyOrder(conn.db, u.reka, { ...req, riskNoticeId: ctx.riskNotice!.id, acceptRisk: true, acceptSevere: true, expectedTotal: q.quote!.total });
    if (!placed.ok) throw new Error(placed.errors.join(" "));

    expect((await getKitchenDay(conn.db, u.kitchen, day)).severe).toEqual([]); // not confirmed yet
    await setOrderStatus(conn.db, u.admin, await orderId(placed.number), "visszaigazolva");
    const kitchen = await getKitchenDay(conn.db, u.kitchen, day);
    const severe = kitchen.severe.find((s) => s.orderNumber === placed.number)!;
    expect(severe.allergens).toEqual(["foldimogyoro"]);
    expect(severe.measures[0].measures).toEqual(expect.any(String));
    expect(kitchen.packing.find((p) => p.orderNumber === placed.number)?.items[0].severe).toEqual(["foldimogyoro"]);
    // The label carries the dish's allergens, not the guest's health data.
    const label = kitchen.labels.find((l) => l.orderNumber === placed.number)!;
    expect(JSON.stringify(label)).not.toContain("sulyos");
  });

  it("drops a cancelled order from production", async () => {
    const id = await orderId("AF-2026-0421");
    expect((await cancelOrder(conn.db, u.admin, id, "teszt")).ok).toBe(true);
    const day = await getKitchenDay(conn.db, u.kitchen, d(2));
    expect(day.packing.map((p) => p.orderNumber)).toEqual(["AF-2026-0412"]);
  });
});
