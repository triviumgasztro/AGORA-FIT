import type { DayKey, MealSlot } from "@/lib/types";
import { dayKeyOf, mondayOf } from "./calendar";

/*
 * Discount engine. Pure functions, run on the server for the binding price and
 * in the browser for the preview. The base is always the meals' calculated
 * selling price – packaging and delivery are never discounted.
 */

export type DiscountRuleType = "elore_fizetett_heti" | "napi" | "edzoi_ajanlas" | "kupon";

export interface DiscountConditions {
  /** Minimum basket value (meals, before discount), HUF. */
  minBasket?: number;
  /** Prepaid weekly: only calendar weeks with at least this many ordered days. */
  minDaysPerWeek?: number;
  /** Daily: only days with at least this many meals. */
  minMealsPerDay?: number;
  /** Only these weekdays. */
  weekdays?: DayKey[];
  /** Only these meals. */
  slots?: MealSlot[];
}

export interface DiscountRule {
  id: string;
  type: DiscountRuleType;
  label: string;
  /** "szazalek": value is a rate (0.1 = 10%); "fix": value is HUF. */
  kind: "szazalek" | "fix";
  value: number;
  active: boolean;
  /** Validity window, "YYYY-MM-DD" (inclusive, Budapest time). */
  validFrom?: string;
  validTo?: string;
  conditions?: DiscountConditions;
  /** Coupon / referral code that unlocks the rule (case-insensitive). */
  code?: string;
  /** Rule types this rule may be combined with (only when stacking is enabled). */
  combinableWith?: DiscountRuleType[];
  /** Lower number wins a tie. */
  priority: number;
}

export interface DiscountSettings {
  /** Decision D8: off at launch. */
  stackingEnabled: boolean;
  /** Upper limit of all discounts together, as a share of the base (0.25 = 25%). */
  maxTotalRate: number;
  /** Decision D7: never sell below the ingredient cost. */
  floorAtIngredientCost: boolean;
}

/** One basket line as the engine needs it. */
export interface PricedLine {
  date: string;
  slot: MealSlot;
  /** Calculated selling price (gross), HUF. */
  price: number;
  /** Ingredient cost, HUF – null until ingredient prices are recorded. */
  ingredientCost: number | null;
}

export interface AppliedDiscount {
  ruleId: string;
  type: DiscountRuleType;
  label: string;
  kind: DiscountRule["kind"];
  value: number;
  /** Discount in HUF. */
  amount: number;
  /** Base it was calculated on (the eligible lines), HUF. */
  base: number;
}

export interface DiscountResult {
  applied: AppliedDiscount[];
  amount: number;
  /** Rules that were requested but are not applied, with the reason (for the checkout). */
  notApplied: { ruleId: string; label: string; reason: string }[];
}

function isValidOn(rule: DiscountRule, today: string): boolean {
  if (!rule.active) return false;
  if (rule.validFrom && today < rule.validFrom) return false;
  if (rule.validTo && today > rule.validTo) return false;
  return true;
}

/** The lines a rule applies to (empty if its conditions are not met). */
export function eligibleLines(rule: DiscountRule, lines: PricedLine[]): PricedLine[] {
  const c = rule.conditions ?? {};
  let result = lines;
  if (c.slots) result = result.filter((l) => c.slots!.includes(l.slot));
  if (c.weekdays) result = result.filter((l) => c.weekdays!.includes(dayKeyOf(l.date)));
  if (c.minMealsPerDay) {
    const perDay = new Map<string, number>();
    for (const l of lines) perDay.set(l.date, (perDay.get(l.date) ?? 0) + 1);
    result = result.filter((l) => (perDay.get(l.date) ?? 0) >= c.minMealsPerDay!);
  }
  if (c.minDaysPerWeek) {
    const daysPerWeek = new Map<string, Set<string>>();
    for (const l of lines) {
      const week = mondayOf(l.date);
      if (!daysPerWeek.has(week)) daysPerWeek.set(week, new Set());
      daysPerWeek.get(week)!.add(l.date);
    }
    result = result.filter((l) => (daysPerWeek.get(mondayOf(l.date))?.size ?? 0) >= c.minDaysPerWeek!);
  }
  if (c.minBasket && lines.reduce((s, l) => s + l.price, 0) < c.minBasket) return [];
  return result;
}

const sum = (lines: PricedLine[]) => lines.reduce((s, l) => s + l.price, 0);

function compatible(a: DiscountRule, b: DiscountRule): boolean {
  return (a.combinableWith ?? []).includes(b.type) && (b.combinableWith ?? []).includes(a.type);
}

/** Applies the rules in order: percentages first, fixed amounts last, on what is left of each line. */
function applyInOrder(rules: DiscountRule[], lines: PricedLine[], settings: DiscountSettings): AppliedDiscount[] {
  const base = sum(lines);
  const remaining = new Map(lines.map((l, i) => [i, l.price]));
  const floor = settings.floorAtIngredientCost ? lines.reduce((s, l) => s + (l.ingredientCost ?? 0), 0) : 0;
  // Never more than the cap, and never below the ingredient cost (D7) or 0.
  let budget = Math.max(0, Math.min(Math.round(base * settings.maxTotalRate), base - floor));

  const ordered = [...rules].sort((a, b) => (a.kind === b.kind ? a.priority - b.priority : a.kind === "szazalek" ? -1 : 1));
  const applied: AppliedDiscount[] = [];
  for (const rule of ordered) {
    const eligible = new Set(eligibleLines(rule, lines));
    const idx = lines.map((l, i) => (eligible.has(l) ? i : -1)).filter((i) => i >= 0);
    const eligibleRemaining = idx.reduce((s, i) => s + remaining.get(i)!, 0);
    if (eligibleRemaining <= 0) continue;
    const raw = rule.kind === "szazalek" ? eligibleRemaining * rule.value : Math.min(rule.value, eligibleRemaining);
    const amount = Math.min(Math.round(raw), budget);
    if (amount <= 0) continue;
    for (const i of idx) remaining.set(i, remaining.get(i)! - (amount * remaining.get(i)!) / eligibleRemaining);
    budget -= amount;
    applied.push({
      ruleId: rule.id,
      type: rule.type,
      label: rule.label,
      kind: rule.kind,
      value: rule.value,
      amount,
      base: sum(idx.map((i) => lines[i])),
    });
  }
  return applied;
}

/**
 * Picks and applies the discounts for an order.
 * - `requested`: rule ids the customer asked for (e.g. prepaid weekly).
 * - `codes`: entered referral / coupon codes.
 * Automatic rules (no code, not requestable) apply on their own when active.
 * Without stacking, the single best discount for the customer is applied.
 */
export function calculateDiscounts({
  lines,
  rules,
  settings,
  requested = [],
  codes = [],
  today,
}: {
  lines: PricedLine[];
  rules: DiscountRule[];
  settings: DiscountSettings;
  requested?: string[];
  codes?: string[];
  today: string;
}): DiscountResult {
  const normalizedCodes = codes.map((c) => c.trim().toUpperCase()).filter(Boolean);
  const notApplied: DiscountResult["notApplied"] = [];

  const candidates = rules.filter((rule) => {
    const asked =
      requested.includes(rule.id) ||
      (rule.code !== undefined && normalizedCodes.includes(rule.code.toUpperCase())) ||
      (rule.type === "napi" && rule.code === undefined);
    if (!asked) return false;
    if (!isValidOn(rule, today)) {
      notApplied.push({ ruleId: rule.id, label: rule.label, reason: "Ez a kedvezmény most nem érvényes." });
      return false;
    }
    if (eligibleLines(rule, lines).length === 0) {
      if (requested.includes(rule.id) || rule.code !== undefined) {
        notApplied.push({ ruleId: rule.id, label: rule.label, reason: "A rendelés nem felel meg a kedvezmény feltételeinek." });
      }
      return false;
    }
    return true;
  });

  // Standalone value of each candidate, best first (ties: lower priority number).
  const ranked = candidates
    .map((rule) => ({ rule, amount: applyInOrder([rule], lines, settings)[0]?.amount ?? 0 }))
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.rule.priority - b.rule.priority);

  const chosen: DiscountRule[] = [];
  for (const { rule } of ranked) {
    if (chosen.length === 0) chosen.push(rule);
    else if (settings.stackingEnabled && chosen.every((c) => compatible(c, rule))) chosen.push(rule);
    else notApplied.push({ ruleId: rule.id, label: rule.label, reason: "Nem vonható össze a már alkalmazott kedvezménnyel." });
  }

  const applied = applyInOrder(chosen, lines, settings);
  return { applied, amount: applied.reduce((s, a) => s + a.amount, 0), notApplied };
}
