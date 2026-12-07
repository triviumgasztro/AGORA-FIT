import type { DietPlan } from "@/lib/types";
import { addDays, daysBetween, isoWeekNumber, mondayOf, todayIso } from "./calendar";

/*
 * Ordering business rules. Pure functions: the same code runs in the browser
 * (for display) and on the server (to re-check the order with server time).
 */

/** Orders must be placed at least this many calendar days before the meal date. */
export const ORDER_LEAD_DAYS = 2;

/** Minimum basket value (meals, before discount), HUF. */
export const MIN_ORDER_VALUE = 2000;

/** Time of day the ordering for a date closes on its deadline day (Budapest time). */
export const DEADLINE_TIME = "23:59";

/** How far ahead customers can order (decision D1: up to 4 weeks). */
export const ORDER_HORIZON_DAYS = 28;

/** The customer-facing rule, used wherever the deadline is explained. */
export const ORDER_DEADLINE_RULE =
  "Minden nap étkezéseit legkésőbb 2 nappal előtte, 23:59-ig rendelheted meg – a hétfőit szombatig, a keddit vasárnapig.";

/** Short form for compact places. */
export const ORDER_DEADLINE_SHORT = "a nap előtt 2 nappal, 23:59-ig (hétfőre szombatig)";

/** Last calendar day (Budapest time) on which the given meal date can be ordered. */
export function deadlineFor(mealIso: string): string {
  return addDays(mealIso, -ORDER_LEAD_DAYS);
}

/** Earliest meal date that can still be ordered today. */
export function firstOrderableDate(now: Date | number): string {
  return addDays(todayIso(now), ORDER_LEAD_DAYS);
}

export type DateStatus = "nyitott" | "lezarult" | "nincs_etrend" | "kesobb";

/** Whether a meal date can be ordered right now. Closes automatically after the deadline. */
export function dateStatus(mealIso: string, now: Date | number, diet: Pick<DietPlan, "validFrom" | "validTo">): DateStatus {
  if (todayIso(now) > deadlineFor(mealIso)) return "lezarult";
  if (daysBetween(todayIso(now), mealIso) > ORDER_HORIZON_DAYS) return "kesobb";
  if (mealIso < diet.validFrom || mealIso > diet.validTo) return "nincs_etrend";
  return "nyitott";
}

/** Days left until the deadline day (0 = the deadline is today, at 23:59). */
export function daysUntilDeadline(mealIso: string, now: Date | number): number {
  return daysBetween(todayIso(now), deadlineFor(mealIso));
}

export interface OrderableDay {
  date: string;
  deadline: string;
  status: DateStatus;
}

/** Meal dates from today up to the ordering horizon, with their status. */
export function upcomingDays(now: Date | number, diet: Pick<DietPlan, "validFrom" | "validTo">, count = 14): OrderableDay[] {
  const today = todayIso(now);
  return Array.from({ length: count }, (_, i) => {
    const date = addDays(today, i);
    return { date, deadline: deadlineFor(date), status: dateStatus(date, now, diet) };
  });
}

export interface OrderableWeek {
  id: string;
  weekNumber: number;
  from: string;
  to: string;
  days: OrderableDay[];
  openCount: number;
}

/** The current and the following weeks, with each day's status. Weeks with no orderable day are left out. */
export function upcomingWeeks(now: Date | number, diet: Pick<DietPlan, "validFrom" | "validTo">, count = 5): OrderableWeek[] {
  const firstMonday = mondayOf(firstOrderableDate(now));
  const weeks: OrderableWeek[] = [];
  for (let w = 0; w < count; w++) {
    const from = addDays(firstMonday, w * 7);
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(from, i);
      return { date, deadline: deadlineFor(date), status: dateStatus(date, now, diet) };
    });
    const openCount = days.filter((d) => d.status === "nyitott").length;
    if (openCount > 0) {
      weeks.push({ id: from, weekNumber: isoWeekNumber(from), from, to: addDays(from, 6), days, openCount });
    }
  }
  return weeks;
}
