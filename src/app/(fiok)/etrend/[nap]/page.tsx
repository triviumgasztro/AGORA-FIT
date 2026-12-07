import { Screen } from "@/components/app/Screen";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ShoppingBag } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Notice";
import { WeekCalendar } from "@/components/meals/WeekCalendar";
import { ViewSwitch } from "@/components/meals/ViewSwitch";
import { ButtonLink } from "@/components/ui/Button";
import { MealCard } from "@/components/meals/MealCard";
import { NutritionProgress } from "@/components/meals/Nutrition";
import { DAYS, MEAL_SLOTS, currentDiet, dayLabel, getDayPlan, isDayKey } from "@/data/meal-plan";
import { PREVIEW_TODAY } from "@/data/customer";
import { dayNutrition, mealNutrition } from "@/lib/nutrition";
import { formatDateShort, formatNumber } from "@/lib/format";
import { addDays, mondayOf } from "@/lib/ordering/calendar";

type Props = { params: Promise<{ nap: string }> };

export function generateStaticParams() {
  return DAYS.map((d) => ({ nap: d.id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { nap } = await params;
  return { title: isDayKey(nap) ? `${dayLabel(nap)} – napi étkezések` : "Napi étkezések" };
}

export default async function DailyMealsPage({ params }: Props) {
  const { nap } = await params;
  if (!isDayKey(nap)) notFound();

  const plan = getDayPlan(nap);
  const totals = dayNutrition(plan);
  const date = addDays(mondayOf(PREVIEW_TODAY.iso), DAYS.findIndex((d) => d.id === nap));
  const meals = MEAL_SLOTS.map((s) => plan.meals.find((m) => m.slot === s.id)).filter((m) => m !== undefined);

  return (
    <Screen className="flex flex-col gap-5">
      <PageHeader
        eyebrow={`${currentDiet.title}${nap === PREVIEW_TODAY.day ? " · ma" : ""}`}
        title={`${dayLabel(nap)}, ${formatDateShort(date)}`}
        description={`${meals.length} étkezés · ${formatNumber(totals.kcal)} kcal · F ${formatNumber(totals.protein)} · Sz ${formatNumber(totals.carbs)} · Zs ${formatNumber(totals.fat)} g`}
        actions={
          <>
            <ViewSwitch view="nap" day={nap} />
            <ButtonLink href="/rendeles" size="sm" className="h-[38px]">
              <ShoppingBag className="size-4" aria-hidden /> Rendelés
            </ButtonLink>
          </>
        }
      />
      <WeekCalendar active={nap} />

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex flex-col gap-4">
          {meals.map((meal) => (
            <MealCard key={meal.id} meal={meal} />
          ))}
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-8">
          <Card className="p-5">
            <p className="text-[13px] font-medium text-muted">Napi összesítés</p>
            <p className="mt-1 font-display text-xl font-bold text-ink tabular">
              {formatNumber(totals.kcal)} <span className="text-[15px] font-medium text-muted">kcal</span>
            </p>
            <NutritionProgress value={totals} target={currentDiet.dailyTarget} className="mt-4" />
          </Card>

          <Card className="p-5">
            <p className="text-[13px] font-medium text-muted">Étkezésenként</p>
            <table className="mt-3 w-full text-sm">
              <caption className="sr-only">Energia és fehérje étkezésenként</caption>
              <thead>
                <tr className="text-left text-[12.5px] font-medium text-muted">
                  <th scope="col" className="pb-2 font-semibold">Étkezés</th>
                  <th scope="col" className="pb-2 text-right font-semibold">kcal</th>
                  <th scope="col" className="pb-2 text-right font-semibold">Fehérje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand-200">
                {meals.map((meal) => {
                  const n = mealNutrition(meal);
                  return (
                    <tr key={meal.id}>
                      <th scope="row" className="py-2 text-left font-medium text-ink-soft">
                        {MEAL_SLOTS.find((s) => s.id === meal.slot)?.label}
                      </th>
                      <td className="py-2 text-right font-semibold tabular">{formatNumber(n.kcal)}</td>
                      <td className="py-2 text-right tabular text-ink-soft">{formatNumber(n.protein)} g</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          <Notice tone="rule">
            A tápértékek az előírt mennyiségekből, referenciaértékek alapján számolt közelítések.
          </Notice>
        </aside>
      </div>
    </Screen>
  );
}
