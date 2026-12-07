import type { DiscountRule, DiscountSettings } from "@/lib/ordering/discounts";

/*
 * Discount configuration. Today a file; with the database it becomes the
 * admin-managed `discount_rules` / `discount_settings` tables, with the same
 * shape (see docs/rendeles-arazas-kedvezmeny-terv.md).
 */

/** Weekly prepayment: 10% on the calendar weeks with at least 5 ordered days. */
export const PREPAID_WEEKLY_RULE: DiscountRule = {
  id: "elore_fizetett",
  type: "elore_fizetett_heti",
  label: "Előre fizetett heti rendelés",
  kind: "szazalek",
  value: 0.1,
  active: true,
  priority: 10,
  conditions: { minDaysPerWeek: 5 },
};

/** Personal trainer referral code: 10% on the whole order. */
export const TRAINER_REFERRAL_RULE: DiscountRule = {
  id: "edzoi_ajanlas",
  type: "edzoi_ajanlas",
  label: "Személyi edzői ajánlás",
  kind: "szazalek",
  value: 0.1,
  active: true,
  priority: 20,
};

export const DISCOUNT_RULES: DiscountRule[] = [
  PREPAID_WEEKLY_RULE,
  TRAINER_REFERRAL_RULE,
  // Decision D5: no automatic daily discount at launch. Coupons come with the admin.
];

/**
 * Decision D8: no combining at launch; later at most 25% in total.
 * Decision D7: never below the ingredient cost (once ingredient prices exist).
 */
export const DISCOUNT_SETTINGS: DiscountSettings = {
  stackingEnabled: false,
  maxTotalRate: 0.25,
  floorAtIngredientCost: true,
};
