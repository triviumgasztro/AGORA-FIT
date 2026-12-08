import type { Database } from "@/server/db/connect";
import { withContext, type Tx } from "@/server/db/context";
import { contextOf, type AuthUser } from "@/server/auth/core";
import { assertRole } from "./access";

/*
 * Shared by the admin data functions (stage 4b). Every function checks the admin role
 * itself (not only the page), runs in the admin database context, and returns the
 * database's own refusal – the stage 4a triggers – as a readable message instead of
 * throwing it, so the screens can show why something was not saved.
 */

export type Result<T = undefined> = { ok: true; value: T } | { ok: false; error: string };
export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = (error: string): Result<never> => ({ ok: false, error });

/** Reads in the admin context. Throws ForbiddenError for anyone else. */
export async function adminRead<T>(db: Database, user: AuthUser, fn: (tx: Tx) => Promise<T>): Promise<T> {
  assertRole(user, "admin");
  return withContext(db, contextOf(user), fn);
}

/** A change in the admin context; a refusal by the database comes back as { ok: false }. */
export async function adminWrite<T>(db: Database, user: AuthUser, fn: (tx: Tx) => Promise<Result<T>>): Promise<Result<T>> {
  assertRole(user, "admin");
  try {
    return await withContext(db, contextOf(user), fn);
  } catch (e) {
    const message = dbMessage(e);
    if (message) return fail(message);
    throw e;
  }
}

/** Named CHECK constraints, in words. */
const CHECKS: Record<string, string> = {
  ingredients_yield_pos: "A kihozatal legyen nagyobb nullánál.",
  ingredients_price_nonneg: "A beszerzési ár nem lehet negatív.",
  recipe_items_amount_pos: "A mennyiség legyen nagyobb nullánál.",
  recipe_items_range: "A tartomány hibás: a minimum legfeljebb az alapmennyiség, a maximum legalább az alapmennyiség legyen.",
  catalog_ingredients_range: "A tartomány hibás: 0 < minimum ≤ maximum.",
  saa_four_eyes: "A kockázatértékelést nem hagyhatja jóvá az, aki készítette (négy szem elve).",
  saa_approval_complete: "A jóváhagyáshoz a felülvizsgálati határidő is kell.",
  saa_orderable_needs_approval: "Rendelhetővé csak jóváhagyott értékelés tehet.",
  discount_rules_value_pos: "A kedvezmény mértéke legyen nagyobb nullánál.",
  discount_rules_pct_max: "A százalékos kedvezmény legfeljebb 100% lehet.",
  pricing_settings_vat_range: "Az ÁFA-kulcs 0 és 100% közé essen.",
  pricing_settings_profit_nonneg: "A haszon nem lehet negatív.",
  pricing_settings_margin_lt1: "Az árrés 100% alatt legyen.",
  trainer_codes_upper: "Az ajánlói kód csak nagybetűs lehet.",
};

const UNIQUES: Record<string, string> = {
  ingredients_slug_uq: "Ilyen azonosítójú alapanyag már van.",
  users_email_uq: "Ezzel az e-mail-címmel már van fiók.",
  trainer_codes_code_uq: "Ez az ajánlói kód már foglalt.",
  discount_rules_code_uq: "Ez a kuponkód már foglalt.",
  discount_rules_key_uq: "Ez a kuponkód már foglalt.",
  catalog_recipes_uq: "Ez a recept már szerepel a kínálatban.",
  catalog_ingredients_uq: "Ez az alapanyag már szerepel a kínálatban.",
  trainer_catalogs_uq: "Ez a kínálat már ki van osztva az edzőnek.",
  recipe_cross_contact_uq: "Erre az allergénre már van bejegyzés.",
  catalogs_special_uq: "Ebből a kínálattípusból csak egy lehet aktív.",
  risk_notices_version_uq: "Ilyen verziójú tájékoztató már van.",
  diet_meals_day_slot_uq: "Erre a napra és étkezésre már van étel; előbb töröld."
};

/** The database's refusal in words, or null if the error is not a refusal (then it is a real fault). */
export function dbMessage(e: unknown): string | null {
  let err: unknown = e;
  while (err instanceof Error && !("code" in err) && err.cause) err = err.cause;
  const code = (err as { code?: unknown })?.code;
  const message = err instanceof Error ? err.message : String(err);
  const constraint = (err as { constraint?: string }).constraint ?? /constraint "([^"]+)"/.exec(message)?.[1];
  if (code === "23514") return (constraint && CHECKS[constraint]) ?? (constraint ? "A megadott értékek nem felelnek meg a szabályoknak." : message);
  if (code === "23505") return (constraint && UNIQUES[constraint]) ?? "Ez az érték már foglalt.";
  if (code === "23503") return "Használatban van (étrend, rendelés vagy recept hivatkozik rá), ezért így nem módosítható vagy törölhető.";
  if (code === "P0001") return message;
  return null;
}
