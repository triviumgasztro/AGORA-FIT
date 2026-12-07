import { describe, expect, it } from "vitest";
import {
  canEnableIngredientPricing,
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
  markup: 1.5,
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
      markup: 1,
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
      markup: 1,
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
    expect(priceMeal("ebed", [], { ...params, markup: 0 }).ok).toBe(false);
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
