import type { DayKey } from "@/lib/types";

/*
 * Calendar helpers. Business dates are plain "YYYY-MM-DD" strings in the
 * restaurant's time zone (Europe/Budapest), so they never shift with the
 * visitor's or the server's own time zone.
 */

export const BUSINESS_TIME_ZONE = "Europe/Budapest";

const isoInBudapest = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's date in Budapest as "YYYY-MM-DD". */
export function todayIso(now: Date | number): string {
  return isoInBudapest.format(now);
}

function toUtc(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

export function addDays(iso: string, days: number): string {
  const d = toUtc(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(toUtc(value).getTime()) && toUtc(value).toISOString().startsWith(value);
}

const DAY_KEYS: DayKey[] = ["vasarnap", "hetfo", "kedd", "szerda", "csutortok", "pentek", "szombat"];

export function dayKeyOf(iso: string): DayKey {
  return DAY_KEYS[toUtc(iso).getUTCDay()];
}

/** Monday of the week that contains the date. */
export function mondayOf(iso: string): string {
  const weekday = (toUtc(iso).getUTCDay() + 6) % 7; // Monday = 0
  return addDays(iso, -weekday);
}

/** ISO 8601 week number. */
export function isoWeekNumber(iso: string): number {
  const thursday = toUtc(addDays(mondayOf(iso), 3));
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return Math.floor((thursday.getTime() - yearStart) / 86_400_000 / 7) + 1;
}

/** Whole days from `fromIso` to `toIso` (negative if `toIso` is earlier). */
export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((toUtc(toIso).getTime() - toUtc(fromIso).getTime()) / 86_400_000);
}
