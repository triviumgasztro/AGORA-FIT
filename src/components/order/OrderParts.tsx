"use client";

import { Check } from "lucide-react";
import { MEAL_SLOTS, dayLabel } from "@/data/meal-plan";
import type { MealSlot } from "@/lib/types";
import { formatDateRange, formatDateShort } from "@/lib/format";
import { dayKeyOf, isoWeekNumber, mondayOf } from "@/lib/ordering/calendar";
import { DEADLINE_TIME, deadlineFor, type OrderableDay } from "@/lib/ordering/rules";
import { cn } from "@/lib/cn";

/* Pieces shared by the preview's order flow and the real one (stage 4d): steps, calendar cell, dates. */

export const STEPS = [
  { label: "Napok", title: "Mely napokra kéred?" },
  { label: "Átvétel", title: "Átvétel és kedvezmény" },
  { label: "Áttekintés", title: "Áttekintés" },
];
export const LAST = STEPS.length - 1;
export const WEEKDAY_HEADS = ["H", "K", "Sze", "Cs", "P", "Szo", "V"];

export const timeFormat = new Intl.DateTimeFormat("hu-HU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" });
export const dayOfMonth = (iso: string) => Number(iso.slice(8, 10));
const monthShort = new Intl.DateTimeFormat("hu-HU", { month: "short", timeZone: "Europe/Budapest" });

/** Compact week range: "dec. 21–27." or "dec. 28. – jan. 3." */
export function weekRange(from: string, to: string) {
  const m = (iso: string) => monthShort.format(new Date(`${iso}T12:00:00Z`));
  return from.slice(0, 7) === to.slice(0, 7)
    ? `${m(from)} ${dayOfMonth(from)}–${dayOfMonth(to)}.`
    : `${m(from)} ${dayOfMonth(from)}. – ${m(to)} ${dayOfMonth(to)}.`;
}

/** "kedd, december 15." */
export function dateWithDay(iso: string) {
  return `${dayLabel(dayKeyOf(iso)).toLowerCase()}, ${formatDateShort(iso)}`;
}

/** "szombat (december 12.) 23:59" */
export function deadlineText(mealIso: string) {
  const d = deadlineFor(mealIso);
  return `${dayLabel(dayKeyOf(d)).toLowerCase()} (${formatDateShort(d)}) ${DEADLINE_TIME}`;
}

/** Chosen dates and the meals for each ("YYYY-MM-DD" → slots). */
export type Selection = Record<string, MealSlot[]>;

/** "Napi rendelés · kedd, december 15." / "51. hét · 5 nap" / "9 nap · december 14. – december 27." */
export function describePeriod(dates: string[]): string {
  if (dates.length === 0) return "Nincs kiválasztott nap";
  if (dates.length === 1) return `Napi rendelés · ${dateWithDay(dates[0])}`;
  const first = dates[0];
  const last = dates[dates.length - 1];
  if (mondayOf(first) === mondayOf(last)) return `${isoWeekNumber(first)}. hét · ${dates.length} nap`;
  return `${dates.length} nap · ${formatDateRange(first, last)}`;
}

/** "1 / 3 · Napok" over a three-part bar; finished steps can be revisited. */
export function StepProgress({ step, onSelect }: { step: number; onSelect: (i: number) => void }) {
  return (
    <nav aria-label="Rendelés lépései">
      <p className="type-small text-muted" aria-live="polite">
        <b className="font-semibold text-ink">{step + 1}</b> / {STEPS.length} · {STEPS[step].label}
      </p>
      <ol className="mt-3 grid grid-cols-3 gap-1.5">
        {STEPS.map((s, i) => (
          <li key={s.label}>
            <button
              type="button"
              disabled={i > step}
              onClick={() => onSelect(i)}
              aria-current={i === step ? "step" : undefined}
              aria-label={`${i + 1}. ${s.label}`}
              className="group -my-3 block w-full py-5 disabled:cursor-default"
            >
              <span className="block h-[3px] w-full overflow-hidden rounded-full bg-sand-200">
                <span
                  className={cn(
                    "block h-full origin-left rounded-full bg-forest-800 transition-transform duration-300 ease-[var(--ease-out-soft)]",
                    i <= step ? "scale-x-100" : "scale-x-0",
                    i < step && "group-hover:bg-forest-600",
                  )}
                />
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** One day cell of the ordering calendar. */
export function DayCell({
  day,
  today,
  mealCount,
  chosen,
  onPress,
  ordered,
}: {
  day: OrderableDay;
  today: string;
  mealCount: number;
  chosen: boolean;
  onPress: () => void;
  /** Meals of the day already ordered; `full`: nothing more can be ordered for the day. */
  ordered?: { count: number; full: boolean };
}) {
  const full = day.status === "nyitott" && ordered?.full === true;
  const open = day.status === "nyitott" && !full;
  const isToday = day.date === today;
  const name = `${dayLabel(dayKeyOf(day.date))}, ${formatDateShort(day.date)}`;
  const state =
    day.status === "lezarult"
      ? "lezárult"
      : day.status === "kesobb"
        ? "még nem rendelhető"
        : day.status === "nincs_etrend"
          ? "nincs étrend"
          : full
            ? "már megrendelve – erre a napra nem adható le újabb rendelés"
            : chosen
              ? `${mealCount} étkezés kiválasztva, koppints a szerkesztéshez`
              : ordered?.count
                ? `${ordered.count} étkezés már megrendelve, a többi még rendelhető`
                : "nincs kiválasztva";
  const filled = open && chosen ? mealCount : 0;
  return (
    <button
      type="button"
      data-date={day.date}
      data-state={full ? "ordered" : open ? (chosen ? "chosen" : "open") : day.status}
      disabled={!open}
      onClick={onPress}
      data-haptic={open ? "select" : undefined}
      aria-label={`${name}${isToday ? " (ma)" : ""}: ${state}`}
      title={open ? `Rendelési határidő: ${deadlineText(day.date)}` : undefined}
      className={cn("group flex w-full flex-col items-center gap-[5px]", open && "press cursor-pointer")}
    >
      <span
        className={cn(
          "relative flex aspect-square w-full max-w-11 items-center justify-center rounded-full font-display text-[1.0625rem] font-medium tabular transition-[background-color,color,box-shadow] duration-200 ease-[var(--ease-out-soft)]",
          open && chosen && "animate-pop bg-forest-800 text-cream shadow-[0_8px_16px_-10px_rgb(26_73_63/0.8)]",
          open && !chosen && "bg-white text-ink shadow-[inset_0_0_0_1px_var(--color-sand-200)] group-hover:shadow-[inset_0_0_0_1px_var(--color-sand-300)]",
          open && !chosen && isToday && "shadow-[inset_0_0_0_1.5px_var(--color-brass)]",
          day.status === "lezarult" && "text-sand-300 line-through decoration-1",
          (day.status === "kesobb" || day.status === "nincs_etrend") && "text-sand-300",
          full && "bg-forest-50 text-forest-800/70 shadow-[inset_0_0_0_1px_var(--color-forest-800)]",
        )}
      >
        {dayOfMonth(day.date)}
        {full && (
          <span aria-hidden className="absolute -top-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-forest-800 text-cream" data-ordered-mark>
            <Check className="size-2.5" strokeWidth={3} />
          </span>
        )}
      </span>
      {/* One dot per meal of the day; filled ones are chosen, faint ones are already ordered. */}
      <span aria-hidden className={cn("flex h-1 gap-[2.5px]", !open && !full && "invisible")}>
        {MEAL_SLOTS.map((slot, i) => (
          <i
            key={slot.id}
            className={cn("size-1 rounded-full", full ? "bg-forest-800/35" : i < filled ? "animate-pop bg-forest-800" : "bg-sand-200")}
            style={i < filled ? { animationDelay: `${i * 40}ms` } : undefined}
          />
        ))}
      </span>
    </button>
  );
}

