import { and, asc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import type { Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import type { Allergen } from "@/server/db/schema";
import type { AuthUser } from "@/server/auth/core";
import { ALLERGEN_LABEL, SLOT_LABEL } from "@/lib/admin-labels";
import { DAYS, DAY_LABEL, PORTION_FACTORS, SLOTS, nutritionOf as per100Of, addNutrition, ZERO, type Day, type Per100, type Slot } from "@/lib/diet-editor";
import { ForbiddenError } from "./access";
import { fail, ok, type Result } from "./admin-common";
import { assertAssigned, guestFacts, trainerRead, trainerWrite, type GuestAllergy } from "./trainer";
import { ingredientTraces, withTraces } from "./cross-contact";
import { UNASSESSED_WARNING } from "@/lib/allergen-warnings";

/*
 * The trainer's diet editor (stage 4c). A trainer composes weekly diets for their own
 * guests from the catalogs AGORA assigned to them: approved recipes (amounts within the
 * recipe's ranges, times a portion factor) or meals built from standalone components.
 *
 * Two locks, as everywhere: these functions check the trainer, the guest and the
 * diet; the database checks them again (row-level security for whose diet it is, the
 * deferred meal trigger for catalog, ranges and allergens) and has the last word.
 * The editor only offers what the guest may have – the conflict rules below mirror
 * the database's app_meal_conflict, so nothing refused is ever offered.
 */

export { DAYS, DAY_LABEL, PORTION_FACTORS, SLOTS, type Day, type Slot };

const isDay = (v: string): v is Day => (DAYS as readonly string[]).includes(v);
const isSlot = (v: string): v is Slot => (SLOTS as readonly string[]).includes(v);
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isInt = (v: number) => Number.isInteger(v);
const round2 = (v: number) => Math.round(v * 100) / 100;

/* ============================================================ diet header */

export interface DietInput {
  title: string;
  validFrom: string;
  validTo: string;
  targetKcal: number;
  targetProtein: number;
  targetCarbs: number;
  targetFat: number;
}

export function validateDiet(i: DietInput): string | null {
  const title = i.title.trim();
  if (title.length < 1 || title.length > 80) return "A cím 1–80 karakter legyen.";
  if (!isDate(i.validFrom) || !isDate(i.validTo)) return "Add meg az érvényesség kezdetét és végét.";
  if (i.validFrom > i.validTo) return "Az érvényesség vége nem lehet a kezdete előtt.";
  if ((Date.parse(i.validTo) - Date.parse(i.validFrom)) / 86_400_000 > 91) return "Egy étrend legfeljebb 13 hétre szólhat; a folytatáshoz készíts másolatot.";
  if (!isInt(i.targetKcal) || i.targetKcal < 800 || i.targetKcal > 6000) return "A napi kalóriacél 800 és 6000 kcal közötti egész szám legyen.";
  for (const [label, v] of [["fehérje", i.targetProtein], ["szénhidrát", i.targetCarbs], ["zsír", i.targetFat]] as const) {
    if (!isInt(v) || v < 0 || v > 1000) return `A napi ${label}cél 0 és 1000 g közötti egész szám legyen.`;
  }
  return null;
}

const header = (i: DietInput) => ({
  title: i.title.trim(),
  validFrom: i.validFrom,
  validTo: i.validTo,
  targetKcal: i.targetKcal,
  targetProtein: i.targetProtein,
  targetCarbs: i.targetCarbs,
  targetFat: i.targetFat,
});

/*
 * Inserts name their columns explicitly: the trainer's database role may write only the
 * columns it was granted (not ids, approvals or publishing data), and a generated insert
 * lists every column.
 */
type NewItem = { ingredientId: number; amount: number; pieces?: number | null; preparation?: string | null; position: number; recipeItemId?: number | null };

async function insertDiet(tx: Tx, customerId: number, trainerId: number, h: ReturnType<typeof header>) {
  const r = await tx.execute(sql`
    insert into diets (customer_id, trainer_id, title, valid_from, valid_to, target_kcal, target_protein, target_carbs, target_fat, status, source)
    values (${customerId}, ${trainerId}, ${h.title}, ${h.validFrom}, ${h.validTo}, ${h.targetKcal}, ${h.targetProtein}, ${h.targetCarbs}, ${h.targetFat}, 'piszkozat', 'edzo')
    returning id`);
  return Number((r.rows[0] as { id: number }).id);
}

async function insertMeal(tx: Tx, m: { dietId: number; day: Day; slot: Slot; name: string; recipeId: number | null; kind: "recept" | "osszeallitott"; portionFactor: number }) {
  const r = await tx.execute(sql`
    insert into diet_meals (diet_id, day, slot, name, recipe_id, kind, portion_factor)
    values (${m.dietId}, ${m.day}::day_key, ${m.slot}::meal_slot, ${m.name}, ${m.recipeId}, ${m.kind}::diet_meal_kind, ${m.portionFactor})
    returning id`);
  return Number((r.rows[0] as { id: number }).id);
}

async function insertItems(tx: Tx, mealId: number, items: NewItem[]) {
  if (items.length === 0) return [];
  const rows = items.map(
    (i) => sql`(${mealId}, ${i.ingredientId}, ${i.amount}, ${i.pieces ?? null}, ${i.preparation ?? null}, ${i.position}, ${i.recipeItemId ?? null})`,
  );
  const r = await tx.execute(sql`
    insert into diet_meal_items (meal_id, ingredient_id, amount, pieces, preparation, position, recipe_item_id)
    values ${sql.join(rows, sql`, `)}
    returning id`);
  return (r.rows as { id: number }[]).map((x) => Number(x.id));
}

type OwnDiet = { id: number; customerId: number; status: string; validFrom: string; validTo: string; title: string };

/** The diet, if it is this trainer's own (made by them, for their guest). Throws otherwise. */
async function ownDiet(tx: Tx, trainerId: number, dietId: number): Promise<OwnDiet> {
  const [d] = await tx
    .select({
      id: t.diets.id,
      customerId: t.diets.customerId,
      status: t.diets.status,
      source: t.diets.source,
      trainerId: t.diets.trainerId,
      validFrom: t.diets.validFrom,
      validTo: t.diets.validTo,
      title: t.diets.title,
    })
    .from(t.diets)
    .where(eq(t.diets.id, dietId));
  // Row-level security hides other trainers' guests: for them the diet simply does not exist.
  if (!d) throw new ForbiddenError("Nincs ilyen étrend a vendégeid között.");
  if (d.source !== "edzo" || d.trainerId !== trainerId) throw new ForbiddenError("Ezt az étrendet nem te készítetted, ezért nem módosíthatod.");
  await assertAssigned(tx, trainerId, d.customerId);
  return { ...d, status: String(d.status) };
}

async function ownMeal(tx: Tx, trainerId: number, mealId: number) {
  const [m] = await tx
    .select({ id: t.dietMeals.id, dietId: t.dietMeals.dietId, kind: t.dietMeals.kind, recipeId: t.dietMeals.recipeId, portionFactor: t.dietMeals.portionFactor })
    .from(t.dietMeals)
    .where(eq(t.dietMeals.id, mealId));
  if (!m) throw new ForbiddenError("Nincs ilyen étkezés.");
  const diet = await ownDiet(tx, trainerId, m.dietId);
  return { ...m, diet };
}

/** Another published diet of the guest for an overlapping period, if any (the guest would see two). */
async function overlapping(tx: Tx, customerId: number, dietId: number, from: string, to: string) {
  const [d] = await tx
    .select({ title: t.diets.title, validFrom: t.diets.validFrom, validTo: t.diets.validTo })
    .from(t.diets)
    .where(and(eq(t.diets.customerId, customerId), ne(t.diets.id, dietId), eq(t.diets.status, "jovahagyva"), lte(t.diets.validFrom, to), gte(t.diets.validTo, from)));
  return d ?? null;
}

const overlapMessage = (d: { title: string; validFrom: string; validTo: string }) =>
  `A vendégnek erre az időszakra már van közzétett étrendje („${d.title}”, ${d.validFrom} – ${d.validTo}). Válassz másik időszakot, vagy azt vond vissza.`;

/** A new, empty draft for one of the trainer's guests. The guest does not see it until it is published. */
export function createDiet(db: Database, user: AuthUser, customerId: number, input: DietInput): Promise<Result<number>> {
  const error = validateDiet(input);
  if (error) return Promise.resolve(fail(error));
  return trainerWrite(db, user, async (tx, trainerId) => {
    await assertAssigned(tx, trainerId, customerId);
    return ok(await insertDiet(tx, customerId, trainerId, header(input)));
  });
}

export function updateDiet(db: Database, user: AuthUser, dietId: number, input: DietInput): Promise<Result<number>> {
  const error = validateDiet(input);
  if (error) return Promise.resolve(fail(error));
  return trainerWrite(db, user, async (tx, trainerId) => {
    const d = await ownDiet(tx, trainerId, dietId);
    if (d.status === "jovahagyva") {
      const other = await overlapping(tx, d.customerId, d.id, input.validFrom, input.validTo);
      if (other) return fail(overlapMessage(other));
    }
    await tx.update(t.diets).set(header(input)).where(eq(t.diets.id, dietId));
    return ok(dietId);
  });
}

/**
 * Publish (the guest sees it from now on), take back to draft, or archive.
 * Publishing needs at least one meal and no other published diet for the same days.
 */
export function setDietStatus(db: Database, user: AuthUser, dietId: number, status: "jovahagyva" | "piszkozat" | "lejart"): Promise<Result<number>> {
  if (!["jovahagyva", "piszkozat", "lejart"].includes(status)) return Promise.resolve(fail("Ismeretlen állapot."));
  return trainerWrite(db, user, async (tx, trainerId) => {
    const d = await ownDiet(tx, trainerId, dietId);
    if (status === "jovahagyva") {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.dietMeals).where(eq(t.dietMeals.dietId, dietId));
      if (n === 0) return fail("Üres étrendet nem lehet közzétenni: adj hozzá legalább egy étkezést.");
      const other = await overlapping(tx, d.customerId, d.id, d.validFrom, d.validTo);
      if (other) return fail(overlapMessage(other));
    }
    await tx.update(t.diets).set({ status }).where(eq(t.diets.id, dietId));
    return ok(dietId);
  });
}

/** A copy of one of the trainer's diets as a new draft for another period (e.g. the next weeks). */
export function copyDiet(db: Database, user: AuthUser, dietId: number, input: { title: string; validFrom: string; validTo: string }): Promise<Result<number>> {
  return trainerWrite(db, user, async (tx, trainerId) => {
    const d = await ownDiet(tx, trainerId, dietId);
    const [full] = await tx.select().from(t.diets).where(eq(t.diets.id, dietId));
    const next: DietInput = {
      title: input.title,
      validFrom: input.validFrom,
      validTo: input.validTo,
      targetKcal: full.targetKcal,
      targetProtein: full.targetProtein,
      targetCarbs: full.targetCarbs,
      targetFat: full.targetFat,
    };
    const error = validateDiet(next);
    if (error) return fail(error);
    const copyId = await insertDiet(tx, d.customerId, trainerId, header(next));
    const meals = await tx.select().from(t.dietMeals).where(eq(t.dietMeals.dietId, dietId)).orderBy(asc(t.dietMeals.id));
    for (const m of meals) await copyMeal(tx, m, copyId, m.day);
    return ok(copyId);
  });
}

async function copyMeal(tx: Tx, m: typeof t.dietMeals.$inferSelect, dietId: number, day: Day) {
  const copyId = await insertMeal(tx, { dietId, day, slot: m.slot, name: m.name, recipeId: m.recipeId, kind: m.kind, portionFactor: m.portionFactor });
  const items = await tx.select().from(t.dietMealItems).where(eq(t.dietMealItems.mealId, m.id)).orderBy(asc(t.dietMealItems.position));
  await insertItems(tx, copyId, items);
}

/** Copies one day's meals to other days of the same diet; slots already taken there are left alone. */
export function copyDay(db: Database, user: AuthUser, dietId: number, from: string, to: string[]): Promise<Result<{ copied: number; skipped: number }>> {
  if (!isDay(from) || to.length === 0 || !to.every(isDay)) return Promise.resolve(fail("Válaszd ki, melyik napot hova másolod."));
  return trainerWrite(db, user, async (tx, trainerId) => {
    await ownDiet(tx, trainerId, dietId);
    const meals = await tx.select().from(t.dietMeals).where(and(eq(t.dietMeals.dietId, dietId), eq(t.dietMeals.day, from)));
    if (meals.length === 0) return fail(`${DAY_LABEL[from]} még üres, nincs mit másolni.`);
    const taken = await tx.select({ day: t.dietMeals.day, slot: t.dietMeals.slot }).from(t.dietMeals).where(eq(t.dietMeals.dietId, dietId));
    let copied = 0;
    let skipped = 0;
    for (const day of new Set(to.filter((d): d is Day => d !== from))) {
      for (const m of meals) {
        if (taken.some((x) => x.day === day && x.slot === m.slot)) {
          skipped++;
          continue;
        }
        await copyMeal(tx, m, dietId, day);
        copied++;
      }
    }
    return ok({ copied, skipped });
  });
}

/** Copies one meal to the same slot on other days of its diet; a day whose slot is already taken is left alone. */
export function copyMealToDays(db: Database, user: AuthUser, mealId: number, to: string[]): Promise<Result<{ copied: number; skipped: number }>> {
  if (to.length === 0 || !to.every(isDay)) return Promise.resolve(fail("Jelöld ki, melyik napokra másolod az ételt."));
  return trainerWrite(db, user, async (tx, trainerId) => {
    const [m] = await tx.select().from(t.dietMeals).where(eq(t.dietMeals.id, mealId));
    if (!m) return fail("Nincs ilyen étkezés.");
    await ownDiet(tx, trainerId, m.dietId);
    const taken = await tx.select({ day: t.dietMeals.day }).from(t.dietMeals).where(and(eq(t.dietMeals.dietId, m.dietId), eq(t.dietMeals.slot, m.slot)));
    let copied = 0;
    let skipped = 0;
    for (const day of new Set(to.filter((d): d is Day => d !== m.day))) {
      if (taken.some((x) => x.day === day)) {
        skipped++;
        continue;
      }
      await copyMeal(tx, m, m.dietId, day);
      copied++;
    }
    return ok({ copied, skipped });
  });
}

/* ============================================================ conflicts (mirror of the database rule) */

export interface Verdict {
  /** Why the guest may not have it; null = allowed. */
  blocked: string | null;
  warnings: string[];
}

type Facts = { allergies: GuestAllergy[]; dislikes: { id: number; name: string }[] };
/** `traces`: the ingredient's own recorded „nyomokban” risks (cross-contact.ts), if loaded. */
type Part = { ingredientId: number; allergens: Allergen[] | null; traces?: readonly Allergen[] };

/**
 * The guest's allergies against a meal (3.6). Contained allergen or avoided ingredient: never.
 * Unknown allergen data: never, if the guest has any. Severe allergy: only a recipe with a valid,
 * approved assessment for that allergen – a composed meal never. Other allergies: a recorded
 * „nyomokban” risk – the recipe's or any ingredient's own – is a warning, recipe or not; and a meal
 * without a recipe is warned about as not assessed for cross-contact (its kitchen process never was).
 */
export function judge(facts: Facts, parts: Part[], recipe: { crossContact: { allergen: Allergen; risk: string }[]; severeOk: Allergen[] } | null): Verdict {
  const mine = new Set(facts.allergies.map((a) => a.allergen));
  for (const p of parts) {
    const hit = p.allergens?.find((a) => mine.has(a));
    if (hit) return { blocked: `Összetevőként tartalmazza: ${ALLERGEN_LABEL[hit].toLowerCase()}`, warnings: [] };
  }
  const avoided = facts.dislikes.find((d) => parts.some((p) => p.ingredientId === d.id));
  if (avoided) return { blocked: `A vendég kerülendő alapanyagát tartalmazza: ${avoided.name}`, warnings: [] };
  if ((mine.size > 0 || facts.dislikes.length > 0) && parts.some((p) => p.allergens === null)) {
    return { blocked: "Egy összetevőjének hiányzik az allergénadata", warnings: [] };
  }
  const warnings: string[] = [];
  for (const a of facts.allergies) {
    const label = ALLERGEN_LABEL[a.allergen].toLowerCase();
    if (a.severity === "sulyos") {
      if (!recipe) return { blocked: `Súlyos allergia (${label}): összeállított étel nem adható`, warnings: [] };
      if (!recipe.severeOk.includes(a.allergen)) return { blocked: `Súlyos allergia (${label}): nincs érvényes, jóváhagyott kockázatértékelés`, warnings: [] };
      warnings.push(`Súlyos allergia (${label}): jóváhagyott kockázatértékelés alapján adható`);
    } else if (
      recipe?.crossContact.some((c) => c.allergen === a.allergen && c.risk === "nyomokban") ||
      parts.some((p) => p.traces?.includes(a.allergen))
    ) {
      warnings.push(`Nyomokban tartalmazhat: ${label}`);
    }
  }
  if (!recipe && mine.size > 0) warnings.push(UNASSESSED_WARNING);
  return { blocked: null, warnings };
}

/* ============================================================ the editor's data */

export type { Per100 };

export interface EditorItem {
  id: number;
  ingredientId: number;
  name: string;
  unit: "g" | "ml";
  amount: number;
  min: number;
  max: number;
  per100: Per100;
}

export interface EditorMeal {
  id: number;
  day: Day;
  slot: Slot;
  name: string;
  kind: "recept" | "osszeallitott";
  recipeId: number | null;
  portionFactor: number;
  items: EditorItem[];
  verdict: Verdict;
}

export interface RecipeOption {
  id: number;
  name: string;
  slot: Slot;
  /** Nutrition of the base portion (factor 1). */
  base: Per100;
  ingredients: string[];
  verdict: Verdict;
}

export interface ComponentOption {
  ingredientId: number;
  name: string;
  unit: "g" | "ml";
  min: number;
  max: number;
  per100: Per100;
  verdict: Verdict;
}

const per100Cols = { kcal: t.ingredients.kcal, protein: t.ingredients.protein, carbs: t.ingredients.carbs, fat: t.ingredients.fat };

async function myCatalogIds(tx: Tx, trainerId: number) {
  const rows = await tx
    .select({ id: t.catalogs.id })
    .from(t.catalogs)
    .innerJoin(t.trainerCatalogs, eq(t.trainerCatalogs.catalogId, t.catalogs.id))
    .where(and(eq(t.trainerCatalogs.trainerId, trainerId), eq(t.catalogs.active, true)));
  return rows.map((r) => r.id);
}

async function recipeFacts(tx: Tx, recipeIds: number[], severe: Allergen[]) {
  if (recipeIds.length === 0) return { items: [], cross: [], severeOk: new Map<number, Allergen[]>() };
  const items = await tx
    .select({
      id: t.recipeItems.id,
      recipeId: t.recipeItems.recipeId,
      ingredientId: t.recipeItems.ingredientId,
      amount: t.recipeItems.amount,
      minAmount: t.recipeItems.minAmount,
      maxAmount: t.recipeItems.maxAmount,
      name: t.ingredients.name,
      allergens: t.ingredients.allergens,
      ...per100Cols,
    })
    .from(t.recipeItems)
    .innerJoin(t.ingredients, eq(t.ingredients.id, t.recipeItems.ingredientId))
    .where(inArray(t.recipeItems.recipeId, recipeIds))
    .orderBy(asc(t.recipeItems.recipeId), asc(t.recipeItems.position), asc(t.recipeItems.id));
  const cross = await tx
    .select({ recipeId: t.recipeCrossContact.recipeId, allergen: t.recipeCrossContact.allergen, risk: t.recipeCrossContact.risk })
    .from(t.recipeCrossContact)
    .where(inArray(t.recipeCrossContact.recipeId, recipeIds));
  const severeOk = new Map<number, Allergen[]>();
  for (const rid of recipeIds) {
    const okFor: Allergen[] = [];
    for (const a of severe) {
      const res = await tx.execute(sql`select app_recipe_severe_ok(${rid}, ${a}::allergen) as ok`);
      if ((res.rows[0] as { ok: boolean }).ok) okFor.push(a);
    }
    severeOk.set(rid, okFor);
  }
  return { items, cross, severeOk };
}

const nutritionOf = (parts: { amount: number; kcal: number; protein: number; carbs: number; fat: number }[]): Per100 =>
  parts.reduce((s, p) => addNutrition(s, per100Of(p, p.amount)), ZERO);

/** Everything the editor shows: the diet, the guest's allergies, the meals with their allowed ranges, and what may be added. */
export function getDietEditor(db: Database, user: AuthUser, dietId: number) {
  return trainerRead(db, user, async (tx, trainerId) => {
    const diet = await ownDiet(tx, trainerId, dietId);
    const [full] = await tx.select().from(t.diets).where(eq(t.diets.id, dietId));
    const [guest] = await tx
      .select({ lastName: t.users.lastName, firstName: t.users.firstName })
      .from(t.customers)
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .where(eq(t.customers.id, diet.customerId));
    const facts = await guestFacts(tx, diet.customerId);
    const severe = facts.allergies.filter((a) => a.severity === "sulyos").map((a) => a.allergen);
    const catalogIds = await myCatalogIds(tx, trainerId);

    // What may be added: the approved, active recipes and the standalone components of the trainer's catalogs.
    const recipes = catalogIds.length
      ? await tx
          .selectDistinct({ id: t.recipes.id, name: t.recipes.name, slot: t.recipes.slot })
          .from(t.catalogRecipes)
          .innerJoin(t.recipes, eq(t.recipes.id, t.catalogRecipes.recipeId))
          .where(and(inArray(t.catalogRecipes.catalogId, catalogIds), eq(t.recipes.status, "jovahagyva"), eq(t.recipes.active, true)))
          .orderBy(asc(t.recipes.name))
      : [];
    const components = catalogIds.length
      ? await tx
          .select({
            ingredientId: t.ingredients.id,
            name: t.ingredients.name,
            unit: t.ingredients.unit,
            allergens: t.ingredients.allergens,
            min: sql<number>`min(${t.catalogIngredients.minAmount})::float8`,
            max: sql<number>`max(${t.catalogIngredients.maxAmount})::float8`,
            ...per100Cols,
          })
          .from(t.catalogIngredients)
          .innerJoin(t.ingredients, eq(t.ingredients.id, t.catalogIngredients.ingredientId))
          .where(and(inArray(t.catalogIngredients.catalogId, catalogIds), eq(t.ingredients.standalone, true), eq(t.ingredients.active, true)))
          .groupBy(t.ingredients.id)
          .orderBy(asc(t.ingredients.name))
      : [];

    // The meals already in the diet (their recipes may since have left the catalog: still shown, still checked).
    const meals = await tx.select().from(t.dietMeals).where(eq(t.dietMeals.dietId, dietId)).orderBy(asc(t.dietMeals.id));
    const items = meals.length
      ? await tx
          .select({
            id: t.dietMealItems.id,
            mealId: t.dietMealItems.mealId,
            ingredientId: t.dietMealItems.ingredientId,
            amount: t.dietMealItems.amount,
            recipeItemId: t.dietMealItems.recipeItemId,
            name: t.ingredients.name,
            unit: t.ingredients.unit,
            allergens: t.ingredients.allergens,
            ...per100Cols,
          })
          .from(t.dietMealItems)
          .innerJoin(t.ingredients, eq(t.ingredients.id, t.dietMealItems.ingredientId))
          .where(
            inArray(
              t.dietMealItems.mealId,
              meals.map((m) => m.id),
            ),
          )
          .orderBy(asc(t.dietMealItems.position), asc(t.dietMealItems.id))
      : [];

    const allRecipeIds = [...new Set([...recipes.map((r) => r.id), ...meals.flatMap((m) => (m.recipeId ? [m.recipeId] : []))])];
    const rf = await recipeFacts(tx, allRecipeIds, severe);
    const traces = await ingredientTraces(tx, [...items, ...rf.items, ...components].map((i) => i.ingredientId));
    const recipeVerdict = (rid: number, parts: Part[]) =>
      judge(facts, withTraces(parts, traces), { crossContact: rf.cross.filter((c) => c.recipeId === rid), severeOk: rf.severeOk.get(rid) ?? [] });

    const editorMeals: EditorMeal[] = meals.map((m) => {
      const own = items.filter((i) => i.mealId === m.id);
      return {
        id: m.id,
        day: m.day,
        slot: m.slot,
        name: m.name,
        kind: m.kind,
        recipeId: m.recipeId,
        portionFactor: m.portionFactor,
        verdict: m.recipeId ? recipeVerdict(m.recipeId, own) : judge(facts, withTraces(own, traces), null),
        items: own.map((i) => {
          const ri = rf.items.find((r) => r.id === i.recipeItemId);
          const comp = components.find((c) => c.ingredientId === i.ingredientId);
          const [min, max] = ri
            ? [(ri.minAmount ?? ri.amount) * m.portionFactor, (ri.maxAmount ?? ri.amount) * m.portionFactor]
            : comp
              ? [comp.min, comp.max]
              : [i.amount, i.amount];
          return {
            id: i.id,
            ingredientId: i.ingredientId,
            name: i.name,
            unit: i.unit,
            amount: i.amount,
            min: round2(min),
            max: round2(max),
            per100: { kcal: i.kcal, protein: i.protein, carbs: i.carbs, fat: i.fat },
          };
        }),
      };
    });

    const recipeOptions: RecipeOption[] = recipes.map((r) => {
      const own = rf.items.filter((i) => i.recipeId === r.id);
      return {
        id: r.id,
        name: r.name,
        slot: r.slot,
        base: nutritionOf(own),
        ingredients: own.map((i) => i.name),
        verdict: recipeVerdict(r.id, own),
      };
    });
    const componentOptions: ComponentOption[] = components.map((c) => ({
      ingredientId: c.ingredientId,
      name: c.name,
      unit: c.unit,
      min: c.min,
      max: c.max,
      per100: { kcal: c.kcal, protein: c.protein, carbs: c.carbs, fat: c.fat },
      // A component is a part of a composed meal, not a meal: the meal itself carries the "not assessed" warning.
      verdict: (({ blocked, warnings }) => ({ blocked, warnings: warnings.filter((w) => w !== UNASSESSED_WARNING) }))(
        judge(facts, withTraces([c], traces), null),
      ),
    }));

    return {
      diet: {
        id: full.id,
        customerId: full.customerId,
        title: full.title,
        validFrom: full.validFrom,
        validTo: full.validTo,
        status: String(full.status) as "piszkozat" | "jovahagyva" | "lejart" | "ellenorzes_alatt" | "feldolgozasra_var",
        target: { kcal: full.targetKcal, protein: full.targetProtein, carbs: full.targetCarbs, fat: full.targetFat },
        publishedAt: full.publishedAt,
      },
      guest: { name: guest ? `${guest.lastName} ${guest.firstName}` : "", ...facts },
      hasCatalog: catalogIds.length > 0,
      meals: editorMeals,
      recipes: recipeOptions,
      components: componentOptions,
    };
  });
}

/* ============================================================ meals */

/** A recipe's amount times the portion factor, kept inside the recipe's own range (2 decimals). */
function scaled(ri: { amount: number; minAmount: number | null; maxAmount: number | null }, factor: number) {
  const lo = (ri.minAmount ?? ri.amount) * factor;
  const hi = (ri.maxAmount ?? ri.amount) * factor;
  let v = round2(ri.amount * factor);
  if (v < lo) v = Math.ceil(lo * 100) / 100;
  if (v > hi) v = Math.floor(hi * 100) / 100;
  return v;
}

async function slotTaken(tx: Tx, dietId: number, day: Day, slot: Slot) {
  const [m] = await tx
    .select({ id: t.dietMeals.id })
    .from(t.dietMeals)
    .where(and(eq(t.dietMeals.dietId, dietId), eq(t.dietMeals.day, day), eq(t.dietMeals.slot, slot)));
  return !!m;
}

const takenMessage = (day: Day, slot: Slot) => `${DAY_LABEL[day]} – ${SLOT_LABEL[slot].toLowerCase()}: itt már van étel. Előbb töröld, vagy válassz másik étkezést.`;

/** Puts a catalog recipe into a slot; its ingredients come with the recipe's amounts times the portion factor. */
export function addRecipeMeal(
  db: Database,
  user: AuthUser,
  dietId: number,
  input: { day: string; slot: string; recipeId: number; portionFactor: number },
): Promise<Result<number>> {
  const { day, slot, recipeId, portionFactor } = input;
  if (!isDay(day) || !isSlot(slot)) return Promise.resolve(fail("Válassz napot és étkezést."));
  if (!(PORTION_FACTORS as readonly number[]).includes(portionFactor)) return Promise.resolve(fail("Válassz adagot a listából."));
  return trainerWrite(db, user, async (tx, trainerId) => {
    await ownDiet(tx, trainerId, dietId);
    if (await slotTaken(tx, dietId, day, slot)) return fail(takenMessage(day, slot));
    const catalogIds = await myCatalogIds(tx, trainerId);
    const [recipe] = catalogIds.length
      ? await tx
          .select({ id: t.recipes.id, name: t.recipes.name })
          .from(t.recipes)
          .innerJoin(t.catalogRecipes, eq(t.catalogRecipes.recipeId, t.recipes.id))
          .where(and(eq(t.recipes.id, recipeId), inArray(t.catalogRecipes.catalogId, catalogIds), eq(t.recipes.status, "jovahagyva"), eq(t.recipes.active, true)))
          .limit(1)
      : [];
    if (!recipe) return fail("Ez a recept nincs a kínálatodban.");
    const recipeItems = await tx
      .select({ id: t.recipeItems.id, ingredientId: t.recipeItems.ingredientId, amount: t.recipeItems.amount, minAmount: t.recipeItems.minAmount, maxAmount: t.recipeItems.maxAmount })
      .from(t.recipeItems)
      .where(eq(t.recipeItems.recipeId, recipeId))
      .orderBy(asc(t.recipeItems.position), asc(t.recipeItems.id));
    const mealId = await insertMeal(tx, { dietId, day, slot, name: recipe.name, recipeId, kind: "recept", portionFactor });
    await insertItems(
      tx,
      mealId,
      recipeItems.map((ri, position) => ({ ingredientId: ri.ingredientId, amount: scaled(ri, portionFactor), position, recipeItemId: ri.id })),
    );
    return ok(mealId);
  });
}

const validAmount = (v: number) => Number.isFinite(v) && v > 0 && v <= 3000;

/** A meal composed of standalone components; it starts with its first component. */
export function addComposedMeal(
  db: Database,
  user: AuthUser,
  dietId: number,
  input: { day: string; slot: string; name: string; ingredientId: number; amount: number },
): Promise<Result<number>> {
  const { day, slot } = input;
  const name = input.name.trim();
  if (!isDay(day) || !isSlot(slot)) return Promise.resolve(fail("Válassz napot és étkezést."));
  if (name.length < 2 || name.length > 80) return Promise.resolve(fail("Az étel neve 2–80 karakter legyen."));
  if (!validAmount(input.amount)) return Promise.resolve(fail("A mennyiség 0 és 3000 közötti szám legyen."));
  return trainerWrite(db, user, async (tx, trainerId) => {
    await ownDiet(tx, trainerId, dietId);
    if (await slotTaken(tx, dietId, day, slot)) return fail(takenMessage(day, slot));
    const mealId = await insertMeal(tx, { dietId, day, slot, name, recipeId: null, kind: "osszeallitott", portionFactor: 1 });
    await insertItems(tx, mealId, [{ ingredientId: input.ingredientId, amount: round2(input.amount), position: 0 }]);
    return ok(mealId);
  });
}

/** One more component in a composed meal. */
export function addComponent(db: Database, user: AuthUser, mealId: number, input: { ingredientId: number; amount: number }): Promise<Result<number>> {
  if (!validAmount(input.amount)) return Promise.resolve(fail("A mennyiség 0 és 3000 közötti szám legyen."));
  return trainerWrite(db, user, async (tx, trainerId) => {
    const m = await ownMeal(tx, trainerId, mealId);
    if (m.kind !== "osszeallitott") return fail("Receptes ételhez nem adható összetevő; a mennyiségeket a tartományon belül módosíthatod.");
    const existing = await tx.select({ ingredientId: t.dietMealItems.ingredientId, position: t.dietMealItems.position }).from(t.dietMealItems).where(eq(t.dietMealItems.mealId, mealId));
    if (existing.some((e) => e.ingredientId === input.ingredientId)) return fail("Ez az összetevő már szerepel az ételben.");
    const position = existing.reduce((p, e) => Math.max(p, e.position + 1), 0);
    const [itemId] = await insertItems(tx, mealId, [{ ingredientId: input.ingredientId, amount: round2(input.amount), position }]);
    return ok(itemId);
  });
}

/** New amounts for items of one meal in a single statement (one round trip, however many items). */
async function setItemAmounts(tx: Tx, mealId: number, amounts: (readonly [number, number])[]) {
  if (amounts.length === 0) return;
  const values = sql.join(
    amounts.map(([id, amount]) => sql`(${id}::int, ${amount}::numeric)`),
    sql`, `,
  );
  await tx.execute(sql`update diet_meal_items d set amount = v.amount
    from (values ${values}) as v(id, amount)
    where d.id = v.id and d.meal_id = ${mealId}`);
}

/** Saves a meal's amounts (and a composed meal's name). The database checks every range at the end. */
export function updateMeal(db: Database, user: AuthUser, mealId: number, input: { name?: string; amounts: Record<number, number> }): Promise<Result<number>> {
  const entries = Object.entries(input.amounts).map(([id, v]) => [Number(id), v] as const);
  if (entries.length === 0 && input.name === undefined) return Promise.resolve(fail("Nincs mit menteni."));
  if (!entries.every(([, v]) => validAmount(v))) return Promise.resolve(fail("A mennyiség 0 és 3000 közötti szám legyen."));
  return trainerWrite(db, user, async (tx, trainerId) => {
    const m = await ownMeal(tx, trainerId, mealId);
    const own = await tx.select({ id: t.dietMealItems.id }).from(t.dietMealItems).where(eq(t.dietMealItems.mealId, mealId));
    if (!entries.every(([id]) => own.some((o) => o.id === id))) return fail("Ismeretlen összetevő.");
    if (input.name !== undefined && m.kind === "osszeallitott") {
      const name = input.name.trim();
      if (name.length < 2 || name.length > 80) return fail("Az étel neve 2–80 karakter legyen.");
      await tx.update(t.dietMeals).set({ name }).where(eq(t.dietMeals.id, mealId));
    }
    await setItemAmounts(tx, mealId, entries.map(([id, amount]) => [id, round2(amount)]));
    return ok(mealId);
  });
}

/** A recipe meal's portion factor; every amount goes back to the recipe's amount times the new factor. */
export function setPortion(db: Database, user: AuthUser, mealId: number, portionFactor: number): Promise<Result<number>> {
  if (!(PORTION_FACTORS as readonly number[]).includes(portionFactor)) return Promise.resolve(fail("Válassz adagot a listából."));
  return trainerWrite(db, user, async (tx, trainerId) => {
    const m = await ownMeal(tx, trainerId, mealId);
    if (m.kind !== "recept" || !m.recipeId) return fail("Adagszorzó csak receptes ételnél van.");
    const rows = await tx
      .select({ id: t.dietMealItems.id, amount: t.recipeItems.amount, minAmount: t.recipeItems.minAmount, maxAmount: t.recipeItems.maxAmount })
      .from(t.dietMealItems)
      .innerJoin(t.recipeItems, eq(t.recipeItems.id, t.dietMealItems.recipeItemId))
      .where(eq(t.dietMealItems.mealId, mealId));
    await tx.update(t.dietMeals).set({ portionFactor }).where(eq(t.dietMeals.id, mealId));
    await setItemAmounts(tx, mealId, rows.map((r) => [r.id, scaled(r, portionFactor)]));
    return ok(mealId);
  });
}

export function removeComponent(db: Database, user: AuthUser, itemId: number): Promise<Result<number>> {
  return trainerWrite(db, user, async (tx, trainerId) => {
    const [item] = await tx.select({ mealId: t.dietMealItems.mealId }).from(t.dietMealItems).where(eq(t.dietMealItems.id, itemId));
    if (!item) return fail("Nincs ilyen összetevő.");
    const m = await ownMeal(tx, trainerId, item.mealId);
    if (m.kind !== "osszeallitott") return fail("Receptes étel összetevője nem törölhető.");
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.dietMealItems).where(eq(t.dietMealItems.mealId, item.mealId));
    if (n <= 1) return fail("Az utolsó összetevő nem törölhető; ha nem kell, töröld az egész ételt.");
    await tx.delete(t.dietMealItems).where(eq(t.dietMealItems.id, itemId));
    return ok(item.mealId);
  });
}

export function removeMeal(db: Database, user: AuthUser, mealId: number): Promise<Result<number>> {
  return trainerWrite(db, user, async (tx, trainerId) => {
    const m = await ownMeal(tx, trainerId, mealId);
    await tx.delete(t.dietMeals).where(eq(t.dietMeals.id, mealId));
    return ok(m.dietId);
  });
}
