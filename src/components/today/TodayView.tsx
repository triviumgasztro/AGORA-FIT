"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AccountButton, SectionTitle } from "@/components/app/Screen";
import { CalorieRing, MacroBars } from "@/components/app/Progress";
import { MealImage } from "@/components/meals/MealImage";
import { MealSheet } from "@/components/meals/MealSheet";
import { MEAL_SLOTS, currentDiet, dayLabel, slotLabel } from "@/data/meal-plan";
import { addDays, dayKeyOf, todayIso } from "@/lib/ordering/calendar";
import { DEADLINE_TIME, firstOrderableDate } from "@/lib/ordering/rules";
import { useNow } from "@/lib/ordering/use-now";
import { budapestMinutes, greeting } from "@/lib/greeting";
import { dayNutrition, mealNutrition } from "@/lib/nutrition";
import { formatDateShort, formatNumber } from "@/lib/format";
import type { DayKey, Meal } from "@/lib/types";
import { cn } from "@/lib/cn";

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const slotTime = (meal: Meal) => MEAL_SLOTS.find((s) => s.id === meal.slot)?.time ?? "";

/** "szerdára", "csütörtökre" … */
const ONTO: Record<DayKey, string> = {
  hetfo: "Hétfőre",
  kedd: "Keddre",
  szerda: "Szerdára",
  csutortok: "Csütörtökre",
  pentek: "Péntekre",
  szombat: "Szombatra",
  vasarnap: "Vasárnapra",
};

function planFor(iso: string) {
  if (iso < currentDiet.validFrom || iso > currentDiet.validTo) return undefined;
  return currentDiet.days.find((d) => d.day === dayKeyOf(iso));
}

export function TodayView({
  firstName,
  serverNow,
  delivery,
}: {
  firstName: string;
  /** The server's clock, so the first paint already matches the time of day. */
  serverNow: number;
  /** SAMPLE DATA – the next delivery of the current order (date "YYYY-MM-DD"). */
  delivery: { date: string; window: string; detail: string } | null;
}) {
  const now = useNow() ?? serverNow;
  const [open, setOpen] = useState<{ meal: Meal; when: string } | null>(null);

  const today = todayIso(now);
  const tomorrow = addDays(today, 1);
  const plan = planFor(today);
  const minutes = budapestMinutes(now);
  const hello = greeting(now, firstName);

  // The next meal today; after dinner, tomorrow's breakfast.
  const upcomingToday = plan?.meals.find((m) => toMinutes(slotTime(m)) > minutes);
  const tomorrowPlan = planFor(tomorrow);
  const next = upcomingToday
    ? { meal: upcomingToday, when: "Ma" }
    : tomorrowPlan?.meals[0]
      ? { meal: tomorrowPlan.meals[0], when: "Holnap" }
      : null;

  const totals = plan ? dayNutrition(plan) : null;
  const orderDay = firstOrderableDate(now);
  const deliveryDay =
    delivery && delivery.date >= today
      ? delivery.date === today
        ? "ma"
        : delivery.date === tomorrow
          ? "holnap"
          : `${dayLabel(dayKeyOf(delivery.date)).toLowerCase()}, ${formatDateShort(delivery.date)}`
      : null;

  return (
    <>
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0 animate-fade">
          <p className="eyebrow">
            {dayLabel(dayKeyOf(today))}, {formatDateShort(today)}
          </p>
          <h1 className="mt-1.5 font-display text-[1.625rem] font-bold leading-tight text-ink lg:text-[1.875rem]">
            {hello.title}
          </h1>
          <p className="mt-1 text-[15px] text-muted">{hello.line}</p>
        </div>
        <AccountButton />
      </header>

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-10 lg:mt-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-12">
        {/* Next meal */}
        <section aria-label="Következő étkezés" className="animate-rise">
          <p className="eyebrow mb-2.5">Következő étkezés</p>
          {next ? (
            <>
              <button
                type="button"
                onClick={() => setOpen(next)}
                className="press group relative block w-full overflow-hidden rounded-[var(--radius-photo)] text-left"
              >
                <MealImage
                  src={next.meal.image}
                  alt={next.meal.name}
                  slot={next.meal.slot}
                  priority
                  className={cn("w-full", next.meal.image ? "aspect-[4/3] lg:aspect-[5/4]" : "aspect-[16/10]")}
                />
                {next.meal.image && (
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[rgb(12_20_17/0.62)] via-[rgb(12_20_17/0.25)] to-transparent px-5 pb-4 pt-16 text-white">
                    <span className="block text-[13px] text-white/85">
                      {next.when} {slotTime(next.meal)} · {slotLabel(next.meal.slot)}
                    </span>
                    <span className="mt-0.5 block font-display text-[1.375rem] font-bold leading-snug">{next.meal.name}</span>
                  </span>
                )}
              </button>
              {!next.meal.image && (
                <button type="button" onClick={() => setOpen(next)} className="mt-4 block text-left">
                  <span className="block text-[13px] text-muted">
                    {next.when} {slotTime(next.meal)} · {slotLabel(next.meal.slot)}
                  </span>
                  <span className="mt-0.5 block font-display text-[1.375rem] font-bold leading-snug text-ink">
                    {next.meal.name}
                  </span>
                </button>
              )}
              <p className="mt-1.5 text-[13.5px] text-muted tabular">
                {formatNumber(mealNutrition(next.meal).kcal)} kcal · {formatNumber(mealNutrition(next.meal).protein)} g fehérje
              </p>
            </>
          ) : (
            <p className="text-[15px] text-muted">Erre a napra nincs érvényes étrended.</p>
          )}
        </section>

        <div className="flex flex-col gap-9">
          {/* The rest of today */}
          {plan && (
            <section aria-label="Mai étkezések">
              <SectionTitle title="Ma" trailing={`${plan.meals.length} étkezés`} />
              <ul className="no-scrollbar -mx-5 flex snap-x scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 lg:mx-0 lg:flex-col lg:gap-0 lg:overflow-visible lg:px-0">
                {plan.meals.map((meal) => {
                  const past = toMinutes(slotTime(meal)) <= minutes;
                  const isNext = next?.when === "Ma" && next.meal.id === meal.id;
                  return (
                    <li key={meal.id} className="snap-start lg:border-b lg:border-sand-200 lg:last:border-0">
                      <button
                        type="button"
                        onClick={() => setOpen({ meal, when: "Ma" })}
                        className={cn(
                          "press flex w-[76px] flex-col gap-1.5 text-left lg:w-full lg:flex-row lg:items-center lg:gap-4 lg:py-2.5",
                          past && "opacity-45",
                        )}
                      >
                        <MealImage
                          src={meal.image}
                          alt=""
                          slot={meal.slot}
                          sizes="76px"
                          className={cn(
                            "size-[76px] shrink-0 rounded-[var(--radius-photo)] lg:size-14 lg:rounded-xl",
                            isNext && "ring-2 ring-forest-800 ring-offset-2 ring-offset-cream",
                          )}
                        />
                        <span className="min-w-0">
                          <span className={cn("block text-[12.5px] tabular", isNext ? "font-semibold text-forest-800" : "text-muted")}>
                            {slotTime(meal)}
                            <span className="hidden lg:inline"> · {isNext ? "következik" : slotLabel(meal.slot)}</span>
                          </span>
                          <span className="hidden truncate text-[14.5px] font-semibold text-ink lg:block">{meal.name}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Today's plan, quietly */}
          {totals && (
            <section aria-label="Mai tápérték" className="flex items-center gap-5">
              <CalorieRing value={totals.kcal} target={currentDiet.dailyTarget.kcal} />
              <MacroBars value={totals} target={currentDiet.dailyTarget} className="flex-1" />
            </section>
          )}

          {/* One or two quiet status lines */}
          <section aria-label="Szállítás és rendelés" className="border-t border-sand-200">
            {delivery && deliveryDay && (
              <div className="flex items-center justify-between gap-4 border-b border-sand-200 py-3.5">
                <div className="min-w-0">
                  <p className="text-[14.5px] font-semibold text-ink">
                    Szállítás {deliveryDay} {delivery.window}
                  </p>
                  <p className="text-[13px] text-muted">{delivery.detail}</p>
                </div>
              </div>
            )}
            <Link
              href="/rendeles"
              transitionTypes={["tab"]}
              className="press flex items-center justify-between gap-4 py-3.5"
            >
              <div className="min-w-0">
                <p className="text-[14.5px] font-semibold text-ink">{ONTO[dayKeyOf(orderDay)]} még rendelhetsz</p>
                <p className="text-[13px] text-muted">Határidő: ma {DEADLINE_TIME}</p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 text-[14px] font-semibold text-forest-800">
                Rendelés <ArrowRight className="size-4" strokeWidth={1.75} aria-hidden />
              </span>
            </Link>
          </section>
        </div>
      </div>

      <MealSheet meal={open?.meal ?? null} when={open?.when} onClose={() => setOpen(null)} />
    </>
  );
}
