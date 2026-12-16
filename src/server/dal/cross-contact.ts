import { and, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import { ALLERGENS, type Allergen } from "@/server/db/schema";

/*
 * Cross-contact ("nyomokban tartalmazhat") comes from two recorded sources:
 *  - the recipe's own entries (recipe_cross_contact): the kitchen process of that dish;
 *  - the ingredient's own entries (ingredient_cross_contact, drizzle/0014): its documentation, inherited by
 *    every meal that uses the ingredient – with a recipe or without one (an uploaded or composed diet meal).
 * No entry means nothing was recorded, never "free from". The guest's view, the trainer's editor, the AI
 * planner, the admin's order view and the kitchen all read the same two sources.
 */

/** The ingredients' recorded „nyomokban” risks, by ingredient id. Readable by every app role (0014). */
export async function ingredientTraces(tx: Tx, ingredientIds: Iterable<number>): Promise<Map<number, Allergen[]>> {
  const ids = [...new Set(ingredientIds)].filter((x) => Number.isSafeInteger(x));
  const out = new Map<number, Allergen[]>();
  if (ids.length === 0) return out;
  const rows = await tx
    .select({ ingredientId: t.ingredientCrossContact.ingredientId, allergen: t.ingredientCrossContact.allergen })
    .from(t.ingredientCrossContact)
    .where(and(inArray(t.ingredientCrossContact.ingredientId, ids), eq(t.ingredientCrossContact.risk, "nyomokban")));
  for (const r of rows) out.set(r.ingredientId, [...(out.get(r.ingredientId) ?? []), r.allergen]);
  return out;
}

/** Each part with its ingredient's recorded traces attached (for judge and mealTraces). */
export function withTraces<P extends { ingredientId: number }>(parts: P[], traces: Map<number, Allergen[]>): (P & { traces: Allergen[] })[] {
  return parts.map((p) => ({ ...p, traces: traces.get(p.ingredientId) ?? [] }));
}

/** A meal's „nyomokban” risks: the recipe's and every ingredient's, minus what it contains as an ingredient. */
export function mealTraces(parts: { allergens: readonly Allergen[] | null; traces?: readonly Allergen[] }[], recipeTraces: readonly Allergen[] = []): Allergen[] {
  const contained = new Set(parts.flatMap((p) => p.allergens ?? []));
  const may = new Set<Allergen>([...recipeTraces, ...parts.flatMap((p) => p.traces ?? [])]);
  return ALLERGENS.filter((a) => may.has(a) && !contained.has(a));
}

/**
 * The recipes' own cross-contact entries, and for each recipe the guest's severe allergens it has a valid,
 * approved assessment for (app_recipe_severe_ok, the database's own rule) – two queries for any number.
 */
export async function recipeRisks(tx: Tx, recipeIds: Iterable<number>, severe: readonly Allergen[]) {
  const ids = [...new Set(recipeIds)].filter((x) => Number.isSafeInteger(x));
  const severeOk = new Map<number, Allergen[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return { cross: [] as { recipeId: number; allergen: Allergen; risk: "nyomokban" | "nem_azonositott" }[], severeOk };
  const cross = await tx
    .select({ recipeId: t.recipeCrossContact.recipeId, allergen: t.recipeCrossContact.allergen, risk: t.recipeCrossContact.risk })
    .from(t.recipeCrossContact)
    .where(inArray(t.recipeCrossContact.recipeId, ids));
  const wanted = ALLERGENS.filter((a) => severe.includes(a));
  if (wanted.length > 0) {
    const res = await tx.execute(
      sql`select rid, a::text as a from unnest(${`{${ids.join(",")}}`}::int[]) rid, unnest(${`{${wanted.join(",")}}`}::allergen[]) a
          where app_recipe_severe_ok(rid, a)`,
    );
    for (const r of res.rows as { rid: number; a: Allergen }[]) severeOk.get(Number(r.rid))?.push(r.a);
  }
  return { cross, severeOk };
}
