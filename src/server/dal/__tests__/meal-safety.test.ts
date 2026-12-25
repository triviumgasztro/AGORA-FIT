import { pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import { getMyActiveDiet } from "@/server/dal/customer";
import { getOrderContext, type Dish } from "@/server/dal/orders";
import { guestDiets } from "@/server/dal/admin-orders";
import { getCustomerDiets } from "@/server/dal/trainer";
import { addComposedMeal, copyDiet, getDietEditor, setDietStatus } from "@/server/dal/trainer-diets";
import { DAYS, SLOTS } from "@/lib/diet-editor";
import type { MealSafety } from "@/server/dal/meal-safety";
import { UNASSESSED_WARNING } from "@/lib/allergen-warnings";
import { addDays, mondayOf, todayIso } from "@/lib/ordering/calendar";
import type { DayKey, DietPlan, Meal } from "@/lib/types";

/*
 * The guest's diet views (Ma, Hét, the meal sheet) showed no allergen information at all: a guest could read
 * a meal there without its allergens, its „nyomokban” risks, the "not assessed" warning of a meal without a
 * recipe – or the fact that it is no longer allowed for them. Now every diet read from the database carries
 * the same verdict the order flow gives (server/dal/meal-safety), for the guest, the admin and the trainer.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const realToday = todayIso(Date.now());
const today = realToday <= addDays(mondayOf(realToday), 3) ? realToday : addDays(mondayOf(realToday), 7);
/** The same moment for every call: on Friday–Sunday the tests run on the coming Monday. */
const at = Date.parse(`${today}T08:00:00Z`);
const u = {} as Record<"admin" | "trainer" | "eszter" | "bence", AuthUser>;

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const customerId = async (email: string) =>
  (await sys(sql`select c.id from customers c join users us on us.id = c.user_id where us.email = ${email}`))[0].id as number;
const mealsOf = (diet: DietPlan) => diet.days.flatMap((d) => d.meals.map((m) => ({ day: d.day as DayKey, m })));
/** The verdict fields of a dish or a meal, comparable. */
const verdict = (s: MealSafety | Dish): MealSafety => ({
  allergens: [...s.allergens].sort(),
  allergenDataMissing: s.allergenDataMissing,
  mayContain: s.mayContain,
  crossContactUnassessed: s.crossContactUnassessed,
  blocked: s.blocked,
  warnings: s.warnings,
  unavailable: s.unavailable,
});
const safetyOf = (m: Meal) => {
  expect(m.safety, `${m.name}: allergen data on the diet view`).toBeDefined();
  return verdict(m.safety!);
};

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.admin = await login("admin@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.bence = await login("toth.bence@example.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("the guest's diet views carry the order flow's allergen verdict", () => {
  it("every meal has it; a meal without a recipe is marked as not assessed; it equals the order flow's", async () => {
    // Eszter: crustacean allergy, an uploaded diet – no meal has a recipe.
    const diet = (await getMyActiveDiet(conn.db, u.eszter, today))!;
    const meals = mealsOf(diet);
    expect(meals.length).toBeGreaterThan(0);
    for (const { m } of meals) {
      const s = safetyOf(m);
      expect(s.crossContactUnassessed).toBe(true);
      expect(s.warnings).toContain(UNASSESSED_WARNING);
      expect(s.blocked).toBeNull();
    }
    const ctx = await getOrderContext(conn.db, u.eszter, at);
    let compared = 0;
    for (const { day, m } of meals) {
      const dish = ctx.diet?.meals[day]?.[m.slot];
      if (!dish) continue;
      compared++;
      expect(safetyOf(m)).toEqual(verdict(dish));
    }
    expect(compared).toBeGreaterThan(0);
  });

  it("the admin's and the trainer's view of a guest's diet carry the same verdict as the guest's own", async () => {
    // Eszter's diet as the admin sees it.
    const mine = mealsOf((await getMyActiveDiet(conn.db, u.eszter, today))!);
    const { active } = await guestDiets(conn.db, u.admin, await customerId("kovacs.eszter@example.hu"), at);
    expect(active).not.toBeNull();
    const theirs = mealsOf(active!);
    expect(theirs.map(({ m }) => safetyOf(m))).toEqual(mine.map(({ m }) => safetyOf(m)));

    // Bence (tree-nut allergy, trainer Szabó Dániel): his diet as he and as his trainer see it.
    const bence = await getMyActiveDiet(conn.db, u.bence, today);
    expect(bence).not.toBeNull();
    const byTrainer = (await getCustomerDiets(conn.db, u.trainer, await customerId("toth.bence@example.hu"))).find((x) => x.id === bence!.id);
    expect(byTrainer).toBeDefined();
    expect(mealsOf(byTrainer!).map(({ m }) => safetyOf(m))).toEqual(mealsOf(bence!).map(({ m }) => safetyOf(m)));
    // A meal with a recipe is not "not assessed"; one without is.
    const [withRecipe] = await sys(sql`select count(*)::int as n from diet_meals where diet_id = ${Number(bence!.id)} and recipe_id is not null`);
    const unassessed = mealsOf(bence!).filter(({ m }) => m.safety!.crossContactUnassessed).length;
    expect(unassessed).toBe(mealsOf(bence!).length - (withRecipe.n as number));
  });

  it("an ingredient that gains the guest's allergen after the diet was approved: every view blocks the meal", async () => {
    const diet = (await getMyActiveDiet(conn.db, u.eszter, today))!;
    const { day, m } = mealsOf(diet)[0];
    const [row] = await sys(sql`select dmi.ingredient_id as ing from diet_meal_items dmi join diet_meals dm on dm.id = dmi.meal_id
      where dm.diet_id = ${Number(diet.id)} and dm.day = ${day} and dm.slot = ${m.slot} order by dmi.position limit 1`);
    await withContext(conn.db, contextOf(u.admin), (tx) =>
      tx.execute(sql`update ingredients set allergens = array_append(coalesce(allergens, '{}'), 'rakfelek') where id = ${row.ing as number}`),
    );

    const after = (await getMyActiveDiet(conn.db, u.eszter, today))!;
    const meal = mealsOf(after).find((x) => x.day === day && x.m.slot === m.slot)!.m;
    expect(meal.safety!.allergens).toContain("rakfelek");
    expect(meal.safety!.blocked).toMatch(/Összetevőként tartalmazza: rákfélék/);

    const { active } = await guestDiets(conn.db, u.admin, await customerId("kovacs.eszter@example.hu"), at);
    expect(mealsOf(active!).find((x) => x.day === day && x.m.slot === m.slot)!.m.safety!.blocked).toBe(meal.safety!.blocked);

    const dish = (await getOrderContext(conn.db, u.eszter, at)).diet?.meals[day]?.[m.slot];
    if (dish) expect(dish.blocked).toBe(meal.safety!.blocked);
  });
});

describe("publishing a diet re-checks every meal against the guest's current allergies (0016)", () => {
  it("a draft meal that became forbidden since it was added blocks publishing – through the trainer and raw SQL alike", async () => {
    // Bence (tree-nut allergy): a copy of his draft diet for a later period, and a composed meal in it.
    const [draft] = await sys(sql`select d.id from diets d join customers c on c.id = d.customer_id join users us on us.id = c.user_id
      where us.email = 'toth.bence@example.hu' and d.status = 'piszkozat' order by d.id limit 1`);
    const copy = await copyDiet(conn.db, u.trainer, draft.id as number, { title: "Teszt – közzététel", validFrom: addDays(today, 70), validTo: addDays(today, 76) });
    expect(copy.ok).toBe(true);
    const dietId = (copy as { value: number }).value;
    const editor = await getDietEditor(conn.db, u.trainer, dietId);
    const component = editor.components.find((c) => !c.verdict.blocked)!;
    const free = DAYS.flatMap((day) => SLOTS.map((slot) => ({ day, slot }))).find((x) => !editor.meals.some((m) => m.day === x.day && m.slot === x.slot))!;
    expect((await addComposedMeal(conn.db, u.trainer, dietId, { ...free, name: "Teszt közzétételi étel", ingredientId: component.ingredientId, amount: 100 })).ok).toBe(true);

    // The component's documentation turns out to list tree nuts.
    const asAdmin = (q: SQL) => withContext(conn.db, contextOf(u.admin), (tx) => tx.execute(q));
    await asAdmin(sql`update ingredients set allergens = array_append(coalesce(allergens, '{}'), 'diofelek') where id = ${component.ingredientId}`);
    const refused = await setDietStatus(conn.db, u.trainer, dietId, "jovahagyva");
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error).toMatch(/nem tehető közzé.*összetevőként tartalmazza: diofelek/);
    await expect(asAdmin(sql`update diets set status = 'jovahagyva' where id = ${dietId}`)).rejects.toThrow();
    expect((await sys(sql`select status::text as s from diets where id = ${dietId}`))[0].s).toBe("piszkozat");

    // Corrected data: it can be published.
    await asAdmin(sql`update ingredients set allergens = array_remove(allergens, 'diofelek') where id = ${component.ingredientId}`);
    expect((await setDietStatus(conn.db, u.trainer, dietId, "jovahagyva")).ok).toBe(true);
  });
});
