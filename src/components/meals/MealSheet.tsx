"use client";

import { Sheet } from "@/components/app/Sheet";
import { MEAL_SLOTS, slotLabel } from "@/data/meal-plan";
import { foodOf } from "@/data/foods";
import { formatQuantity, mealNutrition } from "@/lib/nutrition";
import { formatNumber } from "@/lib/format";
import type { Meal } from "@/lib/types";
import { cn } from "@/lib/cn";
import { AllergenFacts } from "./AllergenFacts";
import { MealImage } from "./MealImage";

/** Everything about one meal: photo, values and the prescribed ingredients to the gram. */
export function MealDetails({ meal, when, compact = false }: { meal: Meal; when?: string; compact?: boolean }) {
  const time = MEAL_SLOTS.find((s) => s.id === meal.slot)?.time;
  const n = mealNutrition(meal);
  const values = [
    [formatNumber(n.kcal), "kcal"],
    [`${formatNumber(n.protein)} g`, "fehérje"],
    [`${formatNumber(n.carbs)} g`, "szénhidrát"],
    [`${formatNumber(n.fat)} g`, "zsír"],
  ];
  return (
    <article>
      <MealImage
        src={meal.image}
        alt={meal.name}
        slot={meal.slot}
        caption
        sizes="(min-width: 1024px) 440px, 100vw"
        className={cn("w-full rounded-3xl", compact ? "aspect-[16/9]" : "aspect-[4/3]")}
      />
      <div className={cn("px-1.5", compact ? "pt-4" : "pt-5")}>
        <p className="eyebrow">{[when, time, slotLabel(meal.slot)].filter(Boolean).join(" · ")}</p>
        <h3 className={cn("mt-2 text-ink", compact ? "type-title" : "type-display max-lg:text-[1.875rem]")}>{meal.name}</h3>
        {meal.safety && <AllergenFacts safety={meal.safety} />}
        <dl className="mt-5 grid grid-cols-4 gap-1 border-y border-sand-200 py-4">
          {values.map(([v, label]) => (
            <div key={label} className="min-w-0">
              <dd className="type-title tabular text-ink">{v}</dd>
              <dt className="type-small mt-0.5 text-muted">{label}</dt>
            </div>
          ))}
        </dl>
        <h4 className="eyebrow mt-6">Előírt összetevők</h4>
        <ul className="mt-1">
          {meal.items.map((item) => (
            <li key={item.foodId} className="type-body flex items-baseline justify-between gap-4 border-b border-sand-100 py-3 last:border-0">
              <span className="text-ink">{foodOf(item).name}</span>
              <span className="shrink-0 font-medium tabular text-ink">{formatQuantity(item)}</span>
            </li>
          ))}
        </ul>
        <p className="type-small mt-3 text-muted">Az edződ előírása szerint, csere és mennyiségi módosítás nélkül készítjük.</p>
      </div>
    </article>
  );
}

/** The meal's details on a sheet that slides up from the bottom (a side panel on large screens). */
export function MealSheet({ meal, when, onClose }: { meal: Meal | null; when?: string; onClose: () => void }) {
  return (
    <Sheet open={meal !== null} onClose={onClose} title={meal?.name ?? ""} bare>
      {meal && <MealDetails meal={meal} when={when} />}
    </Sheet>
  );
}
