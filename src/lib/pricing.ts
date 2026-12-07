import {
  DELIVERY_FEE_PER_DROP,
  DISCOUNTS,
  MEAL_PRICES,
  PACKAGING_OPTIONS,
} from "@/data/ordering";
import { currentDiet } from "@/data/meal-plan";
import { dayKeyOf } from "@/lib/ordering/calendar";
import { MIN_ORDER_VALUE } from "@/lib/ordering/rules";
import type {
  DayKey,
  DeliveryFrequency,
  DiscountId,
  FulfilmentMode,
  Meal,
  MealSlot,
  OrderType,
  PackagingId,
} from "@/lib/types";

export interface OrderInput {
  /** Daily order (one date) or weekly order (days of one week). */
  orderType: OrderType;
  /** Meal dates, "YYYY-MM-DD". */
  dates: string[];
  slots: MealSlot[];
  mode: FulfilmentMode;
  frequency: DeliveryFrequency;
  packaging: PackagingId;
  /**
   * Exactly one discount can be applied – the type itself makes combining
   * discounts impossible (business rule: discounts cannot be combined).
   */
  discount: DiscountId;
  /**
   * Single meals taken out of the basket, as "YYYY-MM-DD|slot" keys. The
   * customer picks which prescribed meals to order; never what is in them.
   */
  excluded?: string[];
}

export function lineKey(date: string, slot: MealSlot): string {
  return `${date}|${slot}`;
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
}

export interface OrderQuote {
  lines: OrderLine[];
  mealCount: number;
  mealsSubtotal: number;
  packagingTotal: number;
  dropCount: number;
  deliveryTotal: number;
  /** The discount actually applied (may be "nincs" if the chosen one is not valid for this order). */
  appliedDiscount: DiscountId;
  discountRate: number;
  discountAmount: number;
  total: number;
  /** How much is missing to reach the minimum basket value (0 if reached). */
  minimumShortfall: number;
}

/** Number of deliveries / pickups for the selected days and frequency. */
export function countDrops(dayCount: number, frequency: DeliveryFrequency): number {
  if (dayCount === 0) return 0;
  switch (frequency) {
    case "naponta":
      return dayCount;
    case "ketnaponta":
      return Math.ceil(dayCount / 2);
    case "hetente_ketszer":
      return Math.min(2, dayCount);
  }
}

/** The prepaid discount belongs to weekly orders only; the referral discount to any order. */
export function isDiscountAllowed(discount: DiscountId, orderType: OrderType): boolean {
  return discount !== "elore_fizetett" || orderType === "heti";
}

/** Builds the basket from the customer's diet: one portion per selected date and slot. */
export function buildOrderLines(dates: string[], slots: MealSlot[], excluded: string[] = []): OrderLine[] {
  const skip = new Set(excluded);
  const sortedDates = [...dates].sort();
  const sortedSlots = (Object.keys(MEAL_PRICES) as MealSlot[]).filter((s) => slots.includes(s));
  return sortedDates.flatMap((date) => {
    const day = dayKeyOf(date);
    const plan = currentDiet.days.find((d) => d.day === day);
    return sortedSlots.filter((slot) => !skip.has(lineKey(date, slot))).map((slot) => ({
      date,
      day,
      slot,
      meal: plan?.meals.find((m) => m.slot === slot),
      quantity: 1,
      unitPrice: MEAL_PRICES[slot],
      lineTotal: MEAL_PRICES[slot],
    }));
  });
}

/**
 * Frontend price estimate. The binding price is always calculated again on the
 * server when ordering is connected to the backend.
 * Discounts apply to the meals subtotal only (not packaging or delivery).
 * The minimum basket value is measured on the meals subtotal before discount.
 */
export function quoteOrder(input: OrderInput): OrderQuote {
  const lines = buildOrderLines(input.dates, input.slots, input.excluded);
  const mealCount = lines.reduce((sum, l) => sum + l.quantity, 0);
  const mealsSubtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);

  const packaging = PACKAGING_OPTIONS.find((p) => p.id === input.packaging);
  const packagingTotal = (packaging?.pricePerMeal ?? 0) * mealCount;

  const frequency = input.orderType === "napi" ? "naponta" : input.frequency;
  // Deliveries only for days that still have at least one meal in the basket.
  const dropCount = countDrops(new Set(lines.map((l) => l.date)).size, frequency);
  const deliveryTotal = input.mode === "kiszallitas" ? dropCount * DELIVERY_FEE_PER_DROP : 0;

  const appliedDiscount = isDiscountAllowed(input.discount, input.orderType) ? input.discount : "nincs";
  const discountRate = DISCOUNTS.find((d) => d.id === appliedDiscount)?.rate ?? 0;
  const discountAmount = Math.round(mealsSubtotal * discountRate);

  return {
    lines,
    mealCount,
    mealsSubtotal,
    packagingTotal,
    dropCount,
    deliveryTotal,
    appliedDiscount,
    discountRate,
    discountAmount,
    total: mealsSubtotal + packagingTotal + deliveryTotal - discountAmount,
    minimumShortfall: Math.max(0, MIN_ORDER_VALUE - mealsSubtotal),
  };
}
