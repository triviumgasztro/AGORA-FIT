import { describe, expect, it } from "vitest";
import {
  canEnableIngredientPricing,
  netFromCost,
  profitRates,
  priceMeal,
  validatePricingParameters,
  type PricedIngredient,
  type PricingParameters,
} from "../ingredient-pricing";

const slots = (v: number) => ({ reggeli: v, tizorai: v, ebed: v, uzsonna: v, vacsora: v });

const params: PricingParameters = {
  labourPerSlot: { ...slots(300), ebed: 600 },
  minPricePerSlot: slots(0),
  overheadPerPortion: 100,
  overheadRate: 0,
  profitMode: "haszonkulcs",
  profitRate: 0.5,
  vatRate: 0.27,
  roundTo: 10,
};

const ing = (slug: string, pricePerKg: number | null, yieldFactor = 1): PricedIngredient => ({
  slug,
  name: slug,
  purchasePricePerKg: pricePerKg,
  yieldFactor,
});

describe("priceMeal", () => {
  it("follows the documented formula", () => {
    // 150 g chicken at 3 000 Ft/kg with 80% yield: 0.15 / 0.8 × 3 000 = 562.5
    // 150 g rice at 1 000 Ft/kg with 250% yield (cooked):  0.15 / 2.5 × 1 000 = 60
    const r = priceMeal("ebed", [
      { ingredient: ing("csirkemell", 3000, 0.8), amount: 150 },
      { ingredient: ing("barna_rizs", 1000, 2.5), amount: 150 },
    ], params);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.price.ingredientCost).toBeCloseTo(622.5);
    expect(r.price.cost).toBeCloseTo(622.5 + 600 + 100); // 1 322.5
    expect(r.price.net).toBeCloseTo(1983.75);
    // 1 983.75 × 1.27 = 2 519.36 → up to 10 Ft
    expect(r.price.gross).toBe(2520);
    expect(r.price.minimumApplied).toBe(false);
  });

  it("adds overhead as a share of the ingredient cost", () => {
    const r = priceMeal("reggeli", [{ ingredient: ing("zab", 1000), amount: 100 }], {
      ...params,
      overheadPerPortion: 0,
      overheadRate: 0.1,
      profitRate: 0,
      vatRate: 0,
      roundTo: 1,
    });
    // 100 Ft ingredients + 10 Ft overhead + 300 Ft labour
    expect(r.ok && r.price.gross).toBe(410);
  });

  it("never goes below the meal type's minimum price", () => {
    const r = priceMeal("tizorai", [{ ingredient: ing("alma", 400), amount: 150 }], {
      ...params,
      minPricePerSlot: { ...slots(0), tizorai: 1190 },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.price.calculatedGross).toBeLessThan(1190);
    expect(r.price.gross).toBe(1190);
    expect(r.price.minimumApplied).toBe(true);
  });

  it("rounds exact amounts without float noise", () => {
    // net × 1.27 lands exactly on 1 270 → stays 1 270
    const r = priceMeal("reggeli", [{ ingredient: ing("x", 1000), amount: 600 }], {
      ...params,
      labourPerSlot: slots(300),
      overheadPerPortion: 100,
      profitRate: 0,
    });
    expect(r.ok && r.price.gross).toBe(1270);
  });

  it("refuses to price without a VAT rate (decision D3)", () => {
    expect(priceMeal("ebed", [{ ingredient: ing("x", 1000), amount: 100 }], { ...params, vatRate: null })).toEqual({
      ok: false,
      reason: "nincs_afa",
    });
  });

  it("lists the ingredients without a purchase price", () => {
    const r = priceMeal("ebed", [
      { ingredient: ing("csirkemell", null), amount: 150 },
      { ingredient: ing("rizs", 900), amount: 100 },
      { ingredient: ing("csirkemell", null), amount: 10 },
    ], params);
    expect(r).toEqual({ ok: false, reason: "arazatlan_alapanyag", missing: ["csirkemell"] });
  });

  it("rejects invalid parameters and quantities", () => {
    expect(priceMeal("ebed", [], { ...params, profitMode: "arres", profitRate: 1 }).ok).toBe(false);
    expect(priceMeal("ebed", [{ ingredient: ing("x", 100), amount: 0 }], params).ok).toBe(false);
    expect(priceMeal("ebed", [{ ingredient: ing("x", 100, 0), amount: 10 }], params).ok).toBe(false);
  });
});

describe("validatePricingParameters", () => {
  it("accepts sensible values and names the wrong ones", () => {
    expect(validatePricingParameters(params)).toEqual([]);
    const errors = validatePricingParameters({ ...params, vatRate: 1.27, roundTo: 0, labourPerSlot: { ...slots(0), ebed: -1 } });
    expect(errors).toHaveLength(3);
  });
});

describe("canEnableIngredientPricing", () => {
  it("needs the VAT rate and a price for every used ingredient", () => {
    expect(canEnableIngredientPricing({ vatRate: 0.27 }, [{ name: "Alma", purchasePricePerKg: 400 }])).toEqual({ ok: true });
    const r = canEnableIngredientPricing({ vatRate: null }, [
      { name: "Alma", purchasePricePerKg: null },
      { name: "Zab", purchasePricePerKg: 800 },
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reasons).toEqual(["Az ÁFA-kulcs még nincs beállítva.", "Ár nélküli alapanyag: Alma."]);
  });
});

describe("markup (haszonkulcs) and margin (árrés)", () => {
  it("are different things for the same number", () => {
    // 1 000 Ft cost, 40%:
    expect(netFromCost(1000, "haszonkulcs", 0.4)).toBeCloseTo(1400); // 40% on top of the cost
    expect(netFromCost(1000, "arres", 0.4)).toBeCloseTo(1666.67, 1); // 40% of the selling price is profit
  });

  it("convert into each other", () => {
    // 50% markup = 33.3% margin; 40% margin = 66.7% markup
    expect(profitRates("haszonkulcs", 0.5).arres).toBeCloseTo(1 / 3);
    expect(profitRates("arres", 0.4).haszonkulcs).toBeCloseTo(2 / 3);
    const viaMargin = netFromCost(800, "arres", profitRates("haszonkulcs", 0.25).arres);
    expect(viaMargin).toBeCloseTo(netFromCost(800, "haszonkulcs", 0.25));
  });

  it("prices a meal by margin", () => {
    const r = priceMeal("reggeli", [{ ingredient: ing("x", 1000), amount: 300 }], {
      ...params,
      labourPerSlot: slots(300),
      overheadPerPortion: 0,
      profitMode: "arres",
      profitRate: 0.4,
      vatRate: 0,
      roundTo: 1,
    });
    // cost 600 → net 600 ÷ 0.6 = 1 000; profit 400 = 40% of 1 000
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.price.net).toBeCloseTo(1000);
    expect(r.price.profit / r.price.net).toBeCloseTo(0.4);
    expect(r.price.gross).toBe(1000);
  });

  it("rejects a margin of 100% or more", () => {
    expect(validatePricingParameters({ ...params, profitMode: "arres", profitRate: 1 })).toContain("Az árrés 100% alatt legyen.");
  });
});
