/*
 * Shared by the trainer's diet editor on the server and in the browser (stage 4c):
 * days, meal slots, the portion factors on offer, and the nutrition arithmetic.
 */

export const DAYS = ["hetfo", "kedd", "szerda", "csutortok", "pentek", "szombat", "vasarnap"] as const;
export const SLOTS = ["reggeli", "tizorai", "ebed", "uzsonna", "vacsora"] as const;
export type Day = (typeof DAYS)[number];
export type Slot = (typeof SLOTS)[number];

/** Portion factors on offer: quarter steps keep the grams exact. */
export const PORTION_FACTORS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;

export const DAY_LABEL: Record<Day, string> = {
  hetfo: "Hétfő",
  kedd: "Kedd",
  szerda: "Szerda",
  csutortok: "Csütörtök",
  pentek: "Péntek",
  szombat: "Szombat",
  vasarnap: "Vasárnap",
};

export interface Per100 {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export const ZERO: Per100 = { kcal: 0, protein: 0, carbs: 0, fat: 0 };

/** Nutrition of an amount (g or ml) of a food given per 100. */
export const nutritionOf = (per100: Per100, amount: number): Per100 => ({
  kcal: (per100.kcal * amount) / 100,
  protein: (per100.protein * amount) / 100,
  carbs: (per100.carbs * amount) / 100,
  fat: (per100.fat * amount) / 100,
});

export const addNutrition = (a: Per100, b: Per100): Per100 => ({ kcal: a.kcal + b.kcal, protein: a.protein + b.protein, carbs: a.carbs + b.carbs, fat: a.fat + b.fat });

/** "187,5" or "187.5" → 187.5; anything else → NaN. */
export const parseAmount = (s: string) => (/^\s*\d+([.,]\d+)?\s*$/.test(s) ? Number(s.replace(",", ".")) : Number.NaN);
