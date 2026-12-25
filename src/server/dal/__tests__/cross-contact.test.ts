import { pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import { getKitchenDay, PRODUCTION_STATUSES } from "@/server/dal/kitchen";
import { getOrderContext, type Dish } from "@/server/dal/orders";
import { getOrderForAdmin, setOrderStatus } from "@/server/dal/admin-orders";
import { deleteIngredientCrossContact, getIngredient, getRecipe, saveIngredientCrossContact } from "@/server/dal/admin-kinalat";
import { addComposedMeal, getDietEditor, judge } from "@/server/dal/trainer-diets";
import { DAYS, SLOTS } from "@/lib/diet-editor";
import { mealTraces } from "@/server/dal/cross-contact";
import { UNASSESSED_WARNING } from "@/lib/allergen-warnings";
import type { Allergen } from "@/server/db/schema";
import { addDays, mondayOf, todayIso } from "@/lib/ordering/calendar";

/*
 * Allergen and cross-contact warnings along the whole data path, with or without a recipe (0014).
 * Before 0014 a „nyomokban” risk could only be recorded on a recipe, so a recipe-less diet meal – the
 * uploaded sample diet is all recipe-less – reached the kitchen, the guest and the admin with no trace
 * warning at all. Now the ingredient carries its own entries, every meal inherits them, the kitchen sees
 * them through its own function, and a meal without a recipe is flagged as not assessed. Nothing is loosened:
 * a severe allergy still needs a valid assessment (and loses it when an ingredient's entry changes).
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
// As in kitchen.test.ts: the reference day keeps Eszter's confirmed order (0412) on today + 2.
const realToday = todayIso(Date.now());
const today = realToday <= addDays(mondayOf(realToday), 3) ? realToday : addDays(mondayOf(realToday), 7);
const d = (n: number) => addDays(today, n);
const u = {} as Record<"kitchen" | "admin" | "eszter" | "reka" | "trainer", AuthUser>;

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
const entry = (allergen: Allergen, reason = "A beszállítói specifikáció szerint (teszt).") =>
  ({ allergen, risk: "nyomokban", source: "alapanyag_dokumentacio", reason }) as const;

type Snap = { ingredientId?: number; ingredient: string }[];
/** Eszter's confirmed 0412 lunch on day +2: a meal of the uploaded diet, without a recipe. */
async function recipeLessLunch() {
  const [row] = await sys(sql`select oi.id, oi.meal_name, oi.recipe_id, oi.items_snapshot from order_items oi join orders o on o.id = oi.order_id
    where o.number = 'AF-2026-0412' and oi.date = ${d(2)} and oi.slot = 'ebed'`);
  const snap = row.items_snapshot as Snap;
  const ids = snap.map((s) => s.ingredientId).filter((x): x is number => typeof x === "number");
  const ings = await sys(sql`select id, name, allergens::text[] as allergens from ingredients where id in ${sql.raw(`(${ids.join(",")})`)}`);
  return {
    itemId: row.id as number,
    name: row.meal_name as string,
    recipeId: row.recipe_id as number | null,
    ingredients: ings as { id: number; name: string; allergens: Allergen[] }[],
    contained: new Set(ings.flatMap((i) => (i.allergens as Allergen[]) ?? [])),
  };
}

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.kitchen = await login("konyha@example.hu");
  u.admin = await login("admin@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.reka = await login("nagy.reka@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("the database: who may read and write an ingredient's cross-contact entries", () => {
  it("guests and trainers read the risk, not the reason or who recorded it; nobody but the admin writes", async () => {
    const [ing] = await sys(sql`select id from ingredients order by id limit 1`);
    const saved = await saveIngredientCrossContact(conn.db, u.admin, ing.id as number, entry("csillagfurt"));
    expect(saved.ok).toBe(true);
    for (const who of [u.eszter, u.trainer]) {
      const rows = await as(who, sql`select ingredient_id, allergen::text, risk::text from ingredient_cross_contact where ingredient_id = ${ing.id}`);
      expect(rows).toEqual([{ ingredient_id: ing.id, allergen: "csillagfurt", risk: "nyomokban" }]);
      await expect(as(who, sql`select reason from ingredient_cross_contact`)).rejects.toThrow(/permission denied/);
      await expect(as(who, sql`select recorded_by from ingredient_cross_contact`)).rejects.toThrow(/permission denied/);
      await expect(
        as(who, sql`insert into ingredient_cross_contact (ingredient_id, allergen, risk, reason) values (${ing.id}, 'gluten', 'nyomokban', 'x')`),
      ).rejects.toThrow(/permission denied/);
      await expect(as(who, sql`delete from ingredient_cross_contact`)).rejects.toThrow(/permission denied/);
    }
    // A guest may not record one through the admin's data layer either.
    await expect(saveIngredientCrossContact(conn.db, u.eszter, ing.id as number, entry("gluten"))).rejects.toThrow();
    // The kitchen has no table, only its function – which now returns the ingredient's traces.
    await expect(as(u.kitchen, sql`select allergen from ingredient_cross_contact`)).rejects.toThrow(/permission denied/);
    const [k] = await as(u.kitchen, sql`select traces from kitchen_ingredients(${sql.raw(`ARRAY[${ing.id}]::integer[]`)})`);
    expect(k.traces).toEqual(["csillagfurt"]);
    for (const who of [u.eszter, u.trainer]) {
      await expect(as(who, sql`select * from kitchen_ingredients(${sql.raw(`ARRAY[${ing.id}]::integer[]`)})`)).rejects.toThrow(/jogosultság|permission denied/);
    }
    // Recorded, validated, audited – and removable only by the admin.
    expect((await saveIngredientCrossContact(conn.db, u.admin, ing.id as number, { ...entry("gluten"), reason: "x" })).ok).toBe(false);
    const audit = await sys(sql`select action from audit_log where entity = 'ingredient_cross_contact' and entity_id = ${ing.id} order by id`);
    expect(audit.map((a) => a.action)).toEqual(["insert"]);
    expect((await getIngredient(conn.db, u.admin, ing.id as number))?.crossContact).toMatchObject([{ allergen: "csillagfurt", risk: "nyomokban" }]);
    expect((await deleteIngredientCrossContact(conn.db, u.admin, (saved as { value: number }).value)).ok).toBe(true);
    expect((await sys(sql`select action from audit_log where entity = 'ingredient_cross_contact' and entity_id = ${ing.id} order by id`)).map((a) => a.action)).toEqual([
      "insert",
      "delete",
    ]);
  });
});

describe("a recipe-less diet meal: the warnings reach the kitchen, the guest and the admin", () => {
  it("before: the kitchen flags the meal as not assessed and shows no invented trace", async () => {
    const lunch = await recipeLessLunch();
    expect(lunch.recipeId).toBeNull();
    const day = await getKitchenDay(conn.db, u.kitchen, d(2));
    const dish = day.dishes.find((x) => x.slot === "ebed" && x.name === lunch.name)!;
    expect(dish.recipeId).toBeNull();
    expect(dish.traces).toEqual([]);
    expect(dish.crossContactUnassessed).toBe(true);
    // A recipe-linked dish is not flagged (its kitchen process is recorded on the recipe).
    expect(day.dishes.filter((x) => x.recipeId !== null).every((x) => !x.crossContactUnassessed)).toBe(true);
    const label = day.labels.find((l) => l.orderNumber === "AF-2026-0412" && l.slot === "ebed")!;
    expect(label.traces).toEqual([]);
    expect(label.crossContactUnassessed).toBe(true);
  });

  it("after the admin records an ingredient's „nyomokban” risk: production list and label show it", async () => {
    const lunch = await recipeLessLunch();
    expect(lunch.contained.has("mustar")).toBe(false);
    const target = lunch.ingredients[0];
    expect((await saveIngredientCrossContact(conn.db, u.admin, target.id, entry("mustar"))).ok).toBe(true);

    const day = await getKitchenDay(conn.db, u.kitchen, d(2));
    const dish = day.dishes.find((x) => x.slot === "ebed" && x.name === lunch.name)!;
    expect(dish.traces).toContain("mustar");
    expect(dish.crossContactUnassessed).toBe(true);
    const label = day.labels.find((l) => l.orderNumber === "AF-2026-0412" && l.slot === "ebed")!;
    expect(label.traces).toContain("mustar");
    expect(label.allergenDataMissing).toBe(false);
    // The same for the admin opening the kitchen view.
    expect((await getKitchenDay(conn.db, u.admin, d(2))).dishes.find((x) => x.slot === "ebed" && x.name === lunch.name)?.traces).toContain("mustar");
  });

  it("never repeats a contained allergen as a trace (it is printed as contained)", async () => {
    // A recipe-less 0412 meal with an allergen-bearing ingredient and at least one more ingredient.
    const rows = await sys(sql`select oi.date::text as date, oi.slot::text as slot, oi.items_snapshot from order_items oi join orders o on o.id = oi.order_id
      where o.number = 'AF-2026-0412' and oi.recipe_id is null order by oi.date, oi.id`);
    let found: { date: string; slot: string; contained: Allergen; other: number } | null = null;
    for (const r of rows) {
      const ids = (r.items_snapshot as Snap).map((x) => x.ingredientId).filter((x): x is number => typeof x === "number");
      const ings = await sys(sql`select id, allergens::text[] as allergens from ingredients where id in ${sql.raw(`(${ids.join(",")})`)}`);
      const bearing = ings.find((i) => ((i.allergens as Allergen[]) ?? []).length > 0);
      const other = ings.find((i) => i.id !== bearing?.id);
      if (bearing && other) {
        found = { date: r.date as string, slot: r.slot as string, contained: (bearing.allergens as Allergen[])[0], other: other.id as number };
        break;
      }
    }
    expect(found).not.toBeNull();
    const f = found!;
    expect((await saveIngredientCrossContact(conn.db, u.admin, f.other, entry(f.contained))).ok).toBe(true);
    const label = (await getKitchenDay(conn.db, u.kitchen, f.date)).labels.find((l) => l.orderNumber === "AF-2026-0412" && l.slot === f.slot)!;
    expect(label.allergens).toContain(f.contained);
    expect(label.traces).not.toContain(f.contained);
    await sys(sql`delete from ingredient_cross_contact where ingredient_id = ${f.other} and allergen = ${f.contained}::allergen`);
  });

  it("the guest is warned about her intolerance on the recipe-less plan meal, and still may order it", async () => {
    // Eszter has a mustard intolerance (not severe): a „nyomokban” risk is a warning, as on a recipe.
    const lunch = await recipeLessLunch();
    const target = lunch.ingredients[0];
    const ctx = await getOrderContext(conn.db, u.eszter);
    const planDishes = Object.values(ctx.diet?.meals ?? {}).flatMap((day) => Object.values(day ?? {})) as Dish[];
    const using = planDishes.filter((x) => x.recipeId === null && x.items.some((i) => i.ingredientId === target.id));
    expect(using.length).toBeGreaterThan(0);
    for (const dish of using) {
      expect(dish.mayContain).toContain("mustar");
      expect(dish.crossContactUnassessed).toBe(true);
      if (dish.blocked === null) expect(dish.warnings).toEqual(expect.arrayContaining(["Nyomokban tartalmazhat: mustár", UNASSESSED_WARNING]));
    }
    // Every recipe-less plan meal is flagged; no menu dish (they all have a recipe) is.
    expect(planDishes.filter((x) => x.recipeId === null).every((x) => x.crossContactUnassessed)).toBe(true);
    const menu = Object.values(ctx.menu).flat();
    expect(menu.length).toBeGreaterThan(0);
    expect(menu.every((x) => !x.crossContactUnassessed && !x.warnings.includes(UNASSESSED_WARNING))).toBe(true);
    // Meals without the ingredient are not touched.
    const without = planDishes.filter((x) => !x.items.some((i) => i.ingredientId === target.id));
    expect(without.every((x) => !x.mayContain.includes("mustar"))).toBe(true);
  });

  it("the trainer's editor shows the same warnings on a composed meal, not on each component", async () => {
    // Bence (tree-nut allergy) has a draft diet by his trainer: a composed meal there is recipe-less.
    const [diet] = await sys(sql`select d.id from diets d join customers c on c.id = d.customer_id join users u on u.id = c.user_id
      where u.email = 'toth.bence@example.hu' and d.status = 'piszkozat' order by d.id limit 1`);
    const dietId = diet.id as number;
    const before = await getDietEditor(conn.db, u.trainer, dietId);
    const component = before.components.find((c) => !c.verdict.blocked)!;
    expect(component).toBeDefined();
    expect(before.components.every((c) => !c.verdict.warnings.includes(UNASSESSED_WARNING))).toBe(true);
    const free = DAYS.flatMap((day) => SLOTS.map((slot) => ({ day, slot }))).find((x) => !before.meals.some((m) => m.day === x.day && m.slot === x.slot))!;
    const added = await addComposedMeal(conn.db, u.trainer, dietId, { ...free, name: "Teszt összeállított étel", ingredientId: component.ingredientId, amount: 100 });
    expect(added.ok).toBe(true);
    const after = await getDietEditor(conn.db, u.trainer, dietId);
    const meal = after.meals.find((m) => m.day === free.day && m.slot === free.slot)!;
    expect(meal.recipeId).toBeNull();
    expect(meal.verdict.warnings).toContain(UNASSESSED_WARNING);
    expect(after.meals.filter((m) => m.recipeId !== null).every((m) => !m.verdict.warnings.includes(UNASSESSED_WARNING))).toBe(true);
    await sys(sql`delete from diet_meals where id = ${(added as { value: number }).value}`);
  });

  it("the admin's order view warns about the trace and the missing kitchen-process assessment", async () => {
    const lunch = await recipeLessLunch();
    const [o] = await sys(sql`select id from orders where number = 'AF-2026-0412'`);
    const order = await getOrderForAdmin(conn.db, u.admin, o.id as number);
    const item = order!.items.find((i) => i.id === lunch.itemId)!;
    expect(item.warnings).toContain(`Mustár (intolerancia) – nyomokban tartalmazhat: ${lunch.ingredients[0].name}`);
    expect(item.warnings).toContain(UNASSESSED_WARNING);
  });

  it("removing the entry removes the warning everywhere (nothing is cached)", async () => {
    const lunch = await recipeLessLunch();
    const [row] = await sys(sql`select id from ingredient_cross_contact where ingredient_id = ${lunch.ingredients[0].id} and allergen = 'mustar'`);
    expect((await deleteIngredientCrossContact(conn.db, u.admin, row.id as number)).ok).toBe(true);
    const dish = (await getKitchenDay(conn.db, u.kitchen, d(2))).dishes.find((x) => x.slot === "ebed" && x.name === lunch.name)!;
    expect(dish.traces).not.toContain("mustar");
    expect(dish.crossContactUnassessed).toBe(true);
  });
});

describe("a recipe-linked meal inherits its ingredients' entries too", () => {
  it("in the kitchen and on the admin's recipe page, next to the recipe's own", async () => {
    // A recipe-linked line of an order: confirmed (by the admin, as in the real flow) if it is not yet.
    const statuses = sql.raw(["leadva", ...PRODUCTION_STATUSES].map((s) => `'${s}'`).join(","));
    const [row] = await sys(sql`select o.id as order_id, o.status::text as status, oi.date::text as date, oi.recipe_id, oi.meal_name, oi.slot::text as slot, oi.items_snapshot
      from order_items oi join orders o on o.id = oi.order_id
      where oi.recipe_id is not null and o.status::text in (${statuses}) and oi.status = 'aktiv' order by oi.date, oi.id limit 1`);
    expect(row).toBeDefined();
    if (row.status === "leadva") expect((await setOrderStatus(conn.db, u.admin, row.order_id as number, "visszaigazolva")).ok).toBe(true);
    const ingredientId = (row.items_snapshot as Snap).find((s) => typeof s.ingredientId === "number")!.ingredientId!;
    expect((await saveIngredientCrossContact(conn.db, u.admin, ingredientId, entry("csillagfurt"))).ok).toBe(true);
    const day = await getKitchenDay(conn.db, u.kitchen, row.date as string);
    const dish = day.dishes.find((x) => x.recipeId === row.recipe_id && x.slot === row.slot)!;
    expect(dish.traces).toContain("csillagfurt");
    expect(dish.crossContactUnassessed).toBe(false);
    const recipe = await getRecipe(conn.db, u.admin, row.recipe_id as number);
    expect(recipe?.inheritedTraces.map((x) => x.allergen)).toContain("csillagfurt");
    await sys(sql`delete from ingredient_cross_contact where ingredient_id = ${ingredientId}`);
  });
});

describe("severe allergies: nothing is loosened", () => {
  it("an ingredient's new entry revokes the recipes' assessments for that allergen, and the dish is blocked again", async () => {
    // Réka's severe peanut allergy: a menu dish is orderable only on a valid, approved assessment.
    const before = await getOrderContext(conn.db, u.reka);
    const allowed = Object.values(before.menu)
      .flat()
      .find((x) => x.recipeId !== null && x.blocked === null)!;
    expect(allowed).toBeDefined();
    const valid = async (rid: number) =>
      (await sys(sql`select count(*)::int as n from severe_allergy_assessments where recipe_id = ${rid} and allergen = 'foldimogyoro' and revoked_at is null`))[0].n as number;
    expect(await valid(allowed.recipeId!)).toBeGreaterThan(0);
    // An entry for another allergen leaves the peanut assessment alone.
    const ingredientId = allowed.items[0].ingredientId;
    expect((await saveIngredientCrossContact(conn.db, u.admin, ingredientId, entry("csillagfurt"))).ok).toBe(true);
    expect(await valid(allowed.recipeId!)).toBeGreaterThan(0);
    // A peanut entry on one of its ingredients revokes it: the dish has to be assessed again.
    expect((await saveIngredientCrossContact(conn.db, u.admin, ingredientId, entry("foldimogyoro"))).ok).toBe(true);
    expect(await valid(allowed.recipeId!)).toBe(0);
    const [rev] = await sys(sql`select revoke_reason from severe_allergy_assessments where recipe_id = ${allowed.recipeId} and allergen = 'foldimogyoro' order by id desc limit 1`);
    expect(rev.revoke_reason).toMatch(/keresztszennyeződési adata megváltozott/);
    const after = await getOrderContext(conn.db, u.reka);
    const same = Object.values(after.menu)
      .flat()
      .find((x) => x.recipeId === allowed.recipeId)!;
    expect(same.blocked).toMatch(/Súlyos allergia/);
    expect(same.mayContain).toContain("foldimogyoro");
    // Taking the entry away does not bring the assessment back: a revoked one stays revoked.
    await sys(sql`delete from ingredient_cross_contact where ingredient_id = ${ingredientId}`);
    expect(await valid(allowed.recipeId!)).toBe(0);
  });
});

describe("the shared rule (judge) and the trace merge", () => {
  const facts = (severity: "allergia" | "intolerancia" | "sulyos") => ({
    allergies: [{ allergen: "mustar" as Allergen, severity, note: null }] as never,
    dislikes: [],
  });
  const parts = [
    { ingredientId: 1, allergens: [] as Allergen[], traces: ["mustar"] as Allergen[] },
    { ingredientId: 2, allergens: ["zeller"] as Allergen[] },
  ];

  it("warns on an ingredient's trace without a recipe, and with one; a recipe-less meal also as not assessed", () => {
    expect(judge(facts("allergia"), parts, null)).toEqual({ blocked: null, warnings: ["Nyomokban tartalmazhat: mustár", UNASSESSED_WARNING] });
    expect(judge(facts("intolerancia"), parts, { crossContact: [], severeOk: [] })).toEqual({ blocked: null, warnings: ["Nyomokban tartalmazhat: mustár"] });
    // No trace recorded: no trace warning invented – but without a recipe, "not assessed" is said.
    expect(judge(facts("allergia"), [{ ingredientId: 1, allergens: [] }], null)).toEqual({ blocked: null, warnings: [UNASSESSED_WARNING] });
    expect(judge(facts("allergia"), [{ ingredientId: 1, allergens: [] }], { crossContact: [], severeOk: [] })).toEqual({ blocked: null, warnings: [] });
    // A guest without any allergy gets no allergy warning in the list (the dish details still say it to everyone).
    expect(judge({ allergies: [], dislikes: [] }, parts, null)).toEqual({ blocked: null, warnings: [] });
  });

  it("keeps the severe rules: a recipe-less meal never, a recipe only with a valid assessment", () => {
    expect(judge(facts("sulyos"), parts, null).blocked).toMatch(/összeállított étel nem adható/);
    expect(judge(facts("sulyos"), parts, { crossContact: [], severeOk: [] }).blocked).toMatch(/nincs érvényes/);
    // A contained allergen still blocks, trace or not.
    expect(judge(facts("allergia"), [{ ingredientId: 1, allergens: ["mustar"], traces: ["mustar"] }], null).blocked).toMatch(/Összetevőként/);
  });

  it("merges the recipe's and the ingredients' traces, minus what is contained, in the fixed allergen order", () => {
    expect(mealTraces(parts, ["diofelek", "zeller"])).toEqual(["diofelek", "mustar"]);
    expect(mealTraces([{ allergens: null, traces: ["gluten"] }])).toEqual(["gluten"]);
    expect(mealTraces([])).toEqual([]);
  });
});
