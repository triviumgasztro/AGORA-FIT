import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { DAYS, MEAL_SLOTS, dayLabel } from "@/data/meal-plan";
import type { DayKey, DayPlan } from "@/lib/types";
import { dayNutrition, mealNutrition } from "@/lib/nutrition";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/cn";

/**
 * Weekly overview. Desktop: a 7-column board (days × meal slots).
 * Mobile: one stacked card per day.
 */
export function WeekGrid({ days, today }: { days: DayPlan[]; today?: DayKey }) {
  const ordered = DAYS.map((d) => days.find((p) => p.day === d.id)).filter(Boolean) as DayPlan[];

  return (
    <>
      {/* Desktop board */}
      <div className="hidden overflow-hidden rounded-[var(--radius-card)] border border-sand-200 bg-paper xl:block">
        <div className="grid grid-cols-[112px_repeat(7,minmax(0,1fr))]">
          <div className="border-b border-sand-200" />
          {ordered.map((d) => (
            <Link
              key={d.day}
              href={`/etrend/${d.day}`}
              className={cn(
                "group flex items-center justify-between border-b border-l border-sand-200 px-3.5 py-3.5 transition-colors hover:bg-forest-50",
                d.day === today && "bg-forest-50",
              )}
            >
              <span>
                <span className="block text-[13px] font-bold text-ink">{dayLabel(d.day)}</span>
                {d.day === today && <span className="eyebrow text-forest-700">Ma</span>}
              </span>
              <ArrowUpRight className="size-3.5 text-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
            </Link>
          ))}

          {MEAL_SLOTS.map((slot) => (
            <div key={slot.id} className="contents">
              <div className="flex flex-col justify-center border-b border-sand-200 px-4 py-3">
                <span className="text-[12px] font-bold uppercase tracking-[0.1em] text-forest-800">{slot.label}</span>
                <span className="text-[11.5px] text-muted">{slot.time}</span>
              </div>
              {ordered.map((d) => {
                const meal = d.meals.find((m) => m.slot === slot.id);
                return (
                  <div
                    key={d.day + slot.id}
                    className={cn("border-b border-l border-sand-200 px-3.5 py-3", d.day === today && "bg-forest-50/50")}
                  >
                    {meal ? (
                      <>
                        <p className="text-[13px] font-medium leading-snug text-ink">{meal.name}</p>
                        <p className="mt-1 text-[11.5px] text-muted tabular">
                          {formatNumber(mealNutrition(meal).kcal)} kcal
                        </p>
                      </>
                    ) : (
                      <span className="text-[12px] text-muted">—</span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}

          <div className="flex items-center px-4 py-3.5 text-[12px] font-bold uppercase tracking-[0.1em] text-ink">
            <span>
              Napi összesen
              <span className="mt-0.5 block text-[11px] font-medium normal-case tracking-normal text-muted">makrók grammban</span>
            </span>
          </div>
          {ordered.map((d) => {
            const n = dayNutrition(d);
            return (
              <div key={`total-${d.day}`} className="border-l border-sand-200 px-3.5 py-3.5">
                <p className="text-[14px] font-bold text-ink tabular">{formatNumber(n.kcal)} kcal</p>
                <p className="mt-0.5 text-[11.5px] text-muted tabular">
                  F {formatNumber(n.protein)} · Sz {formatNumber(n.carbs)} · Zs {formatNumber(n.fat)}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Mobile & tablet list */}
      <ul className="grid gap-4 md:grid-cols-2 xl:hidden">
        {ordered.map((d) => {
          const n = dayNutrition(d);
          return (
            <li key={d.day}>
              <Link
                href={`/etrend/${d.day}`}
                className={cn(
                  "block rounded-[var(--radius-card)] border bg-paper p-5 transition-colors hover:border-forest-800/40",
                  d.day === today ? "border-forest-800/40" : "border-sand-200",
                )}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="font-serif text-2xl font-semibold text-ink">
                    {dayLabel(d.day)}
                    {d.day === today && <span className="eyebrow ml-2 align-middle text-forest-700">Ma</span>}
                  </h3>
                  <span className="text-sm font-semibold text-ink tabular">{formatNumber(n.kcal)} kcal</span>
                </div>
                <ul className="mt-3 divide-y divide-sand-200">
                  {MEAL_SLOTS.map((slot) => {
                    const meal = d.meals.find((m) => m.slot === slot.id);
                    return (
                      <li key={slot.id} className="flex gap-3 py-2 text-[13.5px]">
                        <span className="w-20 shrink-0 text-[11.5px] font-bold uppercase tracking-[0.08em] leading-5 text-forest-800">
                          {slot.label}
                        </span>
                        <span className="text-ink-soft">{meal?.name ?? "—"}</span>
                      </li>
                    );
                  })}
                </ul>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
