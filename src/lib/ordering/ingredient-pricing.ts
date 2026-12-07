import type { MealSlot } from "@/lib/types";

/*
 * Ingredient-based meal pricing (docs/adatbazis-admin-terv.md, "Árazás").
 * Pure calculation – the server runs it with the active pricing version and
 * the ingredients' purchase prices; nothing here reads a database.
 *
 *   ingredient cost = Σ (prescribed amount ÷ yield) × net purchase price
 *   cost            = ingredient cost + labour(meal type) + overhead
 *   net price       = cost × (1 + markup rate)      profit mode "haszonkulcs" (markup on cost)
 *                   = cost ÷ (1 − margin rate)      profit mode "arres" (margin on the net selling price)
 *   gross price     = round up to `roundTo` (net × (1 + VAT)), at least the meal type's minimum
 */

export type SlotMoney = Record<MealSlot, number>;
export type ProfitMode = "haszonkulcs" | "arres";

export interface PricingParameters {
  /** Labour per portion, net HUF, per meal type. */
  labourPerSlot: SlotMoney;
  /** Lowest gross selling price per meal type. */
  minPricePerSlot: SlotMoney;
  /** Fixed overhead per portion, net HUF. */
  overheadPerPortion: number;
  /** Overhead as a share of the ingredient cost (0.1 = 10%). */
  overheadRate: number;
  /**
   * "haszonkulcs" – markup: profit as a share of the cost.     0.5 → net = cost × 1.5
   * "arres"       – margin: profit as a share of the net price. 0.4 → net = cost ÷ 0.6
   * Both give the same price when margin = markup ÷ (1 + markup); see profitRates().
   */
  profitMode: ProfitMode;
  /** 0.5 = 50%. With "arres" it must stay below 1. */
  profitRate: number;
  /** VAT rate (0.27 = 27%). Null until it is set with the accountant (decision D3). */
  vatRate: number | null;
  /** Round the gross price up to this many forints (10 → 2 341 becomes 2 350). */
  roundTo: number;
}

export interface PricedIngredient {
  /** Stable key, e.g. "csirkemell". */
  slug: string;
  name: string;
  /** Net purchase price, HUF per kg (or litre). Null = not priced yet. */
  purchasePricePerKg: number | null;
  /** Usable share after cleaning / cooking; 0.8 means 1 000 g bought gives 800 g. */
  yieldFactor: number;
}

export interface MealLine {
  ingredient: PricedIngredient;
  /** The prescribed quantity in grams / millilitres. */
  amount: number;
}

export interface MealPriceBreakdown {
  /** Per ingredient line, HUF (unrounded). */
  lines: { slug: string; name: string; amount: number; cost: number }[];
  ingredientCost: number;
  labour: number;
  overhead: number;
  cost: number;
  /** Profit = net − cost. */
  profit: number;
  net: number;
  vat: number;
  /** Gross before the minimum price was applied. */
  calculatedGross: number;
  /** The selling price: whole forints, rounded up, never below the minimum. */
  gross: number;
  minimumApplied: boolean;
}

export type MealPriceResult =
  | { ok: true; price: MealPriceBreakdown }
  | { ok: false; reason: "nincs_afa" }
  | { ok: false; reason: "arazatlan_alapanyag"; missing: string[] }
  | { ok: false; reason: "ervenytelen"; message: string };

const roundUp = (value: number, step: number) => {
  // Guard against float noise: 2 340.0000000003 must stay 2 340.
  const units = Math.ceil(Math.round((value / step) * 1e6) / 1e6);
  return units * step;
};

/** Net selling price from the cost, by markup ("haszonkulcs") or by margin ("arres"). */
export function netFromCost(cost: number, mode: ProfitMode, rate: number): number {
  return mode === "arres" ? cost / (1 - rate) : cost * (1 + rate);
}

/**
 * Both readings of one price, for the admin screen: whichever is set, the other is shown too.
 *   margin = markup ÷ (1 + markup)      markup = margin ÷ (1 − margin)
 */
export function profitRates(mode: ProfitMode, rate: number): { haszonkulcs: number; arres: number } {
  return mode === "arres"
    ? { arres: rate, haszonkulcs: rate / (1 - rate) }
    : { haszonkulcs: rate, arres: rate / (1 + rate) };
}

/** Validates the parameters an admin can edit. Returns Hungarian messages, empty when fine. */
export function validatePricingParameters(p: PricingParameters): string[] {
  const errors: string[] = [];
  if (p.profitMode !== "haszonkulcs" && p.profitMode !== "arres") errors.push("Ismeretlen haszonszámítási mód.");
  if (!(p.profitRate >= 0)) errors.push("A haszonkulcs / árrés nem lehet negatív.");
  if (p.profitMode === "arres" && !(p.profitRate < 1)) errors.push("Az árrés 100% alatt legyen.");
  if (p.vatRate !== null && !(p.vatRate >= 0 && p.vatRate < 1)) errors.push("Az ÁFA-kulcs 0 és 100% között legyen.");
  if (!(p.overheadRate >= 0)) errors.push("A rezsi aránya nem lehet negatív.");
  if (!(p.overheadPerPortion >= 0)) errors.push("Az adagonkénti rezsi nem lehet negatív.");
  if (!(Number.isInteger(p.roundTo) && p.roundTo >= 1)) errors.push("A kerekítés legalább 1 Ft legyen, egész számban.");
  for (const [slot, value] of Object.entries(p.labourPerSlot)) {
    if (!(value >= 0)) errors.push(`A munkadíj nem lehet negatív (${slot}).`);
  }
  for (const [slot, value] of Object.entries(p.minPricePerSlot)) {
    if (!(value >= 0)) errors.push(`A minimális ár nem lehet negatív (${slot}).`);
  }
  return errors;
}

/** Prices one meal from its prescribed ingredients. */
export function priceMeal(slot: MealSlot, lines: MealLine[], p: PricingParameters): MealPriceResult {
  const invalid = validatePricingParameters(p);
  if (invalid.length > 0) return { ok: false, reason: "ervenytelen", message: invalid.join(" ") };
  if (p.vatRate === null) return { ok: false, reason: "nincs_afa" };

  const missing = [...new Set(lines.filter((l) => l.ingredient.purchasePricePerKg === null).map((l) => l.ingredient.name))];
  if (missing.length > 0) return { ok: false, reason: "arazatlan_alapanyag", missing };

  for (const l of lines) {
    if (!(l.amount > 0)) return { ok: false, reason: "ervenytelen", message: `Érvénytelen mennyiség: ${l.ingredient.name}.` };
    if (!(l.ingredient.yieldFactor > 0)) {
      return { ok: false, reason: "ervenytelen", message: `Érvénytelen kihozatal: ${l.ingredient.name}.` };
    }
  }

  const costLines = lines.map((l) => ({
    slug: l.ingredient.slug,
    name: l.ingredient.name,
    amount: l.amount,
    cost: (l.amount / 1000 / l.ingredient.yieldFactor) * (l.ingredient.purchasePricePerKg as number),
  }));
  const ingredientCost = costLines.reduce((sum, l) => sum + l.cost, 0);
  const labour = p.labourPerSlot[slot];
  const overhead = p.overheadPerPortion + ingredientCost * p.overheadRate;
  const cost = ingredientCost + labour + overhead;
  const net = netFromCost(cost, p.profitMode, p.profitRate);
  const vat = net * p.vatRate;
  const calculatedGross = roundUp(net + vat, p.roundTo);
  const minimum = p.minPricePerSlot[slot];
  const gross = Math.max(calculatedGross, minimum);

  return {
    ok: true,
    price: {
      lines: costLines,
      ingredientCost,
      labour,
      overhead,
      cost,
      profit: net - cost,
      net,
      vat,
      calculatedGross,
      gross,
      minimumApplied: gross > calculatedGross,
    },
  };
}

/**
 * Ingredient pricing can only be switched on when the VAT rate is set and every
 * ingredient used by the active diets has a purchase price.
 */
export function canEnableIngredientPricing(
  p: Pick<PricingParameters, "vatRate">,
  usedIngredients: Pick<PricedIngredient, "name" | "purchasePricePerKg">[],
): { ok: true } | { ok: false; reasons: string[] } {
  const reasons: string[] = [];
  if (p.vatRate === null) reasons.push("Az ÁFA-kulcs még nincs beállítva.");
  const missing = [...new Set(usedIngredients.filter((i) => i.purchasePricePerKg === null).map((i) => i.name))];
  if (missing.length > 0) reasons.push(`Ár nélküli alapanyag: ${missing.join(", ")}.`);
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
}
