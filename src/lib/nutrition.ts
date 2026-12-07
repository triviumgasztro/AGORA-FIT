import { getFood } from "@/data/foods";
import type { DayPlan, Meal, Nutrition, PrescribedItem } from "@/lib/types";

export const EMPTY_NUTRITION: Nutrition = { kcal: 0, protein: 0, carbs: 0, fat: 0 };

export function addNutrition(a: Nutrition, b: Nutrition): Nutrition {
  return {
    kcal: a.kcal + b.kcal,
    protein: a.protein + b.protein,
    carbs: a.carbs + b.carbs,
    fat: a.fat + b.fat,
  };
}

/** Nutrition of one prescribed line, derived from the exact prescribed quantity. */
export function itemNutrition(item: PrescribedItem): Nutrition {
  const { per100 } = getFood(item.foodId);
  const factor = item.amount / 100;
  return {
    kcal: per100.kcal * factor,
    protein: per100.protein * factor,
    carbs: per100.carbs * factor,
    fat: per100.fat * factor,
  };
}

export function mealNutrition(meal: Meal): Nutrition {
  return meal.items.map(itemNutrition).reduce(addNutrition, EMPTY_NUTRITION);
}

export function dayNutrition(day: DayPlan): Nutrition {
  return day.meals.map(mealNutrition).reduce(addNutrition, EMPTY_NUTRITION);
}

/** Human-readable quantity exactly as prescribed, e.g. "150 g" or "2 db (110 g)". */
export function formatQuantity(item: PrescribedItem): string {
  const food = getFood(item.foodId);
  const base = `${item.amount} ${food.unit}`;
  return item.pieces ? `${item.pieces} db (${base})` : base;
}
