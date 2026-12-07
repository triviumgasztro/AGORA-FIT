import Link from "next/link";
import { getFood } from "@/data/foods";
import { MEAL_SLOTS } from "@/data/meal-plan";
import { formatQuantity, mealNutrition } from "@/lib/nutrition";
import { formatNumber } from "@/lib/format";
import type { DayPlan } from "@/lib/types";

/** The five meals of a day as compact rows: time, dish, prescribed grams, kcal and macros. */
export function MealList({ day }: { day: DayPlan }) {
  return (
    <ol className="divide-y divide-sand-200">
      {MEAL_SLOTS.map((slot) => {
        const meal = day.meals.find((m) => m.slot === slot.id);
        if (!meal) return null;
        const n = mealNutrition(meal);
        return (
          <li key={slot.id}>
            <Link
              href={`/etrend/${day.day}#${meal.id}`}
              className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-3 px-5 py-3 transition-colors hover:bg-sand-100/50 sm:grid-cols-[76px_minmax(0,1fr)_auto] sm:gap-x-4"
            >
              <span className="pt-0.5">
                <span className="block text-[13px] font-semibold text-forest-800">{slot.label}</span>
                <span className="block text-[12px] text-muted tabular">{slot.time}</span>
              </span>
              <span className="min-w-0">
                <span className="block text-[14.5px] font-semibold leading-snug text-ink">{meal.name}</span>
                <span className="mt-0.5 block truncate text-[12.5px] text-muted">
                  {meal.items.map((i) => `${getFood(i.foodId).name.toLowerCase()} ${formatQuantity(i)}`).join(" · ")}
                </span>
              </span>
              <span className="col-start-2 mt-1 flex gap-3 text-[12.5px] text-muted tabular sm:col-start-3 sm:mt-0 sm:flex-col sm:items-end sm:gap-0">
                <span className="font-semibold text-ink">{formatNumber(n.kcal)} kcal</span>
                <span>
                  F {formatNumber(n.protein)} · Sz {formatNumber(n.carbs)} · Zs {formatNumber(n.fat)} g
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
