"use client";

import { Sheet } from "@/components/app/Sheet";
import { NutritionRow } from "@/components/app/Progress";
import { MEAL_SLOTS, slotLabel } from "@/data/meal-plan";
import { getFood } from "@/data/foods";
import { formatQuantity, mealNutrition } from "@/lib/nutrition";
import type { Meal } from "@/lib/types";
import { MealImage } from "./MealImage";

/** Everything about one meal: photo, values and the prescribed ingredients to the gram. */
export function MealSheet({ meal, when, onClose }: { meal: Meal | null; when?: string; onClose: () => void }) {
  const time = meal ? MEAL_SLOTS.find((s) => s.id === meal.slot)?.time : undefined;
  return (
    <Sheet
      open={meal !== null}
      onClose={onClose}
      title={meal?.name ?? ""}
      description={meal ? [when, time, slotLabel(meal.slot)].filter(Boolean).join(" · ") : undefined}
    >
      {meal && (
        <>
          <MealImage
            src={meal.image}
            alt={meal.name}
            slot={meal.slot}
            caption
            className="aspect-[4/3] w-full rounded-[var(--radius-photo)]"
          />
          <NutritionRow value={mealNutrition(meal)} className="mt-6" />
          <h3 className="mt-8 text-[13px] font-semibold text-ink">Előírt összetevők</h3>
          <ul className="mt-1">
            {meal.items.map((item) => (
              <li key={item.foodId} className="flex items-baseline justify-between gap-4 border-b border-sand-200 py-3 text-[15px] last:border-0">
                <span className="text-ink">{getFood(item.foodId).name}</span>
                <span className="shrink-0 font-semibold tabular text-ink">{formatQuantity(item)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[13px] text-muted">Az edződ előírása szerint, csere és mennyiségi módosítás nélkül készítjük.</p>
        </>
      )}
    </Sheet>
  );
}
