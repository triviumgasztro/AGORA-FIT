import { asc, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Database } from "@/server/db/connect";
import * as t from "@/server/db/schema";
import type { RecipeSnapshot } from "@/server/db/schema";
import type { AuthUser } from "@/server/auth/core";
import { priceMeal, type MealPriceBreakdown, type PricingParameters } from "@/lib/ordering/ingredient-pricing";
import { adminRead } from "./admin-common";

/*
 * Admin (H3–H4, 2026-12-26): what one portion of a recipe costs and weighs, and the recipe's versions.
 * Read only: nothing here changes a price or a recipe. The calculation uses the pricing version in force and the
 * ingredients' recorded purchase prices – no value is assumed: a missing price or VAT rate is named, not filled in.
 */

export interface CalcLine {
  ingredientId: number;
  name: string;
  unit: "g" | "ml";
  /** In the recipe, per portion, in the ingredient's own basis (cooked or raw weight). */
  amount: number;
  basis: "kesz" | "nyers";
  /** Net HUF per kg (or litre); null = not priced yet. */
  pricePerKg: number | null;
  yieldFactor: number;
  /** What has to be bought for this line: amount ÷ yield. */
  purchased: number;
  /** HUF per gram (or ml) as it goes into the portion: price ÷ 1000 ÷ yield. */
  effectivePerUnit: number | null;
  cost: number | null;
}

export interface RecipeCalculation {
  pricing: { id: number; mode: "mintaar" | "alapanyag"; vatRate: number | null } | null;
  lines: CalcLine[];
  /** Grams and millilitres of one portion (as served: each line in its own basis). */
  portion: { g: number; ml: number };
  /** Sum of the priced lines; null while any line has no price. */
  ingredientCost: number | null;
  missingPrices: string[];
  /** The ingredient-based breakdown (labour, overhead, profit, VAT, rounding, minimum); null with the reason. */
  breakdown: MealPriceBreakdown | null;
  breakdownIssue: string | null;
  /** What the guest pays now for this meal type under the version in force, before any catalogue's own price. */
  listPrice: number | null;
  listPriceSource: "fix_ar" | "alapanyag" | null;
  /** Catalogues with their own price for this recipe. */
  catalogPrices: { catalog: string; price: number | null }[];
  /** Ingredient cost as a share of the gross price paid (no VAT assumed). */
  ingredientShareOfGross: number | null;
}

const params = (v: typeof t.pricingSettings.$inferSelect): PricingParameters => ({
  labourPerSlot: v.labourPerSlot,
  minPricePerSlot: v.minPricePerSlot,
  overheadPerPortion: v.overheadPerPortion,
  overheadRate: v.overheadRate,
  profitMode: v.profitMode,
  profitRate: v.profitRate,
  vatRate: v.vatRate,
  roundTo: v.roundTo,
});

export function recipeCalculation(db: Database, user: AuthUser, recipeId: number): Promise<RecipeCalculation | null> {
  return adminRead(db, user, async (tx) => {
    const [recipe] = await tx.select({ id: t.recipes.id, slot: t.recipes.slot }).from(t.recipes).where(eq(t.recipes.id, recipeId));
    if (!recipe) return null;
    const [version] = await tx.select().from(t.pricingSettings).where(eq(t.pricingSettings.active, true)).limit(1);
    const rows = await tx
      .select({
        ingredientId: t.ingredients.id,
        slug: t.ingredients.slug,
        name: t.ingredients.name,
        unit: t.ingredients.unit,
        amount: t.recipeItems.amount,
        basis: t.ingredients.amountBasis,
        pricePerKg: t.ingredients.purchasePricePerKg,
        yieldFactor: t.ingredients.yieldFactor,
      })
      .from(t.recipeItems)
      .innerJoin(t.ingredients, eq(t.ingredients.id, t.recipeItems.ingredientId))
      .where(eq(t.recipeItems.recipeId, recipeId))
      .orderBy(asc(t.recipeItems.position), asc(t.recipeItems.id));
    const catalogs = await tx
      .select({ catalog: t.catalogs.name, price: t.catalogRecipes.price })
      .from(t.catalogRecipes)
      .innerJoin(t.catalogs, eq(t.catalogs.id, t.catalogRecipes.catalogId))
      .where(eq(t.catalogRecipes.recipeId, recipeId));

    const lines: CalcLine[] = rows.map((r) => {
      const purchased = r.amount / r.yieldFactor;
      return {
        ingredientId: r.ingredientId,
        name: r.name,
        unit: r.unit,
        amount: r.amount,
        basis: r.basis,
        pricePerKg: r.pricePerKg,
        yieldFactor: r.yieldFactor,
        purchased,
        effectivePerUnit: r.pricePerKg === null ? null : r.pricePerKg / 1000 / r.yieldFactor,
        cost: r.pricePerKg === null ? null : (purchased / 1000) * r.pricePerKg,
      };
    });
    const missingPrices = [...new Set(lines.filter((l) => l.pricePerKg === null).map((l) => l.name))];
    const ingredientCost = missingPrices.length || !lines.length ? null : lines.reduce((s, l) => s + (l.cost ?? 0), 0);
    const portion = {
      g: lines.filter((l) => l.unit === "g").reduce((s, l) => s + l.amount, 0),
      ml: lines.filter((l) => l.unit === "ml").reduce((s, l) => s + l.amount, 0),
    };

    let breakdown: MealPriceBreakdown | null = null;
    let breakdownIssue: string | null = null;
    if (!version) breakdownIssue = "Nincs érvényes árazási verzió.";
    else if (!lines.length) breakdownIssue = "A receptnek még nincs összetevője.";
    else {
      const r = priceMeal(
        recipe.slot,
        rows.map((x) => ({ ingredient: { slug: x.slug, name: x.name, purchasePricePerKg: x.pricePerKg, yieldFactor: x.yieldFactor }, amount: x.amount })),
        params(version),
      );
      if (r.ok) breakdown = r.price;
      else
        breakdownIssue =
          r.reason === "nincs_afa"
            ? "Az ÁFA-kulcs nincs beállítva (a könyvelővel egyeztetendő), ezért a teljes alapanyag-alapú ár nem számolható. Az alapanyagköltség ettől függetlenül látszik."
            : r.reason === "arazatlan_alapanyag"
              ? `Ár nélküli alapanyag: ${r.missing.join(", ")}.`
              : r.message;
    }

    const listPrice = !version ? null : version.mode === "mintaar" ? version.samplePrices[recipe.slot] : (breakdown?.gross ?? null);
    return {
      pricing: version ? { id: version.id, mode: version.mode, vatRate: version.vatRate } : null,
      lines,
      portion,
      ingredientCost,
      missingPrices,
      breakdown,
      breakdownIssue,
      listPrice,
      listPriceSource: !version ? null : version.mode === "mintaar" ? "fix_ar" : breakdown ? "alapanyag" : null,
      catalogPrices: catalogs.filter((c) => c.price !== null),
      ingredientShareOfGross: ingredientCost !== null && listPrice ? ingredientCost / listPrice : null,
    };
  });
}

/* ------------------------------------------------------------------------------------------- versions (0032) */

export interface RecipeVersionRow {
  version: number;
  reason: string;
  createdAt: Date;
  by: string | null;
  byRole: string;
  snapshot: RecipeSnapshot;
  /** What differs from the version before, in words (empty for the first). */
  changes: string[];
}

const fmt = (n: number | null) => (n === null ? "–" : String(Number(n)).replace(".", ","));
const range = (min: number | null, max: number | null) => (min === null && max === null ? "nincs tartomány" : `${fmt(min)}–${fmt(max)}`);

/** The differences between two snapshots, for the admin: ingredients, amounts, ranges, texts, cross-contact. */
export function snapshotChanges(prev: RecipeSnapshot, next: RecipeSnapshot): string[] {
  const out: string[] = [];
  for (const [key, label] of [
    ["name", "név"],
    ["slot", "étkezés"],
    ["description", "leírás"],
    ["preparation", "elkészítés"],
    ["storageNote", "tárolás"],
  ] as const) {
    if (prev[key] !== next[key]) out.push(`Módosult: ${label}`);
  }
  if (prev.shelfLifeDays !== next.shelfLifeDays) out.push(`Eltarthatóság: ${fmt(prev.shelfLifeDays)} → ${fmt(next.shelfLifeDays)} nap`);
  const before = new Map(prev.items.map((i) => [i.ingredientId, i]));
  const after = new Map(next.items.map((i) => [i.ingredientId, i]));
  for (const [id, i] of after) {
    const o = before.get(id);
    if (!o) out.push(`Új összetevő: ${i.ingredient} ${fmt(i.amount)} ${i.unit}`);
    else {
      if (Number(o.amount) !== Number(i.amount)) out.push(`${i.ingredient}: ${fmt(o.amount)} → ${fmt(i.amount)} ${i.unit}`);
      if (Number(o.min) !== Number(i.min) || Number(o.max) !== Number(i.max))
        out.push(`${i.ingredient} tartománya: ${range(o.min, o.max)} → ${range(i.min, i.max)} ${i.unit}`);
    }
  }
  for (const [id, o] of before) if (!after.has(id)) out.push(`Törölt összetevő: ${o.ingredient}`);
  const cc = (s: RecipeSnapshot) => new Map(s.crossContact.map((c) => [c.allergen, c.risk]));
  const ccBefore = cc(prev);
  const ccAfter = cc(next);
  for (const [a, r] of ccAfter) if (ccBefore.get(a) !== r) out.push(`Keresztszennyeződés: ${a} – ${r}`);
  for (const a of ccBefore.keys()) if (!ccAfter.has(a)) out.push(`Keresztszennyeződés törölve: ${a}`);
  return out;
}

export function listRecipeVersions(db: Database, user: AuthUser, recipeId: number): Promise<RecipeVersionRow[]> {
  return adminRead(db, user, async (tx) => {
    const who = alias(t.users, "who");
    const rows = await tx
      .select({
        version: t.recipeVersions.version,
        reason: t.recipeVersions.reason,
        createdAt: t.recipeVersions.createdAt,
        by: who.lastName,
        byFirst: who.firstName,
        byRole: t.recipeVersions.byRole,
        snapshot: t.recipeVersions.snapshot,
      })
      .from(t.recipeVersions)
      .leftJoin(who, eq(who.id, t.recipeVersions.byUser))
      .where(eq(t.recipeVersions.recipeId, recipeId))
      .orderBy(desc(t.recipeVersions.version));
    return rows.map((r, i) => {
      const older = rows[i + 1];
      return {
        version: r.version,
        reason: r.reason,
        createdAt: r.createdAt,
        by: r.by === null ? null : `${r.by} ${r.byFirst ?? ""}`.trim(),
        byRole: r.byRole,
        snapshot: r.snapshot,
        changes: older ? snapshotChanges(older.snapshot, r.snapshot) : [],
      };
    });
  });
}
