import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Notice";
import { DayTabs } from "@/components/meals/DayTabs";
import { MealCard } from "@/components/meals/MealCard";
import { NutritionProgress } from "@/components/meals/Nutrition";
import { DAYS, MEAL_SLOTS, currentDiet, dayLabel, getDayPlan, isDayKey } from "@/data/meal-plan";
import { PREVIEW_TODAY } from "@/data/customer";
import { dayNutrition, mealNutrition } from "@/lib/nutrition";
import { formatNumber } from "@/lib/format";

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
  const meals = MEAL_SLOTS.map((s) => plan.meals.find((m) => m.slot === s.id)).filter((m) => m !== undefined);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link href="/etrend" className="inline-flex items-center gap-1 text-[13px] font-semibold text-muted hover:text-forest-800">
          <ChevronLeft className="size-4" aria-hidden /> Heti étrend
        </Link>
      </div>
      <PageHeader
        eyebrow={nap === PREVIEW_TODAY.day ? "Ma" : "Napi étkezések"}
        title={dayLabel(nap)}
        description={`${currentDiet.title} · ${meals.length} étkezés · ${formatNumber(totals.kcal)} kcal`}
      />
      <DayTabs active={nap} />

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex flex-col gap-5">
          {meals.map((meal) => (
            <MealCard key={meal.id} meal={meal} />
          ))}
        </div>

        <aside className="flex flex-col gap-5 lg:sticky lg:top-8">
          <Card className="p-6">
            <p className="eyebrow text-muted">Napi összesítés</p>
            <p className="mt-2 font-serif text-4xl font-semibold text-ink tabular">
              {formatNumber(totals.kcal)} <span className="text-xl text-muted">kcal</span>
            </p>
            <NutritionProgress value={totals} target={currentDiet.dailyTarget} className="mt-6" />
          </Card>

          <Card className="p-6">
            <p className="eyebrow text-muted">Étkezésenként</p>
            <table className="mt-3 w-full text-sm">
              <caption className="sr-only">Energia és fehérje étkezésenként</caption>
              <thead>
                <tr className="text-left text-[11.5px] uppercase tracking-[0.08em] text-muted">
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
    </div>
  );
}
