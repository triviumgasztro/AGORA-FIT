import type { DeliveryFrequency, FulfilmentMode, MealSlot, PackagingId } from "@/lib/types";
import { addDays, isIsoDate } from "./calendar";
import { countAllDrops } from "./drops";
import { calculateDiscounts, type AppliedDiscount, type DiscountResult, type DiscountRule, type DiscountSettings } from "./discounts";
import { ORDER_HORIZON_DAYS, ORDER_LEAD_DAYS } from "./rules";

/*
 * Ordering from the database (stage 4d). Pure functions shared by the browser (preview) and the
 * server (the binding price): the same rules, the server's prices. The browser never sends a price –
 * only which meal it wants (date, meal, from the plan or the menu, which dish).
 */

export const SLOT_ORDER: MealSlot[] = ["reggeli", "tizorai", "ebed", "uzsonna", "vacsora"];

export type OrderSource = "terv" | "etlap";

/** What the guest picks for one meal of one day. One meal – one dish. */
export interface LiveChoice {
  date: string;
  slot: MealSlot;
  source: OrderSource;
  /** The menu dish; for the plan the meal is given by the diet (its recipe, if any, is filled in by the server). */
  recipeId: number | null;
}

/** One basket line, priced by the server's data. */
export interface PricedLine {
  date: string;
  slot: MealSlot;
  source: OrderSource;
  recipeId: number | null;
  name: string;
  unitPrice: number;
  ingredientCost: number | null;
}

/** The parts of the active pricing version the basket needs. */
export interface LivePricing {
  id: number;
  packagingPerMeal: Record<PackagingId, number>;
  deliveryFeePerDrop: number;
  minOrderValue: number;
}

export interface LiveQuote {
  lines: PricedLine[];
  mealCount: number;
  dayCount: number;
  mealsSubtotal: number;
  packagingTotal: number;
  dropCount: number;
  deliveryTotal: number;
  discounts: AppliedDiscount[];
  notApplied: DiscountResult["notApplied"];
  discountAmount: number;
  total: number;
  /** How much is missing to reach the minimum basket value (0 if reached). */
  minimumShortfall: number;
}

/** The diet in force on a day (approved diets do not overlap; if they ever did, the earlier one wins). */
export const dietOn = <D extends { validFrom: string; validTo: string }>(diets: D[], date: string): D | null =>
  diets.find((d) => date >= d.validFrom && date <= d.validTo) ?? null;

/**
 * How much of a day is ordered already (any order): the meals ordered, and `full` – every meal that could be ordered
 * that day is ordered, so no further order can be placed for it.
 */
export function orderedDay(date: string, taken: ReadonlySet<string>, canOrder: (slot: MealSlot) => boolean) {
  const has = (slot: MealSlot) => taken.has(`${date}|${slot}`);
  const count = SLOT_ORDER.filter(has).length;
  return { count, full: count > 0 && SLOT_ORDER.every((slot) => has(slot) || !canOrder(slot)) };
}

export const choiceKey = (c: { date: string; slot: MealSlot }) => `${c.date}|${c.slot}`;

export const sortLines = <T extends { date: string; slot: MealSlot }>(lines: T[]): T[] =>
  [...lines].sort((a, b) => a.date.localeCompare(b.date) || SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));

/** The first and last meal dates that can be ordered today (2 calendar days ahead, 4 weeks at most). */
export function orderWindow(today: string) {
  return { first: addDays(today, ORDER_LEAD_DAYS), last: addDays(today, ORDER_HORIZON_DAYS) };
}

/**
 * Checks the shape of the guest's picks: real dates inside the ordering window, known meals,
 * one dish per meal. Returns Hungarian messages, empty when fine.
 */
export function checkChoices(choices: LiveChoice[], today: string): string[] {
  if (choices.length === 0) return ["A kosár üres: válassz ki legalább egy étkezést."];
  const { first, last } = orderWindow(today);
  const errors = new Set<string>();
  const seen = new Set<string>();
  for (const c of choices) {
    if (!isIsoDate(c.date) || !SLOT_ORDER.includes(c.slot) || (c.source !== "terv" && c.source !== "etlap")) {
      errors.add("Hibás rendelési adatok.");
      continue;
    }
    if (c.source === "etlap" && !(Number.isInteger(c.recipeId) && (c.recipeId as number) > 0)) errors.add("Hibás rendelési adatok.");
    if (c.date < first) errors.add("A kiválasztott napok közül van, amelyikre már lejárt a rendelési határidő (2 nappal előtte, 23:59).");
    if (c.date > last) errors.add("Legfeljebb 4 hétre előre lehet rendelni.");
    const key = choiceKey(c);
    if (seen.has(key)) errors.add("Egy étkezéshez egy étel tartozhat.");
    seen.add(key);
  }
  return [...errors];
}

/**
 * Price of an order: the meals' selling prices (the discount base), packaging, delivery and the
 * discount. Discounts apply to the meals only; the minimum is measured on the meals before discount.
 */
export function quoteLive(input: {
  lines: PricedLine[];
  mode: FulfilmentMode;
  frequency: DeliveryFrequency;
  packaging: PackagingId;
  pricing: LivePricing;
  rules: DiscountRule[];
  settings: DiscountSettings;
  requested: string[];
  codes: string[];
  today: string;
}): LiveQuote {
  const lines = sortLines(input.lines);
  const dates = [...new Set(lines.map((l) => l.date))];
  const mealCount = lines.length;
  const mealsSubtotal = lines.reduce((s, l) => s + l.unitPrice, 0);
  const packagingTotal = (input.pricing.packagingPerMeal[input.packaging] ?? 0) * mealCount;
  const frequency = dates.length <= 1 ? "naponta" : input.frequency;
  const dropCount = countAllDrops(dates, frequency);
  const deliveryTotal = input.mode === "kiszallitas" ? dropCount * input.pricing.deliveryFeePerDrop : 0;
  const result = calculateDiscounts({
    lines: lines.map((l) => ({ date: l.date, slot: l.slot, price: l.unitPrice, ingredientCost: l.ingredientCost })),
    rules: input.rules,
    settings: input.settings,
    requested: input.requested,
    codes: input.codes,
    today: input.today,
  });
  return {
    lines,
    mealCount,
    dayCount: dates.length,
    mealsSubtotal,
    packagingTotal,
    dropCount,
    deliveryTotal,
    discounts: result.applied,
    notApplied: result.notApplied,
    discountAmount: result.amount,
    total: mealsSubtotal + packagingTotal + deliveryTotal - result.amount,
    minimumShortfall: Math.max(0, input.pricing.minOrderValue - mealsSubtotal),
  };
}
