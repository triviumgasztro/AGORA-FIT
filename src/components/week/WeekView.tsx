"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SectionTitle } from "@/components/app/Screen";
import { CalorieRing, MacroBars } from "@/components/app/Progress";
import { MealImage } from "@/components/meals/MealImage";
import { MealSheet } from "@/components/meals/MealSheet";
import { DAYS, MEAL_SLOTS, currentDiet, dayLabel, slotLabel } from "@/data/meal-plan";
import { addDays, dayKeyOf, mondayOf, todayIso } from "@/lib/ordering/calendar";
import { useNow } from "@/lib/ordering/use-now";
import { dayNutrition, mealNutrition } from "@/lib/nutrition";
import { formatDateRange, formatDateShort, formatNumber } from "@/lib/format";
import type { DayKey, Meal } from "@/lib/types";
import { cn } from "@/lib/cn";

const slotTime = (meal: Meal) => MEAL_SLOTS.find((s) => s.id === meal.slot)?.time ?? "";
const planOf = (day: DayKey) => currentDiet.days.find((d) => d.day === day);
const ordered = (meals: Meal[]) =>
  MEAL_SLOTS.map((s) => meals.find((m) => m.slot === s.id)).filter((m): m is Meal => m !== undefined);

type Mode = "nap" | "attekintes";

export function WeekView({ initialDay, serverNow }: { initialDay?: DayKey; serverNow: number }) {
  const now = useNow() ?? serverNow;
  const today = todayIso(now);
  const todayKey = dayKeyOf(today);
  const monday = mondayOf(today);

  const [day, setDay] = useState<DayKey>(initialDay ?? todayKey);
  const [mode, setMode] = useState<Mode>("nap");
  const [open, setOpen] = useState<{ meal: Meal; when: string } | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const dateOf = (key: DayKey) => addDays(monday, DAYS.findIndex((d) => d.id === key));
  const label = (key: DayKey) => `${dayLabel(key)}, ${formatDateShort(dateOf(key))}`;

  function select(key: DayKey) {
    setDay(key);
    // Keep the address shareable (/etrend/kedd) without a navigation.
    window.history.replaceState(null, "", `/etrend/${key}`);
  }

  function swipe(dx: number) {
    const i = DAYS.findIndex((d) => d.id === day);
    const next = DAYS[i + (dx < 0 ? 1 : -1)];
    if (next) select(next.id);
  }

  const plan = planOf(day);
  const meals = plan ? ordered(plan.meals) : [];
  const totals = plan ? dayNutrition(plan) : null;

  return (
    <>
      {/* Mode: one day / the whole week */}
      <div role="tablist" aria-label="Nézet" className="mb-6 inline-flex rounded-full bg-sand-100 p-1 text-[13.5px] font-medium">
        {(
          [
            ["nap", "Nap"],
            ["attekintes", "Heti áttekintés"],
          ] as const
        ).map(([id, text]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mode === id}
            onClick={() => setMode(id)}
            className={cn(
              "press h-8 rounded-full px-4",
              mode === id ? "bg-white text-ink shadow-[0_1px_2px_rgb(24_34_31/0.08)]" : "text-muted hover:text-ink",
            )}
          >
            {text}
          </button>
        ))}
      </div>

      {mode === "nap" ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-14">
          {/* Day picker: pills on phones, a quiet list on large screens */}
          <nav aria-label="Napok">
            <ul className="no-scrollbar -mx-5 flex snap-x scroll-px-5 gap-2 overflow-x-auto px-5 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-0">
              {DAYS.map((d) => {
                const active = d.id === day;
                const date = dateOf(d.id);
                const isToday = date === today;
                return (
                  <li key={d.id} className="snap-start">
                    <button
                      type="button"
                      onClick={() => select(d.id)}
                      aria-current={active ? "date" : undefined}
                      className={cn(
                        "press flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[14px] font-medium lg:h-11 lg:w-full lg:justify-between lg:rounded-[10px] lg:px-3",
                        active
                          ? "bg-forest-800 text-cream lg:bg-white lg:text-forest-800 lg:shadow-[0_1px_2px_rgb(24_34_31/0.06)]"
                          : "border border-sand-200 text-ink-soft hover:border-sand-300 lg:border-transparent",
                      )}
                    >
                      <span>
                        <span className="lg:hidden">{d.short}</span>
                        <span className="hidden lg:inline">{d.label}</span>{" "}
                        <span className={cn("tabular", active ? "opacity-75" : "text-muted")}>
                          {Number(date.slice(8))}
                          <span className="hidden lg:inline">.</span>
                        </span>
                      </span>
                      {isToday && (
                        <span className={cn("text-[11px] font-semibold", active ? "text-cream/80 lg:text-forest-700" : "text-forest-700")}>
                          ma
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <section
            aria-label={label(day)}
            onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
            onTouchEnd={(e) => {
              const start = touch.current;
              touch.current = null;
              if (!start) return;
              const dx = e.changedTouches[0].clientX - start.x;
              const dy = e.changedTouches[0].clientY - start.y;
              if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) swipe(dx);
            }}
          >
            <div key={day} className="animate-rise">
              <SectionTitle
                title={label(day)}
                trailing={totals ? <span className="tabular">{formatNumber(totals.kcal)} kcal</span> : undefined}
              />
              {meals.length === 0 ? (
                <p className="py-6 text-[15px] text-muted">Erre a napra nincs előírt étkezés.</p>
              ) : (
                <ul>
                  {meals.map((meal) => (
                    <li key={meal.id} className="border-b border-sand-200 last:border-0">
                      <button
                        type="button"
                        onClick={() => setOpen({ meal, when: label(day) })}
                        className="press flex w-full items-center gap-4 py-3 text-left"
                      >
                        <MealImage src={meal.image} alt="" slot={meal.slot} sizes="64px" className="size-16 shrink-0 rounded-xl" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[12.5px] text-muted">
                            {slotTime(meal)} · {slotLabel(meal.slot)}
                          </span>
                          <span className="mt-0.5 block text-[15px] font-semibold leading-snug text-ink">{meal.name}</span>
                        </span>
                        <span className="shrink-0 text-[13px] text-muted tabular">{formatNumber(mealNutrition(meal).kcal)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {totals && (
                <div className="mt-8 flex items-center gap-5 border-t border-sand-200 pt-6">
                  <CalorieRing value={totals.kcal} target={currentDiet.dailyTarget.kcal} />
                  <MacroBars value={totals} target={currentDiet.dailyTarget} className="flex-1" />
                </div>
              )}
            </div>
          </section>
        </div>
      ) : (
        <section aria-label="Heti áttekintés" className="animate-rise">
          <ul>
            {DAYS.map((d) => {
              const p = planOf(d.id);
              const dayMeals = p ? ordered(p.meals) : [];
              const isToday = dateOf(d.id) === today;
              return (
                <li key={d.id} className="border-b border-sand-200 py-4 last:border-0">
                  <div className="mb-2.5 flex items-baseline justify-between gap-4">
                    <button
                      type="button"
                      onClick={() => {
                        select(d.id);
                        setMode("nap");
                      }}
                      className="press text-left font-display text-[15px] font-bold text-ink hover:text-forest-800"
                    >
                      {label(d.id)}
                      {isToday && <span className="ml-2 text-[12px] font-semibold text-forest-700">ma</span>}
                    </button>
                    {p && <span className="text-[12.5px] text-muted tabular">{formatNumber(dayNutrition(p).kcal)} kcal</span>}
                  </div>
                  <div className="grid grid-cols-5 gap-2">
                    {dayMeals.map((meal) => (
                      <button
                        key={meal.id}
                        type="button"
                        onClick={() => setOpen({ meal, when: label(d.id) })}
                        className="press min-w-0 text-left"
                        aria-label={`${slotLabel(meal.slot)}: ${meal.name}`}
                      >
                        <MealImage src={meal.image} alt="" slot={meal.slot} sizes="120px" className="aspect-square w-full rounded-xl" />
                        <span className="mt-1.5 hidden text-[12.5px] font-medium leading-snug text-ink-soft sm:line-clamp-2">
                          {meal.name}
                        </span>
                        <span className="mt-1 block text-[11px] text-muted sm:hidden">{slotTime(meal)}</span>
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* About the diet – quiet, at the end */}
      <footer className="mt-12 border-t border-sand-200 pt-5 text-[13.5px] leading-relaxed text-muted">
        <p>
          <span className="font-semibold text-ink-soft">{currentDiet.title}</span> · {currentDiet.trainerName},{" "}
          {currentDiet.trainerTitle.toLowerCase()} · {formatDateRange(currentDiet.validFrom, currentDiet.validTo)}
        </p>
        <p className="mt-1">
          Az ételeket és a mennyiségeket nem cseréljük és nem módosítjuk. A tápértékek az előírt mennyiségekből számolt
          közelítések.
        </p>
        <Link
          href="/etrend-feltoltes"
          transitionTypes={["nav-forward"]}
          className="press mt-3 inline-flex items-center gap-1 font-semibold text-forest-800"
        >
          Új étrend feltöltése <ArrowRight className="size-4" strokeWidth={1.75} aria-hidden />
        </Link>
      </footer>

      <MealSheet meal={open?.meal ?? null} when={open?.when} onClose={() => setOpen(null)} />
    </>
  );
}
