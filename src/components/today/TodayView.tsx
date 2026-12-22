"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronRight, Clock, TriangleAlert, Truck } from "lucide-react";
import { AccountButton, SectionTitle } from "@/components/app/Screen";
import { MacroBars } from "@/components/app/Progress";
import { MealImage } from "@/components/meals/MealImage";
import { MealSheet } from "@/components/meals/MealSheet";
import { NoDiet } from "@/components/meals/NoDiet";
import { MEAL_SLOTS, currentDiet, dayLabel, slotLabel } from "@/data/meal-plan";
import { addDays, dayKeyOf, todayIso } from "@/lib/ordering/calendar";
import { DEADLINE_TIME, firstOrderableDate } from "@/lib/ordering/rules";
import { useNow } from "@/lib/ordering/use-now";
import { budapestMinutes, greeting } from "@/lib/greeting";
import { dayNutrition, mealNutrition } from "@/lib/nutrition";
import { formatDateShort, formatNumber } from "@/lib/format";
import type { DayKey, DietPlan, Meal } from "@/lib/types";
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

function planFor(diet: DietPlan | null, iso: string) {
  if (!diet || iso < diet.validFrom || iso > diet.validTo) return undefined;
  return diet.days.find((d) => d.day === dayKeyOf(iso));
}

export function TodayView({
  firstName,
  serverNow,
  delivery,
  diet = currentDiet,
  pendingTrainer = null,
}: {
  firstName: string;
  /** Trainer path, not linked yet: the trainer's name the guest gave (see NoDiet). */
  pendingTrainer?: string | null;
  /** The diet to show; the preview's sample diet unless the page loaded the customer's own (null: none yet). */
  diet?: DietPlan | null;
  /** The server's clock, so the first paint already matches the time of day. */
  serverNow: number;
  /** SAMPLE DATA – the next delivery of the current order (date "YYYY-MM-DD"). */
  delivery: { date: string; window: string; detail: string } | null;
}) {
  const now = useNow() ?? serverNow;
  const [open, setOpen] = useState<{ meal: Meal; when: string } | null>(null);

  const today = todayIso(now);
  const tomorrow = addDays(today, 1);
  const plan = planFor(diet, today);
  const minutes = budapestMinutes(now);
  const hello = greeting(now, firstName);

  // The next meal today; after dinner, tomorrow's breakfast.
  const upcomingToday = plan?.meals.find((m) => toMinutes(slotTime(m)) > minutes);
  const tomorrowPlan = planFor(diet, tomorrow);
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

  const minutesUntil = next?.when === "Ma" ? toMinutes(slotTime(next.meal)) - minutes : null;
  const countdown =
    minutesUntil === null
      ? next
        ? `Holnap ${slotTime(next.meal)}`
        : null
      : minutesUntil < 60
        ? `${minutesUntil} perc múlva`
        : `${Math.floor(minutesUntil / 60)} óra ${minutesUntil % 60 ? `${minutesUntil % 60} perc ` : ""}múlva`;
  const nextValues = next ? mealNutrition(next.meal) : null;
  const eaten = plan ? plan.meals.filter((m) => toMinutes(slotTime(m)) <= minutes) : [];
  const eatenKcal = eaten.reduce((sum, m) => sum + mealNutrition(m).kcal, 0);

  return (
    <>
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0 animate-rise-slow">
          <p className="eyebrow">
            {dayLabel(dayKeyOf(today))}, {formatDateShort(today)}
          </p>
          <h1 className="type-title mt-2 text-[1.625rem] text-ink lg:type-display">{hello.title}</h1>
          <p className="type-small mt-1 text-muted">{hello.line}</p>
        </div>
        <AccountButton />
      </header>

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-11 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-14">
        {/* The next meal – the hero of the screen */}
        <section aria-label="Következő étkezés">
          {next && nextValues ? (
            <>
              <button
                type="button"
                onClick={() => setOpen(next)}
                className="lift relative -mx-1 block w-[calc(100%+0.5rem)] animate-rise-slow overflow-hidden rounded-[1.875rem] text-left shadow-[0_30px_50px_-36px_rgb(40_30_15/0.55)] [--lift-shadow:0_34px_56px_-34px_rgb(40_30_15/0.62)] [animation-delay:60ms] lg:mx-0 lg:w-full"
              >
                <MealImage
                  src={next.meal.image}
                  alt={next.meal.name}
                  slot={next.meal.slot}
                  priority
                  caption
                  sizes="(min-width: 1024px) 720px, 100vw"
                  className="aspect-[10/11] w-full sm:aspect-[16/11] lg:aspect-[16/10]"
                />
                <span className="sr-only">{next.meal.name} – részletek</span>
                {countdown && (
                  <span className="absolute left-4 top-4 inline-flex h-[30px] items-center gap-1.5 rounded-full bg-forest-900/80 px-3 text-[13px] font-medium text-cream backdrop-blur-md">
                    <Clock className="size-3.5" strokeWidth={2} aria-hidden />
                    {countdown}
                  </span>
                )}
              </button>
              <div className="mt-5 flex animate-rise-slow items-end justify-between gap-4 px-1 [animation-delay:120ms] lg:px-0">
                <div className="min-w-0">
                  <p className="eyebrow">
                    Következő · {slotTime(next.meal)} · {slotLabel(next.meal.slot)}
                  </p>
                  <h2 className="type-display mt-2 text-ink max-lg:text-[1.875rem]">{next.meal.name}</h2>
                  <p className="type-small mt-2 text-ink-soft tabular">
                    <span className="font-semibold text-ink">{formatNumber(nextValues.kcal)} kcal</span> ·{" "}
                    {formatNumber(nextValues.protein)} g fehérje
                    <span className="hidden lg:inline">
                      {" "}
                      · {formatNumber(nextValues.carbs)} g szénhidrát · {formatNumber(nextValues.fat)} g zsír
                    </span>
                  </p>
                  {next.meal.safety?.unavailable && !next.meal.safety.blocked && (
                    <p className="type-small mt-2 flex items-center gap-1.5 font-medium text-[#5f4718]" data-meal-card-unavailable>
                      <TriangleAlert className="size-3.5 shrink-0 text-brass" strokeWidth={1.8} aria-hidden />
                      Most nem rendelhető – a recept változott
                    </p>
                  )}
                  {next.meal.safety?.blocked && (
                    <p className="type-small mt-2 flex items-center gap-1.5 font-medium text-[#5f4718]" data-meal-card-blocked>
                      <TriangleAlert className="size-3.5 shrink-0 text-brass" strokeWidth={1.8} aria-hidden />
                      Allergiád miatt nem rendelhető
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(next)}
                  aria-label="Részletek"
                  className="press mb-0.5 flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-forest-800 shadow-[0_1px_2px_rgb(24_34_31/0.06),0_8px_18px_-12px_rgb(24_34_31/0.3)]"
                >
                  <ArrowRight className="size-5" strokeWidth={1.6} aria-hidden />
                </button>
              </div>
            </>
          ) : diet === null ? (
            <NoDiet pendingTrainer={pendingTrainer} />
          ) : (
            <p className="type-body text-muted">Erre a napra nincs érvényes étrended.</p>
          )}
        </section>

        <div className="flex flex-col gap-10">
          {/* The rest of today */}
          {plan && (
            <section aria-label="Mai étkezések">
              <SectionTitle
                title={<><span className="lg:hidden">A nap többi étkezése</span><span className="hidden lg:inline">A nap</span></>}
                trailing={`${plan.meals.length}-ből ${eaten.length}`}
              />
              <ul className="no-scrollbar -mx-5 flex snap-x scroll-px-5 gap-3 overflow-x-auto px-5 pb-2 lg:mx-0 lg:flex-col lg:gap-0 lg:overflow-visible lg:px-0 lg:pb-0">
                {plan.meals.map((meal, i) => {
                  const past = toMinutes(slotTime(meal)) <= minutes;
                  const isNext = next?.when === "Ma" && next.meal.id === meal.id;
                  return (
                    <li
                      key={meal.id}
                      className="w-32 shrink-0 animate-rise-slow snap-start lg:w-auto"
                      style={{ animationDelay: `${120 + i * 60}ms` }}
                    >
                      <button
                        type="button"
                        onClick={() => setOpen({ meal, when: "Ma" })}
                        className={cn(
                          "press flex w-full flex-col text-left lg:flex-row lg:items-center lg:gap-3.5 lg:py-2",
                        )}
                      >
                        <span className="relative shrink-0">
                          <MealImage
                            src={meal.image}
                            alt=""
                            slot={meal.slot}
                            sizes="128px"
                            className={cn(
                              "size-32 rounded-[1.375rem] transition-opacity lg:size-[54px] lg:rounded-2xl",
                              // Past meals: only the photo is dimmed, the text keeps its contrast (WCAG 1.4.3).
                              past && "opacity-55",
                              isNext && "ring-[1.5px] ring-forest-800 ring-offset-2 ring-offset-cream",
                            )}
                          />
                          {past && (
                            <span className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full bg-forest-800 text-cream lg:hidden">
                              <Check className="size-3.5" strokeWidth={2.6} aria-hidden />
                            </span>
                          )}
                        </span>
                        <span className="mt-2.5 min-w-0 flex-1 lg:mt-0">
                          <span className="eyebrow block">
                            {slotTime(meal)} · {slotLabel(meal.slot)}
                          </span>
                          <span className={cn("type-small mt-1 line-clamp-2 block font-medium lg:mt-0.5 lg:truncate", past ? "text-ink-soft" : "text-ink")}>{meal.name}</span>
                        </span>
                        <span className="hidden shrink-0 lg:block">
                          {past ? (
                            <Check className="size-4 text-forest-800" strokeWidth={2.4} aria-label="Elfogyasztva" />
                          ) : (
                            <span className="type-small text-muted tabular">{formatNumber(mealNutrition(meal).kcal)}</span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Today's numbers, quietly */}
          {totals && (
            <section aria-label="Mai tápérték">
              <div className="flex items-baseline justify-between gap-4">
                <p className="eyebrow">Ma eddig</p>
                <p className="type-small text-muted tabular">cél {formatNumber(diet!.dailyTarget.kcal)} kcal</p>
              </div>
              <p className="mt-2 tabular">
                <span className="type-display text-ink">{formatNumber(eatenKcal)}</span>{" "}
                <span className="type-small text-muted">/ {formatNumber(totals.kcal)} kcal ma</span>
              </p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-sand-100" aria-hidden>
                <div
                  className="h-full origin-left rounded-full bg-forest-800"
                  style={{
                    width: `${totals.kcal ? Math.min(100, (eatenKcal / totals.kcal) * 100) : 0}%`,
                    animation: "bar-fill 700ms var(--ease-out-soft) 200ms both",
                  }}
                />
              </div>
              <MacroBars value={totals} target={diet!.dailyTarget} className="mt-5" />
              <p className="type-small mt-3 text-muted">A makrók a mai étkezések előírt mennyiségeiből számolva.</p>
            </section>
          )}

          {/* One or two quiet status lines */}
          <section aria-label="Szállítás és rendelés" className="-mt-2">
            {delivery && deliveryDay && (
              <div className="flex items-center gap-3.5 border-b border-sand-200 py-3.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-forest-50 text-forest-800">
                  <Truck className="size-[18px]" strokeWidth={1.6} aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="type-body font-medium text-ink first-letter:uppercase">
                    {deliveryDay} {delivery.window}
                  </p>
                  <p className="type-small truncate text-muted">Kiszállítás · {delivery.detail}</p>
                </div>
              </div>
            )}
            <Link href="/rendeles" transitionTypes={["tab"]} className="press flex items-center gap-3.5 py-3.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brass-light text-brass">
                <Clock className="size-[18px]" strokeWidth={1.6} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="type-body font-medium text-ink">{ONTO[dayKeyOf(orderDay)]} még rendelhetsz</p>
                <p className="type-small text-muted">Határidő: ma {DEADLINE_TIME}</p>
              </div>
              <ChevronRight className="size-5 shrink-0 text-sand-300" strokeWidth={1.6} aria-hidden />
            </Link>
          </section>
        </div>
      </div>

      <MealSheet meal={open?.meal ?? null} when={open?.when} onClose={() => setOpen(null)} />
    </>
  );
}
