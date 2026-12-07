import Link from "next/link";
import { DAYS, getDayPlan } from "@/data/meal-plan";
import { PREVIEW_TODAY, currentOrder } from "@/data/customer";
import { addDays, mondayOf } from "@/lib/ordering/calendar";
import { dayNutrition } from "@/lib/nutrition";
import { formatNumber } from "@/lib/format";
import type { DayKey } from "@/lib/types";
import { cn } from "@/lib/cn";

/**
 * The current week as a calendar strip: date, daily kcal and whether the day
 * is covered by an order. Each day opens its daily view.
 */
export function WeekCalendar({ active, className }: { active?: DayKey; className?: string }) {
  const monday = mondayOf(PREVIEW_TODAY.iso);
  return (
    <nav aria-label="Heti naptár" className={cn("rounded-[var(--radius-card)] border border-sand-200 bg-paper p-1.5", className)}>
      <ol className="grid grid-cols-7 gap-1">
        {DAYS.map((d, i) => {
          const iso = addDays(monday, i);
          const isToday = iso === PREVIEW_TODAY.iso;
          const isActive = d.id === active;
          const ordered = iso >= currentOrder.weekFrom && iso <= currentOrder.weekTo;
          const kcal = dayNutrition(getDayPlan(d.id)).kcal;
          return (
            <li key={d.id}>
              <Link
                href={`/etrend/${d.id}`}
                aria-current={isActive ? "page" : undefined}
                aria-label={`${d.label}, ${Number(iso.slice(8))}.${isToday ? " (ma)" : ""}${ordered ? ", megrendelve" : ""}`}
                className={cn(
                  "flex flex-col items-center rounded-md px-1 py-2 text-center transition-colors",
                  isActive ? "bg-forest-800 text-cream" : "text-ink hover:bg-sand-100",
                )}
              >
                <span className={cn("text-[12px] font-medium", isActive ? "text-cream/75" : "text-muted")}>
                  {d.label.slice(0, 3)}
                </span>
                <span className="mt-0.5 font-display text-[17px] font-bold tabular">{Number(iso.slice(8))}</span>
                <span className={cn("mt-0.5 hidden text-[11.5px] tabular sm:block", isActive ? "text-cream/70" : "text-muted")}>
                  {formatNumber(kcal)} kcal
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "mt-1 size-1.5 rounded-full",
                    ordered ? (isActive ? "bg-cream" : "bg-forest-700") : "bg-transparent",
                    isToday && !isActive && "ring-2 ring-forest-700/25",
                  )}
                />
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
