"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, TriangleAlert } from "lucide-react";
import { MacroBars } from "@/components/app/Progress";
import { MealImage } from "@/components/meals/MealImage";
import { MealDetails, MealSheet } from "@/components/meals/MealSheet";
import { DAYS, MEAL_SLOTS, currentDiet, dayLabel, slotLabel } from "@/data/meal-plan";
import { addDays, dayKeyOf, mondayOf, todayIso } from "@/lib/ordering/calendar";
import { useNow } from "@/lib/ordering/use-now";
import { budapestMinutes } from "@/lib/greeting";
import { dayNutrition, mealNutrition } from "@/lib/nutrition";
import { formatDateRange, formatDateShort, formatNumber } from "@/lib/format";
import type { DayKey, DietPlan, Meal, MealSlot } from "@/lib/types";
import { cn } from "@/lib/cn";

const slotTime = (meal: Meal) => MEAL_SLOTS.find((s) => s.id === meal.slot)?.time ?? "";
const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const ordered = (meals: Meal[]) =>
  MEAL_SLOTS.map((s) => meals.find((m) => m.slot === s.id)).filter((m): m is Meal => m !== undefined);

/** "december 7–13." / "dec. 28. – jan. 3." (short: abbreviated months) */
function weekRange(monday: string, short: boolean) {
  const sunday = addDays(monday, 6);
  const month = (iso: string) => {
    const name = formatDateShort(iso).replace(/\s*\d+\.$/, "");
    return short ? `${name.slice(0, 3)}.` : name;
  };
  const day = (iso: string) => Number(iso.slice(8));
  return monday.slice(5, 7) === sunday.slice(5, 7)
    ? `${month(monday)} ${day(monday)}–${day(sunday)}.`
    : `${month(monday)} ${day(monday)}. – ${month(sunday)} ${day(sunday)}.`;
}

/** Same breakpoint as Tailwind's `lg`: there the meal opens in the side panel instead of a sheet. */
const LARGE = "(min-width: 64rem)";

type Mode = "nap" | "attekintes";

export function WeekView({
  initialDay,
  serverNow,
  diet = currentDiet,
}: {
  initialDay?: DayKey;
  serverNow: number;
  /** The diet to show; the preview's sample diet unless the page loaded the customer's own. */
  diet?: DietPlan;
}) {
  const planOf = (key: DayKey) => diet.days.find((d) => d.day === key);
  const now = useNow() ?? serverNow;
  const today = todayIso(now);
  const todayKey = dayKeyOf(today);
  const monday = mondayOf(today);

  const [day, setDay] = useState<DayKey>(initialDay ?? todayKey);
  const [mode, setMode] = useState<Mode>("nap");
  const [open, setOpen] = useState<{ meal: Meal; when: string } | null>(null);
  const [picked, setPicked] = useState<MealSlot | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const dateOf = (key: DayKey) => addDays(monday, DAYS.findIndex((d) => d.id === key));
  const label = (key: DayKey) => `${dayLabel(key)}, ${formatDateShort(dateOf(key))}`;
  const dayIndex = DAYS.findIndex((d) => d.id === day);

  function select(key: DayKey) {
    setDay(key);
    setPicked(null);
    // Keep the address shareable (/etrend/kedd) without a navigation.
    window.history.replaceState(null, "", `/etrend/${key}`);
  }

  function swipe(dx: number) {
    const next = DAYS[dayIndex + (dx < 0 ? 1 : -1)];
    if (next) select(next.id);
  }

  function show(meal: Meal, when: string) {
    if (window.matchMedia(LARGE).matches) setPicked(meal.slot);
    else setOpen({ meal, when });
  }

  const plan = planOf(day);
  const meals = plan ? ordered(plan.meals) : [];
  const totals = plan ? dayNutrition(plan) : null;
  const minutes = budapestMinutes(now);
  const nextSlot = day === todayKey ? meals.find((m) => toMinutes(slotTime(m)) > minutes)?.slot : undefined;
  // The side panel shows the chosen meal; by default the next one today, otherwise the first.
  const panelMeal = meals.find((m) => m.slot === picked) ?? meals.find((m) => m.slot === nextSlot) ?? meals[0];

  return (
    <>
      <div className="mb-5 flex items-center justify-between gap-4">
        <div role="tablist" aria-label="Nézet" className="inline-flex rounded-full bg-sand-100 p-1 type-small font-medium">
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
                "press h-8 whitespace-nowrap rounded-full px-3.5 transition-colors duration-200 sm:px-4",
                mode === id ? "bg-white text-ink shadow-[0_1px_2px_rgb(24_34_31/0.08)]" : "text-muted hover:text-ink",
              )}
            >
              {text}
            </button>
          ))}
        </div>
        <p className="type-small whitespace-nowrap font-medium text-ink-soft tabular">
          <span className="sr-only">A hét: </span>
          <span className="sm:hidden">{weekRange(monday, true)}</span>
          <span className="hidden sm:inline">{weekRange(monday, false)}</span>
        </p>
      </div>

      {mode === "nap" ? (
        <>
          {/* Day picker: a floating white bar; a green capsule glides to the chosen day. */}
          <nav aria-label="Napok" className="-mx-1.5 rounded-[1.5rem] bg-white p-1.5 shadow-[0_1px_2px_rgb(24_34_31/0.05),0_12px_30px_-22px_rgb(24_34_31/0.35)] sm:mx-0">
            <ul className="relative grid grid-cols-7">
              <li
                aria-hidden
                className="absolute inset-y-0 left-0 w-[calc(100%/7)] rounded-[1.125rem] bg-forest-800 shadow-[0_10px_20px_-10px_rgb(26_73_63/0.7)] transition-transform duration-[380ms] ease-[var(--ease-spring)]"
                style={{ transform: `translateX(${dayIndex * 100}%)` }}
              />
              {DAYS.map((d) => {
                const active = d.id === day;
                const date = dateOf(d.id);
                const isToday = date === today;
                return (
                  <li key={d.id} className="relative">
                    <button
                      type="button"
                      onClick={() => select(d.id)}
                      aria-current={active ? "date" : undefined}
                      className={cn(
                        "press relative flex h-[68px] w-full flex-col items-center justify-center gap-1 rounded-[1.125rem] transition-colors duration-200 lg:h-[72px]",
                        active ? "text-cream" : "text-ink hover:bg-sand-100/60",
                      )}
                    >
                      <span className="sr-only">{`${label(d.id)}${isToday ? " (ma)" : ""}`}</span>
                      <span aria-hidden className={cn("eyebrow transition-colors duration-200", active ? "text-cream/70" : "text-muted")}>
                        <span className="lg:hidden">{d.short}</span>
                        <span className="hidden lg:inline">{d.label}</span>
                      </span>
                      <span aria-hidden className="font-display text-[1.3125rem] font-medium leading-none tabular">{Number(date.slice(8))}</span>
                      {isToday && <span aria-hidden className="absolute bottom-[7px] size-1 rounded-full bg-brass" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="mt-7 grid grid-cols-[minmax(0,1fr)] gap-10 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_430px]">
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
              <div key={day}>
                <div className="flex items-baseline justify-between gap-4">
                  <h2 className="type-title text-ink">{label(day)}</h2>
                  {totals && (
                    <span className="type-small shrink-0 text-muted tabular">
                      {formatNumber(totals.kcal)} kcal
                      <span className="hidden sm:inline"> · {formatNumber(totals.protein)} g fehérje</span>
                    </span>
                  )}
                </div>

                {meals.length === 0 ? (
                  <p className="type-body py-6 text-muted">Erre a napra nincs előírt étkezés.</p>
                ) : (
                  <ul className="mt-2 lg:-mx-3">
                    {meals.map((meal, i) => {
                      const isNext = meal.slot === nextSlot;
                      const inPanel = meal.slot === panelMeal?.slot;
                      return (
                        <li key={meal.id} className="animate-rise" style={{ animationDelay: `${i * 60}ms` }}>
                          <button
                            type="button"
                            onClick={() => show(meal, label(day))}
                            data-meal-button={meal.name}
                            className={cn(
                              "press flex w-full items-center gap-4 rounded-[1.5rem] py-2.5 text-left transition-colors duration-200 lg:gap-5 lg:px-3",
                              inPanel ? "lg:bg-white lg:shadow-[0_1px_2px_rgb(24_34_31/0.05)]" : "lg:hover:bg-white/60",
                            )}
                          >
                            <MealImage
                              src={meal.image}
                              alt=""
                              slot={meal.slot}
                              sizes="96px"
                              className="size-[78px] shrink-0 rounded-[1.375rem] lg:size-24 lg:rounded-3xl"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="type-small flex items-center gap-2 text-muted">
                                {slotTime(meal)} · {slotLabel(meal.slot)}
                                {isNext && (
                                  <span className="rounded-full bg-forest-50 px-2 py-0.5 text-[11px] font-semibold text-forest-800">
                                    Következő
                                  </span>
                                )}
                              </span>
                              <span className="type-body mt-0.5 block font-medium leading-snug text-ink lg:text-[1.0625rem]">
                                {meal.name}
                              </span>
                              <span className="type-small mt-0.5 block text-muted tabular">
                                {formatNumber(mealNutrition(meal).kcal)} kcal
                              </span>
                              {meal.safety?.unavailable && !meal.safety.blocked && (
                                <span className="type-small mt-1 flex items-center gap-1.5 font-medium text-[#5f4718]" data-meal-card-unavailable>
                                  <TriangleAlert className="size-3.5 shrink-0 text-brass" strokeWidth={1.8} aria-hidden />
                                  Most nem rendelhető – a recept változott
                                </span>
                              )}
                              {meal.safety?.blocked && (
                                <span className="type-small mt-1 flex items-center gap-1.5 font-medium text-[#5f4718]" data-meal-card-blocked>
                                  <TriangleAlert className="size-3.5 shrink-0 text-brass" strokeWidth={1.8} aria-hidden />
                                  Allergiád miatt nem rendelhető
                                </span>
                              )}
                              {/* The accessible name is the visible text plus this (WCAG 2.5.3: the name contains the label). */}
                              <span className="sr-only"> – részletek</span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {totals && (
                  <div className="mt-9">
                    <p className="eyebrow mb-4">Napi összesen</p>
                    <MacroBars value={totals} target={diet.dailyTarget} />
                  </div>
                )}
              </div>
            </section>

            {/* Large screens: the chosen meal stays open beside the list. */}
            {panelMeal && (
              <aside aria-label="Az étkezés részletei" className="hidden lg:block">
                <div className="sticky top-8 rounded-[1.75rem] bg-paper p-4 pb-6 shadow-[0_1px_2px_rgb(24_34_31/0.04),0_20px_40px_-34px_rgb(24_34_31/0.4)]">
                  <div key={`${day}-${panelMeal.slot}`} className="animate-fade">
                    <MealDetails meal={panelMeal} when={label(day)} compact />
                  </div>
                </div>
              </aside>
            )}
          </div>
        </>
      ) : (
        <section aria-label="Heti áttekintés" className="animate-rise">
          <ul className="space-y-7">
            {DAYS.map((d) => {
              const p = planOf(d.id);
              const dayMeals = p ? ordered(p.meals) : [];
              const isToday = dateOf(d.id) === today;
              return (
                <li key={d.id}>
                  <div className="mb-3 flex items-baseline justify-between gap-4">
                    <button
                      type="button"
                      onClick={() => {
                        select(d.id);
                        setMode("nap");
                      }}
                      className="press type-title flex items-center gap-2 text-left text-ink hover:text-forest-800"
                    >
                      {label(d.id)}
                      {isToday && (
                        <span className="eyebrow inline-flex items-center gap-1.5 text-brass-ink">
                          <span aria-hidden className="size-1 rounded-full bg-brass" />
                          ma
                        </span>
                      )}
                    </button>
                    {p && <span className="type-small shrink-0 text-muted tabular">{formatNumber(dayNutrition(p).kcal)} kcal</span>}
                  </div>
                  <div className="grid grid-cols-5 gap-2 lg:gap-3">
                    {dayMeals.map((meal) => (
                      <button
                        key={meal.id}
                        type="button"
                        onClick={() => setOpen({ meal, when: label(d.id) })}
                        className="press min-w-0 text-left"
                        aria-label={`${slotLabel(meal.slot)}: ${meal.name}`}
                      >
                        <MealImage src={meal.image} alt="" slot={meal.slot} sizes="160px" className="aspect-square w-full rounded-2xl" />
                        <span className="type-small mt-1.5 hidden leading-snug text-ink-soft sm:line-clamp-2">{meal.name}</span>
                        <span className="mt-1 block text-[11px] text-muted tabular sm:hidden">{slotTime(meal)}</span>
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
      <footer className="type-small mt-14 border-t border-sand-200 pt-5 leading-relaxed text-muted">
        <p>
          <span className="font-medium text-ink-soft">{diet.title}</span> · {diet.trainerName},{" "}
          {diet.trainerTitle.toLowerCase()} · {formatDateRange(diet.validFrom, diet.validTo)}
        </p>
        <p className="mt-1">
          {diet.selfPlanned
            ? "Saját, MI-vel tervezett étrend: az ételeket és az adagokat a Céljaim oldalon módosíthatod. A tápértékek számolt közelítések."
            : "Az ételeket és a mennyiségeket nem cseréljük és nem módosítjuk. A tápértékek az előírt mennyiségekből számolt közelítések."}
        </p>
        <Link
          href={diet.selfPlanned ? `/etrend-tervezo/${diet.id}` : "/etrend-feltoltes"}
          transitionTypes={["nav-forward"]}
          className="press type-body -mb-3 inline-flex items-center gap-1 py-3 font-medium text-forest-800"
        >
          {diet.selfPlanned ? "Étrend szerkesztése" : "Új étrend feltöltése"} <ArrowRight className="size-4" strokeWidth={1.75} aria-hidden />
        </Link>
      </footer>

      <MealSheet meal={open?.meal ?? null} when={open?.when} onClose={() => setOpen(null)} />
    </>
  );
}
