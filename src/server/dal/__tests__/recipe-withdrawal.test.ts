import { pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext, type DbContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import { getKitchenDay } from "@/server/dal/kitchen";
import { getOrderContext, quoteMyOrder, type OrderRequest } from "@/server/dal/orders";
import { getMyActiveDiet } from "@/server/dal/customer";
import { addRecipeItem, setRecipeStatus } from "@/server/dal/admin-kinalat";
import { addRecipeMeal, getDietEditor, removeMeal, setDietStatus } from "@/server/dal/trainer-diets";
import { setOrderStatus } from "@/server/dal/admin-orders";
import { addDays, dayKeyOf, mondayOf, todayIso } from "@/lib/ordering/calendar";
import type { MealSlot } from "@/lib/types";

/*
 * A recipe withdrawn or changed after a diet was approved (0018). Before, the diet's meal stayed orderable as it
 * was: the order trigger checked the recipe's approval only for menu lines. Now the meal is re-evaluated on every
 * path – the guest's diet views and order flow, the trainer's editor, publishing, the database itself – and the
 * lines already ordered with a withdrawn recipe are held: the kitchen does not make them, the admin decides.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const realToday = todayIso(Date.now());
// Mon–Thu: the guest's two-week diet still has orderable days ahead (the window opens two days out).
const today = realToday <= addDays(mondayOf(realToday), 3) ? realToday : addDays(mondayOf(realToday), 7);
const at = Date.parse(`${today}T08:00:00Z`);
const d = (n: number) => addDays(today, n);
const u = {} as Record<"kitchen" | "admin" | "bence" | "trainer", AuthUser>;

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const raw = (ctx: DbContext, ...qs: SQL[]) =>
  withContext(conn.db, ctx, async (tx) => {
    for (const q of qs) await tx.execute(q);
  }).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
  });
const statusOf = async (itemId: number) => (await sys(sql`select status::text as s from order_items where id = ${itemId}`))[0].s as string;
const base = (over: Partial<OrderRequest> = {}): OrderRequest => ({
  choices: [],
  mode: "szemelyes_atvetel",
  frequency: "naponta",
  packaging: "komposztalhato",
  timeSlotId: "atvetel-17-20",
  address: { postalCode: "", city: "", street: "", note: "" },
  discount: "nincs",
  code: "",
  ...over,
});

/** A day of Bence's approved diet, open for ordering, with none of its meals ordered yet. */
async function freePlanDay() {
  const ctx = await getOrderContext(conn.db, u.bence, at);
  const taken = new Set(ctx.taken.map((k) => k.split("|")[0]));
  for (let x = ctx.window.first; x <= ctx.diet!.validTo; x = addDays(x, 1)) {
    if (!taken.has(x) && ctx.diet!.meals[dayKeyOf(x)]?.reggeli) return { ctx, date: x };
  }
  throw new Error("no free plan day");
}
const planDish = (ctx: Awaited<ReturnType<typeof getOrderContext>>, date: string, slot: MealSlot) => ctx.diet!.meals[dayKeyOf(date)]![slot]!;

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.kitchen = await login("konyha@example.hu");
  u.admin = await login("admin@example.hu");
  u.bence = await login("toth.bence@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("a recipe changed after the diet was approved", () => {
  it("the diet's meal is re-evaluated everywhere: not orderable (server and database), shown to guest and trainer, the draft not publishable", async () => {
    const { ctx, date } = await freePlanDay();
    const before = planDish(ctx, date, "reggeli");
    expect(before.unavailable).toBeNull();
    expect(before.blocked).toBeNull();
    const recipeId = before.recipeId!;
    // An ingredient Bence may eat (known allergen data, no tree nut), not yet in the recipe.
    const [extra] = await sys(sql`select id from ingredients where allergens is not null and not ('diofelek' = any(allergens)) and active
      and id not in (select ingredient_id from recipe_items where recipe_id = ${recipeId}) order by id limit 1`);
    expect((await addRecipeItem(conn.db, u.admin, recipeId, { ingredientId: extra.id as number, amount: 5, minAmount: null, maxAmount: null })).ok).toBe(true);

    // Order flow: shown as not orderable, with the reason; the allergy verdict is untouched.
    const after = await getOrderContext(conn.db, u.bence, at);
    const dish = planDish(after, date, "reggeli");
    expect(dish.unavailable).toMatch(/megváltozott/);
    expect(dish.blocked).toBeNull();
    const choices = (["reggeli", "ebed", "vacsora"] as MealSlot[]).map((slot) => ({ date, slot, source: "terv" as const, recipeId: null }));
    const q = await quoteMyOrder(conn.db, u.bence, base({ choices }), at);
    expect(q.ok).toBe(false);
    expect(q.errors.join(" ")).toMatch(/most nem rendelhető.*megváltozott/);

    // The database refuses it too, whatever the client sends.
    const [h] = await sys(sql`select (select id from pricing_settings where active) as pricing, (select id from risk_notices where active) as notice`);
    const dietId = after.diet!.id;
    await expect(
      withContext(conn.db, contextOf(u.bence), async (tx) => {
        const a = (await tx.execute(sql`insert into risk_acknowledgements (customer_id, notice_id) values (${u.bence.customerId}, ${h.notice}) returning id`)).rows[0] as { id: number };
        const o = (
          await tx.execute(sql`insert into orders (number, customer_id, mode, time_slot_id, time_slot_label, frequency, packaging, first_date, last_date,
            meal_count, meals_subtotal, packaging_total, drop_count, delivery_total, discount_total, total, pricing_settings_id, diet_id, risk_acknowledgement_id)
            values ('', ${u.bence.customerId}, 'szemelyes_atvetel', 'x', 'x', 'naponta', 'komposztalhato', ${date}, ${date}, 1, 3000, 0, 1, 0, 0, 3000, ${h.pricing}, ${dietId}, ${a.id})
            returning id`)
        ).rows[0] as { id: number };
        await tx.execute(sql`insert into order_items (order_id, date, slot, meal_name, items_snapshot, unit_price, source, recipe_id)
          values (${o.id}, ${date}, 'reggeli', ${dish.name}, '[]'::jsonb, 3000, 'terv', ${recipeId})`);
      }).catch((e: unknown) => {
        throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
      }),
    ).rejects.toThrow(/most nem rendelhető.*megváltozott/);

    // The guest's week view says it; so does the trainer's editor.
    const week = await getMyActiveDiet(conn.db, u.bence, today);
    const meal = week!.days.find((x) => x.day === dayKeyOf(date))!.meals.find((m) => m.slot === "reggeli")!;
    expect(meal.safety?.unavailable).toMatch(/megváltozott/);
    const editor = await getDietEditor(conn.db, u.trainer, dietId);
    const stale = editor!.meals.filter((m) => m.recipeId === recipeId);
    expect(stale.length).toBeGreaterThan(0);
    for (const m of stale) expect(m.problem).toMatch(/megváltozott/);
    expect(editor!.meals.filter((m) => m.recipeId !== recipeId).every((m) => m.problem === null)).toBe(true);

    // The draft for the next period uses the same recipe: it cannot be published until the meals are refreshed.
    const [draft] = await sys(sql`select id from diets where customer_id = ${u.bence.customerId} and status = 'piszkozat' order by id limit 1`);
    const refused = await setDietStatus(conn.db, u.trainer, draft.id as number, "jovahagyva");
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.error).toMatch(/nem tehető közzé.*megváltozott/);
    // The trainer picks the recipe again (its current lines): then it can be published.
    const draftEditor = await getDietEditor(conn.db, u.trainer, draft.id as number);
    for (const m of draftEditor!.meals.filter((x) => x.problem !== null)) {
      expect((await removeMeal(conn.db, u.trainer, m.id)).ok).toBe(true);
      expect((await addRecipeMeal(conn.db, u.trainer, draft.id as number, { day: m.day, slot: m.slot, recipeId: m.recipeId!, portionFactor: m.portionFactor })).ok).toBe(true);
    }
    expect((await getDietEditor(conn.db, u.trainer, draft.id as number))!.meals.every((m) => m.problem === null)).toBe(true);
    expect(await setDietStatus(conn.db, u.trainer, draft.id as number, "jovahagyva")).toMatchObject({ ok: true });
    // Back to draft, so the other tests see the demo as it was.
    expect(await setDietStatus(conn.db, u.trainer, draft.id as number, "piszkozat")).toMatchObject({ ok: true });
  });
});

describe("a recipe withdrawn after orders were placed", () => {
  it("its future lines are held with the reason: the kitchen does not make them, release only with a re-approved recipe and a note", async () => {
    // A future, active recipe line of Bence's 0421, of a recipe that has not changed in this file.
    const [line] = await sys(sql`select oi.id, oi.recipe_id, oi.date::text as date, oi.slot::text as slot, o.id as order_id from order_items oi join orders o on o.id = oi.order_id
      where o.number = 'AF-2026-0421' and oi.recipe_id is not null and oi.status = 'aktiv' and oi.date >= ${d(2)}
        and oi.slot <> 'reggeli' order by oi.date, oi.id limit 1`);
    const recipeId = line.recipe_id as number;
    const sameRecipe = await sys(sql`select oi.id from order_items oi join orders o on o.id = oi.order_id
      where oi.recipe_id = ${recipeId} and oi.status = 'aktiv' and oi.date >= ${today} and o.status::text not in ('teljesitve', 'lemondva')`);
    const pastOrDone = await sys(sql`select oi.id from order_items oi join orders o on o.id = oi.order_id
      where oi.recipe_id = ${recipeId} and oi.status = 'aktiv' and (oi.date < ${today} or o.status::text in ('teljesitve', 'lemondva'))`);

    expect((await setRecipeStatus(conn.db, u.admin, recipeId, "archivalt")).ok).toBe(true);

    // Every future line of the recipe is held; past and finished ones are left alone.
    for (const x of sameRecipe) expect(await statusOf(x.id as number)).toBe("recept_visszavonva");
    for (const x of pastOrDone) expect(await statusOf(x.id as number)).toBe("aktiv");
    // Recorded: why and when, and the change in the audit log.
    const [hold] = await sys(sql`select kind, reason, held_at, held_by, resolution from order_item_holds where order_item_id = ${line.id}`);
    expect(hold).toMatchObject({ kind: "recept", resolution: null, held_by: u.admin.userId });
    expect(hold.reason).toMatch(/visszavonták/);
    const [log] = await sys(sql`select details from audit_log where action = 'recept_visszavonas' and entity_id = ${recipeId} order by id desc limit 1`);
    expect((log.details as { order_items: number[] }).order_items).toContain(line.id);

    // The kitchen (once the order is confirmed): listed as held with the reason, not among the portions to make.
    expect((await setOrderStatus(conn.db, u.admin, line.order_id as number, "visszaigazolva")).ok).toBe(true);
    const kitchen = await getKitchenDay(conn.db, u.kitchen, line.date as string);
    expect(kitchen.held.find((x) => x.orderNumber === "AF-2026-0421")?.reason).toMatch(/visszavonták/);
    expect(kitchen.dishes.some((x) => x.recipeId === recipeId)).toBe(false);
    const packed = kitchen.packing.find((p) => p.orderNumber === "AF-2026-0421")?.items ?? [];
    expect(packed.some((x) => x.slot === line.slot)).toBe(false);

    // No way around it: a release needs a note, and a re-approved recipe – the database checks both.
    const release = (note: string) =>
      raw(contextOf(u.admin), sql`select set_config('app.status_note', ${note}, true)`, sql`update order_items set status = 'aktiv' where id = ${line.id}`);
    await expect(release("")).rejects.toThrow(/indoklás/);
    await expect(release("A vendéggel egyeztetve")).rejects.toThrow(/receptjét visszavonták/);
    // The content of a placed line cannot be rewritten to slip past the checks (nor its price).
    await expect(raw(contextOf(u.admin), sql`update order_items set unit_price = 1 where id = ${line.id}`)).rejects.toThrow(/nem módosítható/);
    await expect(raw(contextOf(u.admin), sql`update order_items set items_snapshot = '[]'::jsonb where id = ${line.id}`)).rejects.toThrow(/nem módosítható/);

    // Approving the recipe again does not release anything by itself: the admin decides, with a note.
    expect((await setRecipeStatus(conn.db, u.admin, recipeId, "jovahagyva")).ok).toBe(true);
    expect(await statusOf(line.id as number)).toBe("recept_visszavonva");
    await release("A recept újra jóváhagyva, a vendéggel egyeztetve");
    expect(await statusOf(line.id as number)).toBe("aktiv");
    const [done] = await sys(sql`select resolution, resolution_note, resolved_by from order_item_holds where order_item_id = ${line.id}`);
    expect(done).toMatchObject({ resolution: "feloldva", resolved_by: u.admin.userId });
    expect(done.resolution_note).toMatch(/újra jóváhagyva/);
    // The other held lines of that recipe wait for their own decision.
    for (const x of sameRecipe.filter((x) => x.id !== line.id)) expect(await statusOf(x.id as number)).toBe("recept_visszavonva");
  });

  it("an inactive recipe counts as withdrawn too; a cancelled line cannot be revived", async () => {
    const [line] = await sys(sql`select oi.id, oi.recipe_id from order_items oi join orders o on o.id = oi.order_id
      where o.number = 'AF-2026-0421' and oi.recipe_id is not null and oi.status = 'aktiv' and oi.date >= ${d(2)} order by oi.date desc, oi.id limit 1`);
    await raw(contextOf(u.admin), sql`update recipes set active = false where id = ${line.recipe_id}`);
    expect(await statusOf(line.id as number)).toBe("recept_visszavonva");
    const cancel = (note: string) =>
      raw(contextOf(u.admin), sql`select set_config('app.status_note', ${note}, true)`, sql`update order_items set status = 'lemondva' where id = ${line.id}`);
    await expect(cancel("")).rejects.toThrow(/indoklás/);
    await cancel("A recept megszűnt, a vendég visszatérítést kér");
    expect(await statusOf(line.id as number)).toBe("lemondva");
    const [done] = await sys(sql`select resolution, resolution_note from order_item_holds where order_item_id = ${line.id}`);
    expect(done).toMatchObject({ resolution: "lemondva", resolution_note: "A recept megszűnt, a vendég visszatérítést kér" });
    await raw(contextOf(u.admin), sql`update recipes set active = true where id = ${line.recipe_id}`);
    await expect(
      raw(contextOf(u.admin), sql`select set_config('app.status_note', 'vissza', true)`, sql`update order_items set status = 'aktiv' where id = ${line.id}`),
    ).rejects.toThrow(/Lemondott tétel/);
    // The admin reads the holds; no one writes them by hand.
    await expect(raw(contextOf(u.admin), sql`update order_item_holds set reason = 'x'`)).rejects.toThrow();
    await expect(raw(contextOf(u.admin), sql`delete from order_item_holds`)).rejects.toThrow();
    await expect(raw(contextOf(u.bence), sql`select 1 from order_item_holds`)).rejects.toThrow();
  });
});
