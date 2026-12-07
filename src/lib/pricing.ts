import {
  DELIVERY_FEE_PER_DROP,
  DISCOUNTS,
  MEAL_PRICES,
  PACKAGING_OPTIONS,
} from "@/data/ordering";
import type {
  DayKey,
  DeliveryFrequency,
  DiscountId,
  FulfilmentMode,
  MealSlot,
  PackagingId,
} from "@/lib/types";

export interface OrderInput {
  days: DayKey[];
  slots: MealSlot[];
  mode: FulfilmentMode;
  frequency: DeliveryFrequency;
  packaging: PackagingId;
  /**
   * Exactly one discount can be applied – the type itself makes combining
   * discounts impossible (business rule: discounts cannot be combined).
   */
  discount: DiscountId;
}

export interface OrderQuote {
  mealCount: number;
  mealsSubtotal: number;
  packagingTotal: number;
  dropCount: number;
  deliveryTotal: number;
  discountRate: number;
  discountAmount: number;
  total: number;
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

/**
 * Frontend price estimate. The binding price is always calculated again on the
 * server when ordering is connected to the backend.
 * Discounts apply to the meals subtotal only (not packaging or delivery).
 */
export function quoteOrder(input: OrderInput): OrderQuote {
  const perDay = input.slots.reduce((sum, slot) => sum + MEAL_PRICES[slot], 0);
  const mealCount = input.days.length * input.slots.length;
  const mealsSubtotal = perDay * input.days.length;

  const packaging = PACKAGING_OPTIONS.find((p) => p.id === input.packaging);
  const packagingTotal = (packaging?.pricePerMeal ?? 0) * mealCount;

  const dropCount = countDrops(input.days.length, input.frequency);
  const deliveryTotal = input.mode === "kiszallitas" ? dropCount * DELIVERY_FEE_PER_DROP : 0;

  const discountRate = DISCOUNTS.find((d) => d.id === input.discount)?.rate ?? 0;
  const discountAmount = Math.round(mealsSubtotal * discountRate);

  return {
    mealCount,
    mealsSubtotal,
    packagingTotal,
    dropCount,
    deliveryTotal,
    discountRate,
    discountAmount,
    total: mealsSubtotal + packagingTotal + deliveryTotal - discountAmount,
  };
}
