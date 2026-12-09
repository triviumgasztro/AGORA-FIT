import type { DeliveryFrequency } from "@/lib/types";
import { mondayOf } from "./calendar";

/** Number of deliveries / pickups for the ordered days of one calendar week and the frequency. */
export function countDrops(dayCount: number, frequency: DeliveryFrequency): number {
  if (dayCount === 0) return 0;
  switch (frequency) {
    case "naponta":
      return dayCount;
    case "ketnaponta":
      return Math.ceil(dayCount / 2);
    case "hetente_ketszer":
      // Twice for every calendar week (at most one drop per ordered day).
      return Math.min(2, dayCount);
  }
}

/** Deliveries: per calendar week, so a multi-week order is not squeezed into two drops. */
export function countAllDrops(dates: string[], frequency: DeliveryFrequency): number {
  const perWeek = new Map<string, number>();
  for (const d of new Set(dates)) perWeek.set(mondayOf(d), (perWeek.get(mondayOf(d)) ?? 0) + 1);
  return [...perWeek.values()].reduce((sum, n) => sum + countDrops(n, frequency), 0);
}
