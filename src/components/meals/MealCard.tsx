import { Lock } from "lucide-react";
import type { Meal } from "@/lib/types";
import { getFood } from "@/data/foods";
import { MEAL_SLOTS } from "@/data/meal-plan";
import { formatQuantity, mealNutrition } from "@/lib/nutrition";
import { cn } from "@/lib/cn";
import { MealImage } from "./MealImage";
import { NutritionGrid } from "./Nutrition";

/** A full meal with every prescribed food and its exact quantity. */
export function MealCard({ meal }: { meal: Meal }) {
  const slot = MEAL_SLOTS.find((s) => s.id === meal.slot)!;
  const nutrition = mealNutrition(meal);

  return (
    <article id={meal.id}
      className={cn(
        "grid overflow-hidden rounded-[var(--radius-card)] border border-sand-200 bg-paper",
        meal.image && "md:grid-cols-[260px_1fr]",
      )}
    >
      {/* The photo column only appears once the dish has a real photo. */}
      {meal.image && (
        <MealImage src={meal.image} alt={meal.name} slot={meal.slot} className="aspect-[4/3] md:aspect-auto md:h-full" />
      )}
      <div className="flex flex-col gap-5 p-5 sm:p-6">
        <header>
          <p className="eyebrow flex items-center gap-2 text-forest-700">
            {slot.label}
            <span aria-hidden className="h-px w-4 bg-forest-700/40" />
            <span className="font-medium text-muted">kb. {slot.time}</span>
          </p>
          <h3 className="mt-1.5 font-display text-lg font-semibold leading-tight text-ink">{meal.name}</h3>
        </header>

        <div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-[13px] font-semibold text-ink-soft">Előírt összetevők</p>
            <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-muted">
              <Lock className="size-3" strokeWidth={2} aria-hidden />
              Nem módosítható
            </span>
          </div>
          <ul className="mt-2 divide-y divide-dashed divide-sand-200">
            {meal.items.map((item) => (
              <li key={item.foodId + item.amount} className="flex items-baseline justify-between gap-4 py-2 text-[14.5px]">
                <span className="text-ink-soft">{getFood(item.foodId).name}</span>
                <span className="shrink-0 font-semibold text-ink tabular">{formatQuantity(item)}</span>
              </li>
            ))}
          </ul>
        </div>

        <NutritionGrid value={nutrition} className="mt-auto" />
      </div>
    </article>
  );
}
