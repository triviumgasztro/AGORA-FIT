import { forcedToday, pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import { cancelMyOrderDay, getOrderContext, placeMyOrder, quoteMyOrder, type OrderRequest } from "@/server/dal/orders";
import * as A from "@/server/dal/admin-orders";
import * as H from "@/server/dal/admin-holds";
import * as K from "@/server/dal/admin-kinalat";
import { getKitchenDay } from "@/server/dal/kitchen";
import { addDays, todayIso } from "@/lib/ordering/calendar";
import type { MealSlot } from "@/lib/types";

/*
 * H5 (2026-12-26): a kitchen workday, end to end on the demo data. Two guests order for two days, the admin
 * confirms; then a recipe is withdrawn, a guest cancels one day, and a recipe's amounts change after the order.
 *
 * The rule under test: the kitchen makes only what the system lets it make. For every day the dish counts, the
 * labels, the packing list and the database agree; a held or cancelled line appears on none of them; the kitchen
 * can change nothing – not an order's state, not a line, not a hold.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = forcedToday ?? todayIso(Date.now());
const u = {} as Record<"admin" | "bence" | "eszter" | "kitchen", AuthUser>;
const no = {} as Record<"bence" | "eszter", string>;
let D = "";
let D2 = "";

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
const orderId = async (n: string) => Number((await sys(sql`select id from orders where number = ${n}`))[0].id);
const SLOTS: MealSlot[] = ["reggeli", "ebed", "vacsora"];

async function order(user: AuthUser, days: string[]) {
  const ctx = await getOrderContext(conn.db, user);
  const choices = days.flatMap((date) =>
    SLOTS.map((slot) => {
      const dish = ctx.menu[slot].find((x) => x.blocked === null);
      if (!dish) throw new Error(`${slot}: nincs rendelhető étel`);
      return { date, slot, source: "etlap" as const, recipeId: dish.recipeId };
    }),
  );
  const req: OrderRequest = {
    choices,
    mode: "szemelyes_atvetel",
    frequency: "naponta",
    packaging: "komposztalhato",
    timeSlotId: "atvetel-17-20",
    address: { postalCode: "", city: "", street: "", note: "" },
    discount: "nincs",
    code: "",
  };
  const q = await quoteMyOrder(conn.db, user, req);
  const r = await placeMyOrder(conn.db, user, { ...req, riskNoticeId: ctx.riskNotice?.id ?? 0, acceptRisk: true, acceptSevere: false, expectedTotal: q.quote?.total ?? 0 });
  if (!r.ok) throw new Error(JSON.stringify(r) + JSON.stringify(q.errors));
  return r.number;
}

/** What the database says the kitchen makes that day: active lines of orders in a production state. */
async function dbPortions(date: string) {
  const [r] = await sys(sql`select coalesce(sum(i.quantity), 0)::int as n from order_items i join orders o on o.id = i.order_id
    where i.date = ${date} and i.status = 'aktiv' and o.status in ('visszaigazolva', 'elokeszites', 'elkeszult', 'atadasra_var', 'teljesitve')`);
  return Number(r.n);
}

/** The day's lists agree with each other and with the database; nothing held or cancelled is on them. */
async function consistent(date: string) {
  const k = await getKitchenDay(conn.db, u.kitchen, date);
  const dishes = k.dishes.reduce((n, d) => n + d.portions, 0);
  const variants = k.dishes.reduce((n, d) => n + d.variants.reduce((m, v) => m + v.count, 0), 0);
  const packed = k.packing.reduce((n, p) => n + p.items.reduce((m, i) => m + i.quantity, 0), 0);
  const bySlot = Object.values(k.totals.bySlot).reduce((n, x) => n + x, 0);
  const db = await dbPortions(date);
  expect({ dishes, variants, labels: k.labels.length, packed, bySlot }, date).toEqual({ dishes: db, variants: db, labels: db, packed: db, bySlot: db });
  expect(k.totals.portions).toBe(db);
  const made = new Set([...k.labels.map((l) => `${l.orderNumber}|${l.slot}`), ...k.packing.flatMap((p) => p.items.map((i) => `${p.orderNumber}|${i.slot}`))]);
  for (const h of [...k.held, ...k.cancelled]) expect(made.has(`${h.orderNumber}|${h.slot}`), `${h.orderNumber} ${h.slot}`).toBe(false);
  return k;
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
  u.kitchen = await login("konyha@example.hu");
  // Two consecutive days on which neither guest has ordered yet.
  const taken = new Set(
    [...(await getOrderContext(conn.db, u.bence)).taken, ...(await getOrderContext(conn.db, u.eszter)).taken].map((x) => x.split("|")[0]),
  );
  let day = addDays(today, 3);
  while (taken.has(day) || taken.has(addDays(day, 1))) day = addDays(day, 1);
  D = day;
  D2 = addDays(day, 1);
}, 180_000);

afterAll(async () => {
  await conn?.close();
});

describe("konyhai munkanap", () => {
  it("leadott, még nem visszaigazolt rendelés: csak várakozóként számít, nem gyártjuk", async () => {
    no.bence = await order(u.bence, [D, D2]);
    no.eszter = await order(u.eszter, [D, D2]);
    const k = await consistent(D);
    expect(k.labels.some((l) => l.orderNumber === no.bence || l.orderNumber === no.eszter)).toBe(false);
    expect(k.totals.pendingPortions).toBeGreaterThanOrEqual(6);
  });

  it("visszaigazolás után: étel- és adagszám, címke, csomagolás és adatbázis egyezik", async () => {
    for (const n of [no.bence, no.eszter]) expect((await A.setOrderStatus(conn.db, u.admin, await orderId(n), "visszaigazolva")).ok).toBe(true);
    for (const day of [D, D2]) {
      const k = await consistent(day);
      for (const n of [no.bence, no.eszter]) {
        expect(k.labels.filter((l) => l.orderNumber === n)).toHaveLength(3);
        expect(k.packing.find((p) => p.orderNumber === n)?.items.map((i) => i.slot)).toEqual(SLOTS);
      }
      expect(k.totals.bySlot.reggeli).toBeGreaterThanOrEqual(2);
      // Raw need = portioned ÷ yield, line by line.
      for (const n of k.needs) if (n.raw !== null && n.yieldFactor) expect(n.raw).toBeCloseTo(n.portioned / n.yieldFactor, 6);
    }
  });

  it("visszavont recept: a tétel visszatartva, egyik listán sincs; újbóli jóváhagyás és admin feloldás után újra gyártható", async () => {
    const [line] = await sys(sql`select i.id, i.recipe_id, i.slot::text as slot from order_items i join orders o on o.id = i.order_id
      where o.number = ${no.bence} and i.date = ${D} and i.slot = 'vacsora'`);
    const recipeId = Number(line.recipe_id);
    expect((await K.setRecipeStatus(conn.db, u.admin, recipeId, "archivalt")).ok).toBe(true);
    let k = await consistent(D);
    expect(k.held).toContainEqual(expect.objectContaining({ orderNumber: no.bence, slot: "vacsora", reason: "a receptet visszavonták" }));
    // Every order of that recipe on that day is held, Eszter's too if she chose it – none is made.
    expect(k.dishes.some((d) => d.recipeId === recipeId)).toBe(false);
    // Release is refused while the recipe is withdrawn – and the kitchen cannot release at all.
    expect((await H.releaseHeldItem(conn.db, u.admin, Number(line.id), "egyeztetve")).ok).toBe(false);
    await expect(H.releaseHeldItem(conn.db, u.kitchen, Number(line.id), "egyeztetve")).rejects.toThrow();
    expect((await K.setRecipeStatus(conn.db, u.admin, recipeId, "jovahagyva")).ok).toBe(true);
    k = await consistent(D);
    expect(k.held.some((h) => h.orderNumber === no.bence && h.slot === "vacsora")).toBe(true);
    expect((await H.releaseHeldItem(conn.db, u.admin, Number(line.id), "A recept újra jóváhagyva, a vendéggel egyeztetve (teszt).")).ok).toBe(true);
    k = await consistent(D);
    expect(k.held.some((h) => h.orderNumber === no.bence && h.slot === "vacsora")).toBe(false);
    expect(k.labels.filter((l) => l.orderNumber === no.bence && l.slot === "vacsora")).toHaveLength(1);
  });

  it("egy nap lemondása (admin; a vendégé alapból ki van kapcsolva): azon a napon lemondottként szerepel, a másik nap változatlan", async () => {
    const before = await getKitchenDay(conn.db, u.kitchen, D);
    expect(await cancelMyOrderDay(conn.db, u.eszter, no.eszter, D2, "Elutazom (teszt).")).toEqual({
      ok: false,
      error: "Egy-egy nap lemondása jelenleg csak ügyfélszolgálatunkon keresztül lehetséges.",
    });
    const r = await A.cancelOrderDay(conn.db, u.admin, await orderId(no.eszter), D2, "A vendég telefonon jelezte (teszt).");
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    const k2 = await consistent(D2);
    expect(k2.cancelled.filter((c) => c.orderNumber === no.eszter)).toHaveLength(3);
    expect(k2.labels.some((l) => l.orderNumber === no.eszter)).toBe(false);
    const k = await consistent(D);
    expect(k.labels.filter((l) => l.orderNumber === no.eszter).length).toBe(before.labels.filter((l) => l.orderNumber === no.eszter).length);
    expect(k.totals.portions).toBe(before.totals.portions);
  });

  it("a recept változott a rendelés után: jelölve, de a rendeléskor tárolt adagot gyártjuk", async () => {
    const [line] = await sys(sql`select i.recipe_id from order_items i join orders o on o.id = i.order_id
      where o.number = ${no.eszter} and i.date = ${D} and i.slot = 'ebed'`);
    const recipeId = Number(line.recipe_id);
    const before = await getKitchenDay(conn.db, u.kitchen, D);
    const label = (k: typeof before) => k.labels.find((l) => l.orderNumber === no.eszter && l.slot === "ebed")!;
    const dish = (k: typeof before) => k.dishes.find((d) => d.recipeId === recipeId)!;
    expect(dish(before).changedSinceOrder).toEqual([]);
    const [item] = await sys(sql`select id, amount, min_amount, max_amount from recipe_items where recipe_id = ${recipeId} order by position, id limit 1`);
    expect(
      (
        await K.updateRecipeItem(conn.db, u.admin, Number(item.id), {
          amount: Number(item.amount) + 10,
          minAmount: item.min_amount === null ? null : Number(item.min_amount),
          maxAmount: item.max_amount === null ? null : Number(item.max_amount) + 10,
        })
      ).ok,
    ).toBe(true);
    const after = await consistent(D);
    expect(dish(after).changedSinceOrder).toEqual(expect.arrayContaining([no.eszter]));
    expect(label(after).portionWeight).toBe(label(before).portionWeight);
    expect(after.needs).toEqual(before.needs);
  });

  it("a konyha semmit nem módosíthat: rendelés, tétel, visszatartás, állapot", async () => {
    const id = await orderId(no.bence);
    await expect(A.setOrderStatus(conn.db, u.kitchen, id, "elokeszites")).rejects.toThrow();
    await expect(A.cancelOrderDay(conn.db, u.kitchen, id, D, "x")).rejects.toThrow();
    await expect(as(u.kitchen, sql`update orders set status = 'elkeszult' where id = ${id}`)).rejects.toThrow(/permission denied/);
    await expect(as(u.kitchen, sql`update order_items set status = 'aktiv' where order_id = ${id}`)).rejects.toThrow(/permission denied/);
    await expect(as(u.kitchen, sql`insert into order_item_holds (order_item_id, kind) select id, 'allergia' from order_items where order_id = ${id} limit 1`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(as(u.kitchen, sql`update order_item_holds set resolution = 'feloldva'`)).rejects.toThrow(/permission denied/);
    expect((await sys(sql`select status::text as s from orders where id = ${id}`))[0].s).toBe("visszaigazolva");
  });

  it("állapotlépések: előkészítés → elkészült; a visszatartott tétel ettől sem kerül gyártásba", async () => {
    // Hold one of Bence's D2 lines by withdrawing its recipe, then move the order on.
    const [line] = await sys(sql`select i.recipe_id from order_items i join orders o on o.id = i.order_id
      where o.number = ${no.bence} and i.date = ${D2} and i.slot = 'reggeli'`);
    expect((await K.setRecipeStatus(conn.db, u.admin, Number(line.recipe_id), "archivalt")).ok).toBe(true);
    const id = await orderId(no.bence);
    for (const to of ["elokeszites", "elkeszult"]) expect((await A.setOrderStatus(conn.db, u.admin, id, to)).ok, to).toBe(true);
    const k = await consistent(D2);
    expect(k.held).toContainEqual(expect.objectContaining({ orderNumber: no.bence, slot: "reggeli" }));
    expect(k.labels.some((l) => l.orderNumber === no.bence && l.slot === "reggeli")).toBe(false);
    // The D2 dinner is still held from the earlier withdrawal (only the D line was released): one portion is made.
    expect(k.held.filter((h) => h.orderNumber === no.bence).map((h) => h.slot).sort()).toEqual(["reggeli", "vacsora"]);
    expect(k.labels.filter((l) => l.orderNumber === no.bence).map((l) => l.slot)).toEqual(["ebed"]);
  });
});
