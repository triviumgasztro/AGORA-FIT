import { sql } from "drizzle-orm";
import type { Tx } from "@/server/db/context";
import type { Allergen } from "@/server/db/schema";
import { ALLERGEN_LABEL } from "@/lib/admin-labels";
import { UNASSESSED_WARNING } from "@/lib/allergen-warnings";
import { ingredientTraces, mealTraces, recipeRisks, withTraces } from "./cross-contact";

/*
 * One rule, one implementation: may this guest have this meal, and what must they be told about it.
 * judge() is the TypeScript mirror of the database's app_meal_conflict (drizzle/0003, 0005); the
 * database has the last word everywhere (diet meal trigger, order item trigger). Every surface that
 * shows or offers a meal – the guest's diet views and order flow, the trainer's editor, the AI planner,
 * the admin – reads its verdict from here, so a warning cannot be shown on one path and lost on another.
 */

export interface GuestAllergy {
  allergen: Allergen;
  severity: "intolerancia" | "allergia" | "sulyos";
}

/** Allergies and avoided ingredients of one guest (the trainer may read them; never body data). */
export async function guestFacts(tx: Tx, customerId: number) {
  // One round trip for both lists (performance, 2026-12-22); the same rows and the same order as two selects.
  // Never cached: read fresh in the caller's transaction every time.
  const r = await tx.execute(sql`
    select
      coalesce((select json_agg(json_build_object('allergen', a.allergen, 'severity', a.severity) order by a.allergen)
                from customer_allergies a where a.customer_id = ${customerId}), '[]'::json) as allergies,
      coalesce((select json_agg(json_build_object('id', i.id, 'name', i.name) order by i.name)
                from customer_dislikes d join ingredients i on i.id = d.ingredient_id where d.customer_id = ${customerId}), '[]'::json) as dislikes`);
  const row = r.rows[0] as { allergies: unknown; dislikes: unknown } | undefined;
  const parse = <T,>(v: unknown): T[] => (typeof v === "string" ? (JSON.parse(v) as T[]) : ((v ?? []) as T[]));
  const allergies = parse<GuestAllergy>(row?.allergies);
  const dislikes = parse<{ id: number; name: string }>(row?.dislikes).map((d) => ({ id: Number(d.id), name: d.name }));
  return { allergies, dislikes };
}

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

/** What every surface shows about a meal's allergens, and the guest's verdict on it. */
export interface MealSafety {
  /** Contained as an ingredient (the union of the ingredients' recorded allergens). */
  allergens: Allergen[];
  /** An ingredient's allergen data is missing: then "contains" is not the full list. */
  allergenDataMissing: boolean;
  /** Recorded „nyomokban” risks (recipe's and ingredients' own), minus what it contains. */
  mayContain: Allergen[];
  /** No recipe: the kitchen's cross-contact risk of this meal was never assessed. */
  crossContactUnassessed: boolean;
  blocked: string | null;
  warnings: string[];
  /**
   * A diet meal whose recipe was withdrawn or changed since the meal was composed (0018): it cannot be ordered
   * until the diet is updated, whoever the guest is. The short reason; null = fine (and always for menu dishes).
   */
  unavailable: string | null;
}

/** Diet meals whose recipe was withdrawn or changed since (the database's app_diet_meal_problem): meal id → reason. */
export async function mealProblems(tx: Tx, mealIds: Iterable<number>): Promise<Map<number, string>> {
  const ids = [...new Set(mealIds)].filter((x) => Number.isSafeInteger(x));
  if (ids.length === 0) return new Map();
  const r = await tx.execute(sql`select id, app_diet_meal_problem(id) as problem from unnest(${`{${ids.join(",")}}`}::int[]) id`);
  return new Map(
    (r.rows as { id: number; problem: string | null }[]).filter((x) => x.problem !== null).map((x) => [Number(x.id), x.problem as string]),
  );
}

/**
 * Loads once what judging a set of meals needs – the recipes' cross-contact entries and severe-allergy
 * assessments, the ingredients' own traces – and returns the judge for one meal.
 */
export async function mealSafety(tx: Tx, facts: Facts, recipeIds: Iterable<number>, ingredientIds: Iterable<number>, mealIds: Iterable<number> = []) {
  const severe = facts.allergies.filter((a) => a.severity === "sulyos").map((a) => a.allergen);
  const { cross, severeOk } = await recipeRisks(tx, recipeIds, severe);
  const traces = await ingredientTraces(tx, ingredientIds);
  const problems = await mealProblems(tx, mealIds);
  return (recipeId: number | null, items: { ingredientId: number; allergens: Allergen[] | null }[], mealId: number | null = null): MealSafety => {
    const parts = withTraces(
      items.map((i) => ({ ingredientId: i.ingredientId, allergens: i.allergens })),
      traces,
    );
    const own = recipeId === null ? [] : cross.filter((c) => c.recipeId === recipeId);
    const verdict = judge(facts, parts, recipeId === null ? null : { crossContact: own, severeOk: severeOk.get(recipeId) ?? [] });
    return {
      allergens: [...new Set(items.flatMap((i) => i.allergens ?? []))],
      allergenDataMissing: items.some((i) => i.allergens === null),
      mayContain: mealTraces(
        parts,
        own.filter((c) => c.risk === "nyomokban").map((c) => c.allergen),
      ),
      crossContactUnassessed: recipeId === null,
      blocked: verdict.blocked,
      warnings: verdict.warnings,
      unavailable: mealId === null ? null : (problems.get(mealId) ?? null),
    };
  };
}
