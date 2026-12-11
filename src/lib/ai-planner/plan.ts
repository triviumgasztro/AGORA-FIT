/*
 * Self-service (MI) diet planning, part 2: choosing dishes and tuning grams (docs/4-szakasz-terv.md 4.3).
 *
 * Input: only dishes the server has already found safe and allowed for this guest (approved, active
 * recipes of the active MI catalogue, every ingredient with allergen data, no allergen / avoided
 * ingredient / diet-style conflict). The planner never invents a dish or an ingredient: it picks among
 * them, sets the portion factor and moves each ingredient's grams inside the recipe's own range.
 * Deterministic: the same input and seed always give the same plan.
 *
 * The result is checked by `validateDay`, which knows nothing of how it was made.
 */

import { addNutrition, nutritionOf, PORTION_FACTORS, ZERO, type Day, type Per100, type Slot } from "@/lib/diet-editor";
import { slotShares, TOLERANCE, type Targets } from "./targets";

export interface CandidateItem {
  recipeItemId: number;
  ingredientId: number;
  /** The recipe's base amount and its allowed range per base portion (g or ml). */
  base: number;
  min: number;
  max: number;
  per100: Per100;
}

export interface Candidate {
  recipeId: number;
  name: string;
  slot: Slot;
  items: CandidateItem[];
  /** Ingredient categories in the dish (for the liked-category preference). */
  categories: string[];
}

export interface PlanItem {
  recipeItemId: number;
  ingredientId: number;
  amount: number;
}

export interface PlanMeal {
  day: Day;
  slot: Slot;
  recipeId: number;
  name: string;
  portionFactor: number;
  items: PlanItem[];
}

export type MacroTargets = Pick<Targets, "kcal" | "protein" | "carbs" | "fat">;

/* ------------------------------------------------------------------ arithmetic */

const per100Of = (c: Candidate) => new Map(c.items.map((i) => [i.recipeItemId, i.per100]));

export function mealNutrition(c: Candidate, items: PlanItem[]): Per100 {
  const p = per100Of(c);
  return items.reduce((s, i) => addNutrition(s, nutritionOf(p.get(i.recipeItemId) ?? ZERO, i.amount)), ZERO);
}

const asMacros = (n: Per100): MacroTargets => ({ kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat });
const scaleTargets = (t: MacroTargets, f: number): MacroTargets => ({ kcal: t.kcal * f, protein: t.protein * f, carbs: t.carbs * f, fat: t.fat * f });

/** The allowed bounds of one ingredient at a portion factor (the database checks the same). */
export function boundsOf(i: CandidateItem, factor: number): [number, number] {
  return [i.min * factor, i.max * factor];
}

/** Grams to store: whole grams where the range allows, the exact bound otherwise (numeric(8,2)). */
function fit(x: number, lo: number, hi: number) {
  const r = Math.round(x);
  if (r >= lo && r <= hi) return r;
  const c = Math.min(hi, Math.max(lo, x));
  return Math.round(c * 100) / 100;
}

/** The recipe at a portion factor: every amount its base × factor (always inside the range). */
export function portionItems(c: Candidate, factor: number): PlanItem[] {
  return c.items.map((i) => {
    const [lo, hi] = boundsOf(i, factor);
    return { recipeItemId: i.recipeItemId, ingredientId: i.ingredientId, amount: fit(i.base * factor, lo, hi) };
  });
}

/* ------------------------------------------------------------------ tuning */

/** Each macro's weight is the inverse square of its tolerance: the tuner aims at what the check demands. */
const W = { kcal: 1 / 0.05 ** 2, protein: 1 / 0.1 ** 2, carbs: 1 / 0.15 ** 2, fat: 1 / 0.15 ** 2 };
const SHARE_WEIGHT = 15;

function errorOf(total: MacroTargets, target: MacroTargets) {
  const rel = (a: number, b: number) => (b > 0 ? (a - b) / b : 0);
  return (
    W.kcal * rel(total.kcal, target.kcal) ** 2 +
    W.protein * rel(total.protein, target.protein) ** 2 +
    W.carbs * rel(total.carbs, target.carbs) ** 2 +
    W.fat * rel(total.fat, target.fat) ** 2
  );
}

interface Tunable {
  c: Candidate;
  factor: number;
  items: PlanItem[];
  /** The meal's own share of the target (keeps the meals in proportion). */
  share: MacroTargets;
}

/**
 * Moves portion factors and grams (coordinate descent, whole grams, inside the ranges) so the meals
 * together come close to `target`, while each meal stays near its own share. `fixed` meals are
 * counted but not changed.
 */
export function tune(meals: Tunable[], target: MacroTargets, fixed: Per100 = ZERO): Tunable[] {
  const state = meals.map((m) => ({ ...m, items: m.items.map((i) => ({ ...i })) }));
  const totalOf = () => state.reduce((s, m) => addNutrition(s, mealNutrition(m.c, m.items)), fixed);
  const score = () =>
    errorOf(asMacros(totalOf()), target) + SHARE_WEIGHT * state.reduce((s, m) => s + ((mealNutrition(m.c, m.items).kcal - m.share.kcal) / Math.max(m.share.kcal, 1)) ** 2, 0);

  // 1) Portion factor per meal: the one whose energy is closest to the meal's share.
  for (const m of state) {
    let best = m.factor;
    let bestGap = Infinity;
    for (const f of PORTION_FACTORS) {
      const gap = Math.abs(mealNutrition(m.c, portionItems(m.c, f)).kcal - m.share.kcal);
      if (gap < bestGap - 1e-9) [best, bestGap] = [f, gap];
    }
    m.factor = best;
    m.items = portionItems(m.c, best);
  }

  // 2) Coordinate descent on grams, then on factors, with shrinking steps.
  let current = score();
  for (const step of [20, 10, 5, 2, 1]) {
    for (let round = 0; round < 60; round++) {
      let improved = false;
      for (const m of state) {
        const byId = new Map(m.c.items.map((i) => [i.recipeItemId, i]));
        for (const it of m.items) {
          const ci = byId.get(it.recipeItemId)!;
          const [lo, hi] = boundsOf(ci, m.factor);
          for (const dir of [1, -1]) {
            const before = it.amount;
            const next = fit(before + dir * step, lo, hi);
            if (next === before) continue;
            it.amount = next;
            const s = score();
            if (s < current - 1e-9) {
              current = s;
              improved = true;
            } else it.amount = before;
          }
        }
        // A neighbouring portion factor, keeping each amount's position inside its range.
        const idx = PORTION_FACTORS.indexOf(m.factor as (typeof PORTION_FACTORS)[number]);
        for (const j of [idx - 1, idx + 1]) {
          if (j < 0 || j >= PORTION_FACTORS.length) continue;
          const f = PORTION_FACTORS[j];
          const before = { factor: m.factor, items: m.items };
          m.items = m.items.map((it) => {
            const ci = byId.get(it.recipeItemId)!;
            const [lo, hi] = boundsOf(ci, f);
            return { ...it, amount: fit((it.amount / m.factor) * f, lo, hi) };
          });
          m.factor = f;
          const s = score();
          if (s < current - 1e-9) {
            current = s;
            improved = true;
            break;
          }
          m.factor = before.factor;
          m.items = before.items;
        }
      }
      if (!improved) break;
    }
  }
  return state;
}

/* ------------------------------------------------------------------ validation (independent) */

export interface DayCheck {
  ok: boolean;
  total: Per100;
  /** Hungarian, one per macro out of tolerance. */
  problems: string[];
}

const MACRO_LABEL = { kcal: "energia", protein: "fehérje", carbs: "szénhidrát", fat: "zsír" } as const;

/** Is every amount inside its recipe range at the meal's factor, and is the factor one on offer? */
export function mealWithinRules(c: Candidate, m: Pick<PlanMeal, "portionFactor" | "items" | "recipeId" | "slot">): string | null {
  if (m.recipeId !== c.recipeId) return "Más recept.";
  if (!(PORTION_FACTORS as readonly number[]).includes(m.portionFactor)) return "Nem választható adagméret.";
  const byId = new Map(c.items.map((i) => [i.recipeItemId, i]));
  if (m.items.length !== c.items.length) return "A recept összetevői hiányosak.";
  for (const it of m.items) {
    const ci = byId.get(it.recipeItemId);
    if (!ci || ci.ingredientId !== it.ingredientId) return "Ismeretlen összetevő.";
    const [lo, hi] = boundsOf(ci, m.portionFactor);
    if (!(it.amount > 0) || it.amount < lo - 1e-6 || it.amount > hi + 1e-6) return "Mennyiség a megengedett tartományon kívül.";
  }
  return null;
}

/** A day against the targets, with the tolerances of 4.3. */
export function checkDay(total: Per100, target: MacroTargets): DayCheck {
  const problems: string[] = [];
  for (const k of ["kcal", "protein", "carbs", "fat"] as const) {
    if (target[k] <= 0) continue;
    const dev = (total[k] - target[k]) / target[k];
    if (Math.abs(dev) > TOLERANCE[k] + 1e-9) {
      problems.push(`${MACRO_LABEL[k]} ${dev > 0 ? "+" : ""}${Math.round(dev * 100)}% (megengedett ±${Math.round(TOLERANCE[k] * 100)}%)`);
    }
  }
  return { ok: problems.length === 0, total, problems };
}

/** Checks a whole generated day from scratch: the rules of every meal, then the totals. */
export function validateDay(meals: PlanMeal[], pool: Map<number, Candidate>, target: MacroTargets): DayCheck {
  let total = ZERO;
  for (const m of meals) {
    const c = pool.get(m.recipeId);
    if (!c || c.slot !== m.slot) return { ok: false, total, problems: [`${m.name}: nem választható étel ehhez az étkezéshez.`] };
    const bad = mealWithinRules(c, m);
    if (bad) return { ok: false, total, problems: [`${m.name}: ${bad}`] };
    total = addNutrition(total, mealNutrition(c, m.items));
  }
  return checkDay(total, target);
}

/* ------------------------------------------------------------------ choosing */

/** mulberry32: a small, seeded generator – the same seed, the same plan. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedOf(...parts: (string | number)[]) {
  let h = 2166136261;
  for (const ch of parts.join("|")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface WeekContext {
  /** Uses of each recipe in the week so far. */
  uses: Map<number, number>;
  /** The previous day's recipe per meal (no same dish on two days in a row, where avoidable). */
  previous: Partial<Record<Slot, number>>;
}

export interface Preferences {
  likedCategories: string[];
}

/** How many times a dish may appear in a week: twice, more only if the meal has too few dishes. */
export const weeklyCap = (poolSize: number) => Math.max(2, Math.ceil(7 / Math.max(poolSize, 1)));

function pick(pool: Candidate[], slot: Slot, ctx: WeekContext, prefs: Preferences, random: () => number, exclude: Set<number>) {
  const cap = weeklyCap(pool.length);
  const scored = pool
    .filter((c) => !exclude.has(c.recipeId) || pool.every((x) => exclude.has(x.recipeId)))
    .map((c) => {
      const used = ctx.uses.get(c.recipeId) ?? 0;
      let s = random() * 3;
      if (used >= cap) s -= 100;
      s -= used * 4;
      if (ctx.previous[slot] === c.recipeId && pool.length > 1) s -= 50;
      if (liked(c, prefs)) s += 3;
      return { c, s };
    })
    .sort((a, b) => b.s - a.s || a.c.recipeId - b.c.recipeId);
  return scored[0]?.c ?? null;
}

const liked = (c: Candidate, prefs: Preferences) => prefs.likedCategories.length > 0 && c.categories.some((k) => prefs.likedCategories.includes(k));

export interface DayResult {
  ok: boolean;
  meals: PlanMeal[];
  check: DayCheck;
  /** Why no plan could be made (no dish for a meal, or the targets cannot be met). */
  reason: string | null;
}

/** At most this many dish combinations are looked at per day, and this many of the closest are tuned. */
const MAX_COMBOS = 600;
const TUNED = 24;

/**
 * The dishes a meal may get today, from the strictest variety rule to none: tier 0 – not over the
 * weekly cap and not yesterday's; 1 – not over the cap; 2 – anything but the excluded; 3 – anything.
 */
function allowedAt(tier: number, pool: Candidate[], slot: Slot, ctx: WeekContext, exclude: Set<number>) {
  const cap = weeklyCap(pool.length);
  const rules = [
    (c: Candidate) => (ctx.uses.get(c.recipeId) ?? 0) < cap && ctx.previous[slot] !== c.recipeId && !exclude.has(c.recipeId),
    (c: Candidate) => (ctx.uses.get(c.recipeId) ?? 0) < cap && !exclude.has(c.recipeId),
    (c: Candidate) => !exclude.has(c.recipeId),
    () => true,
  ];
  for (let k = tier; k < rules.length; k++) {
    const list = pool.filter(rules[k]);
    if (list.length) return list;
  }
  return pool;
}

const failedDay = (reason: string): DayResult => ({ ok: false, meals: [], check: { ok: false, total: ZERO, problems: [] }, reason });

/**
 * One day. Every allowed combination of dishes is estimated (portion scaled to the energy target),
 * the closest ones are tuned and checked independently. The strictest variety rule that still gives
 * a passing day wins; among passing days fewer repeats and liked categories count more than a closer
 * fit, and the seed only breaks ties (so "regenerate" can offer another good day). `avoid` lists
 * whole days (recipe ids joined by ",") not to offer again.
 */
export function planDay(
  day: Day,
  slots: Slot[],
  pools: Record<string, Candidate[]>,
  target: MacroTargets,
  ctx: WeekContext,
  prefs: Preferences,
  seed: number,
  exclude: Partial<Record<Slot, Set<number>>> = {},
  avoid: Set<string> = new Set(),
): DayResult {
  const shares = slotShares(slots);
  const empty = slots.find((s) => (pools[s] ?? []).length === 0);
  if (empty) return failedDay(`Nincs választható étel ehhez az étkezéshez: ${SLOT_NAME[empty]}.`);
  const poolMap = new Map(slots.flatMap((s) => pools[s]).map((c) => [c.recipeId, c]));
  const random = rng(seed);

  // Quick estimate: each dish scaled to its share of the energy, then the macro error.
  const estimate = (combo: Candidate[]) => {
    let sum = ZERO;
    combo.forEach((c, i) => {
      const n = mealNutrition(c, portionItems(c, 1));
      const f = n.kcal > 0 ? (target.kcal * shares[slots[i]]) / n.kcal : 1;
      sum = addNutrition(sum, { kcal: n.kcal * f, protein: n.protein * f, carbs: n.carbs * f, fat: n.fat * f });
    });
    return errorOf(asMacros(sum), target);
  };

  let closest: { meals: PlanMeal[]; check: DayCheck; error: number } | null = null;
  const tried = new Set<string>();
  let previousLists = "";
  for (let tier = 0; tier < 4; tier++) {
    const lists = slots.map((s) => allowedAt(tier, pools[s], s, ctx, exclude[s] ?? new Set()));
    const listsKey = lists.map((l) => l.map((c) => c.recipeId).join(",")).join("|");
    if (listsKey === previousLists) continue;
    previousLists = listsKey;
    // The combinations (cartesian product), sampled evenly when there are too many.
    const total = lists.reduce((n, l) => n * l.length, 1);
    const stride = total > MAX_COMBOS ? total / MAX_COMBOS : 1;
    const combos: Candidate[][] = [];
    for (let k = 0; k < Math.min(total, MAX_COMBOS); k++) {
      let idx = Math.floor(k * stride + (stride > 1 ? random() * stride : 0)) % total;
      const combo: Candidate[] = [];
      for (const l of lists) {
        combo.push(l[idx % l.length]);
        idx = Math.floor(idx / l.length);
      }
      const key = combo.map((c) => c.recipeId).join(",");
      if (!avoid.has(key) && !tried.has(key)) combos.push(combo);
    }
    const ranked = combos.map((c) => ({ c, e: estimate(c) })).sort((a, b) => a.e - b.e).slice(0, TUNED);

    let best: { meals: PlanMeal[]; check: DayCheck; score: number } | null = null;
    for (const { c: combo } of ranked) {
      tried.add(combo.map((c) => c.recipeId).join(","));
      const tuned = tune(
        combo.map((c, i) => ({ c, factor: 1, items: portionItems(c, 1), share: scaleTargets(target, shares[slots[i]]) })),
        target,
      );
      const meals: PlanMeal[] = tuned.map((m, i) => ({ day, slot: slots[i], recipeId: m.c.recipeId, name: m.c.name, portionFactor: m.factor, items: m.items }));
      const check = validateDay(meals, poolMap, target);
      const error = errorOf(asMacros(check.total), target);
      if (!closest || error < closest.error) closest = { meals, check, error };
      if (!check.ok) continue;
      const repeats = combo.reduce((s, c, i) => s + (ctx.uses.get(c.recipeId) ?? 0) + (ctx.previous[slots[i]] === c.recipeId ? 2 : 0), 0);
      const likes = combo.filter((c) => liked(c, prefs)).length;
      const score = repeats * 2 - likes + error * 0.2 + random() * 0.5;
      if (!best || score < best.score) best = { meals, check, score };
    }
    if (best) return { ok: true, meals: best.meals, check: best.check, reason: null };
  }
  if (!closest) return failedDay("Ehhez a naphoz nincs másik választható ételösszeállítás.");
  return {
    ok: false,
    meals: closest.meals,
    check: closest.check,
    reason: `A célértékeid a jelenlegi kínálatból nem érhetők el elég pontosan (${closest.check.problems.join(", ")}).`,
  };
}

const SLOT_NAME: Record<Slot, string> = { reggeli: "reggeli", tizorai: "tízórai", ebed: "ebéd", uzsonna: "uzsonna", vacsora: "vacsora" };

export interface WeekResult {
  ok: boolean;
  days: DayResult[];
  reason: string | null;
}

/** Seven days, Monday to Sunday, counting each dish's uses across the week. */
export function planWeek(days: readonly Day[], slots: Slot[], pools: Record<string, Candidate[]>, target: MacroTargets, prefs: Preferences, seed: number): WeekResult {
  const ctx: WeekContext = { uses: new Map(), previous: {} };
  const out: DayResult[] = [];
  for (const [i, day] of days.entries()) {
    const r = planDay(day, slots, pools, target, ctx, prefs, seed + i * 104729);
    out.push(r);
    for (const m of r.meals) {
      ctx.uses.set(m.recipeId, (ctx.uses.get(m.recipeId) ?? 0) + 1);
      ctx.previous[m.slot] = m.recipeId;
    }
  }
  const failed = out.find((d) => !d.ok);
  return { ok: !failed, days: out, reason: failed?.reason ?? null };
}

/**
 * One meal fitted into a day whose other meals stay as they are: the portion and grams that bring the
 * day closest to its targets (used for a swap and for regenerating one meal).
 */
export function fitMeal(c: Candidate, others: Per100, target: MacroTargets, share: MacroTargets): { portionFactor: number; items: PlanItem[] } {
  const [m] = tune([{ c, factor: 1, items: portionItems(c, 1), share }], target, others);
  return { portionFactor: m.factor, items: m.items };
}

/** A different dish for one meal: seeded, avoiding the current one and the week's overused dishes. */
export function pickReplacement(pool: Candidate[], slot: Slot, current: number | null, ctx: WeekContext, prefs: Preferences, seed: number) {
  return pick(pool, slot, ctx, prefs, rng(seed), new Set(current === null ? [] : [current]));
}
