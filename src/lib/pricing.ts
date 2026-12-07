import {
  DELIVERY_FEE_PER_DROP,
  MEAL_PRICES,
  PACKAGING_OPTIONS,
} from "@/data/ordering";
import { DISCOUNT_RULES, DISCOUNT_SETTINGS } from "@/data/discounts";
import { currentDiet } from "@/data/meal-plan";
import { dayKeyOf, mondayOf } from "@/lib/ordering/calendar";
import { calculateDiscounts, type AppliedDiscount, type DiscountResult } from "@/lib/ordering/discounts";
import { MIN_ORDER_VALUE } from "@/lib/ordering/rules";
import type {
  DayKey,
  DeliveryFrequency,
  DiscountId,
  FulfilmentMode,
  Meal,
  MealSlot,
  PackagingId,
} from "@/lib/types";

/** One meal of one day – the unit the customer orders. */
export interface OrderItem {
  date: string;
  slot: MealSlot;
}

export interface OrderInput {
  /**
   * Any meals of any open days within the ordering horizon – a single meal,
   * a few days or several weeks. The foods and quantities come from the diet.
   */
  items: OrderItem[];
  mode: FulfilmentMode;
  frequency: DeliveryFrequency;
  packaging: PackagingId;
  /** The discount the customer asked for (at launch only one can apply, decision D8). */
  discount: DiscountId;
  /** Referral or coupon code, if entered. */
  code?: string;
}

/** One basket line: one portion of the prescribed meal for a date and slot. */
export interface OrderLine {
  date: string;
  day: DayKey;
  slot: MealSlot;
  /** The meal exactly as prescribed in the diet (foods and quantities unchanged). */
  meal: Meal | undefined;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  /** Ingredient cost – null until ingredient prices are recorded (decision D4). */
  ingredientCost: number | null;
}

export interface OrderQuote {
  lines: OrderLine[];
  mealCount: number;
  dayCount: number;
  mealsSubtotal: number;
  packagingTotal: number;
  dropCount: number;
  deliveryTotal: number;
  discounts: AppliedDiscount[];
  notAppliedDiscounts: DiscountResult["notApplied"];
  /** The first applied discount (at launch there is at most one). */
  appliedDiscount: DiscountId;
  /** Effective discount rate on the meals subtotal. */
  discountRate: number;
  discountAmount: number;
  total: number;
  /** How much is missing to reach the minimum basket value (0 if reached). */
  minimumShortfall: number;
}

export function lineKey(date: string, slot: MealSlot): string {
  return `${date}|${slot}`;
}

const SLOT_ORDER = Object.keys(MEAL_PRICES) as MealSlot[];

/** Number of deliveries / pickups for the ordered days and frequency. */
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

/**
 * Selling price of a meal. Today the sample price per meal type; with
 * ingredient prices it becomes the calculated price (see the plan, section 2).
 */
export function mealPrice(slot: MealSlot): number {
  return MEAL_PRICES[slot];
}

/** Builds the basket from the customer's diet: one portion per item, sorted by date and meal. */
export function buildOrderLines(items: OrderItem[]): OrderLine[] {
  const unique = new Map(items.map((i) => [lineKey(i.date, i.slot), i]));
  return [...unique.values()]
    .sort((a, b) => a.date.localeCompare(b.date) || SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot))
    .map(({ date, slot }) => {
      const day = dayKeyOf(date);
      const plan = currentDiet.days.find((d) => d.day === day);
      const price = mealPrice(slot);
      return {
        date,
        day,
        slot,
        meal: plan?.meals.find((m) => m.slot === slot),
        quantity: 1,
        unitPrice: price,
        lineTotal: price,
        ingredientCost: null,
      };
    });
}

/** Deliveries: per calendar week, so a multi-week order is not squeezed into two drops. */
function countAllDrops(dates: string[], frequency: DeliveryFrequency): number {
  const perWeek = new Map<string, number>();
  for (const d of dates) perWeek.set(mondayOf(d), (perWeek.get(mondayOf(d)) ?? 0) + 1);
  return [...perWeek.values()].reduce((sum, n) => sum + countDrops(n, frequency), 0);
}

/**
 * Price of an order. The binding price is always calculated on the server.
 * Discounts apply to the meals' selling price only (not packaging or delivery);
 * the minimum basket value is measured on the meals before discount.
 */
export function quoteOrder(input: OrderInput, today: string): OrderQuote {
  const lines = buildOrderLines(input.items);
  const dates = [...new Set(lines.map((l) => l.date))];
  const mealCount = lines.reduce((sum, l) => sum + l.quantity, 0);
  const mealsSubtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);

  const packaging = PACKAGING_OPTIONS.find((p) => p.id === input.packaging);
  const packagingTotal = (packaging?.pricePerMeal ?? 0) * mealCount;

  const frequency = dates.length <= 1 ? "naponta" : input.frequency;
  const dropCount = countAllDrops(dates, frequency);
  const deliveryTotal = input.mode === "kiszallitas" ? dropCount * DELIVERY_FEE_PER_DROP : 0;

  const result = calculateDiscounts({
    lines: lines.map((l) => ({ date: l.date, slot: l.slot, price: l.lineTotal, ingredientCost: l.ingredientCost })),
    rules: DISCOUNT_RULES,
    settings: DISCOUNT_SETTINGS,
    // Prepaid weekly and trainer referral are asked for by the customer. Referral codes are not in a
    // table yet (that comes with the database): the code's format is checked in validateOrder.
    requested: input.discount === "nincs" ? [] : [input.discount],
    codes: input.code ? [input.code] : [],
    today,
  });
  const discountAmount = result.amount;
  const first = result.applied[0]?.ruleId;

  return {
    lines,
    mealCount,
    dayCount: dates.length,
    mealsSubtotal,
    packagingTotal,
    dropCount,
    deliveryTotal,
    discounts: result.applied,
    notAppliedDiscounts: result.notApplied,
    appliedDiscount: first === "elore_fizetett" || first === "edzoi_ajanlas" ? first : "nincs",
    discountRate: mealsSubtotal > 0 ? discountAmount / mealsSubtotal : 0,
    discountAmount,
    total: mealsSubtotal + packagingTotal + deliveryTotal - discountAmount,
    minimumShortfall: Math.max(0, MIN_ORDER_VALUE - mealsSubtotal),
  };
}
