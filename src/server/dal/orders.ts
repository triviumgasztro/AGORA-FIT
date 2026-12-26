import { and, asc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { asSystem, withContext, type Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import type { Allergen } from "@/server/db/schema";
import { contextOf, type AuthUser } from "@/server/auth/core";
import { priceMeal, type PricingParameters } from "@/lib/ordering/ingredient-pricing";
import {
  checkChoices,
  choiceKey,
  dietOn,
  orderWindow,
  quoteLive,
  SLOT_ORDER,
  sortLines,
  type LiveChoice,
  type LivePricing,
  type LiveQuote,
  type OrderSource,
  type PricedLine,
} from "@/lib/ordering/live";
import type { DiscountRule, DiscountSettings } from "@/lib/ordering/discounts";
import { dayKeyOf, todayIso } from "@/lib/ordering/calendar";
import { DEFAULT_TOWN, validateDeliveryPreferences } from "@/lib/delivery-rules";
import { formatFt } from "@/lib/format";
import { ONLINE_PREPAYMENT_AVAILABLE, PREPAID_UNAVAILABLE } from "@/lib/ordering/prepayment";
import { DELIVERY_FREQUENCIES, DELIVERY_TIME_SLOTS, PACKAGING_OPTIONS, PICKUP_TIME_SLOTS } from "@/data/ordering";
import type { DayKey, DeliveryFrequency, DeliveryPreferences, FulfilmentMode, MealSlot, PackagingId } from "@/lib/types";
import { AI_AUTHOR } from "@/lib/ai-planner/labels";
import { assertRole } from "./access";
import { guestFacts, mealSafety } from "./meal-safety";

/*
 * Stage 4d: the guest orders from their approved diet and from the menu (docs/4-szakasz-terv.md 3.6, 3.7).
 *
 * Two independent locks, as everywhere:
 *  1. here: the guest's own data is read in their database context; every pick is checked against the
 *     diet or the menu, the allergy rules, the ordering window and the minimum; the prices, discounts and
 *     coupons come from the database only – the browser sends what it wants, never a price;
 *  2. the database (drizzle/0003, drizzle/0005) checks the same once more when the order is written.
 *
 * The prices and the coupon codes are not readable in the guest's database context (purchase prices,
 * labour, codes), so they are read in a short, read-only system transaction and never leave the server –
 * only the resulting prices and the discounts' labels do.
 */

export type DiscountChoice = "nincs" | "elore_fizetett" | "edzoi_ajanlas" | "kupon";

export interface OrderAddress {
  postalCode: string;
  city: string;
  street: string;
  note: string;
}

export interface OrderRequest {
  choices: LiveChoice[];
  mode: FulfilmentMode;
  frequency: DeliveryFrequency;
  packaging: PackagingId;
  timeSlotId: string;
  address: OrderAddress;
  discount: DiscountChoice;
  /** The trainer's referral code or a coupon code, for the chosen discount. */
  code: string;
}

export interface PlaceRequest extends OrderRequest {
  /** The guest accepted the risk notice with this id (shown on the review step). */
  riskNoticeId: number;
  acceptRisk: boolean;
  /** The separate confirmation of a guest with a severe allergy. */
  acceptSevere: boolean;
  /** The total the guest saw; if the server's differs, nothing is recorded and the guest is told. */
  expectedTotal: number;
}

export interface DishItem {
  ingredientId: number;
  slug: string;
  name: string;
  unit: "g" | "ml";
  amount: number;
  pieces: number | null;
  preparation: string | null;
  per100: { kcal: number; protein: number; carbs: number; fat: number };
  pieceWeight: number | null;
  allergens: Allergen[] | null;
}

export interface Dish {
  source: OrderSource;
  recipeId: number | null;
  slot: MealSlot;
  name: string;
  description: string;
  items: DishItem[];
  /** Allergens it contains as an ingredient. */
  allergens: Allergen[];
  /** An ingredient's allergen data is not filled in. */
  allergenDataMissing: boolean;
  /** Recorded cross-contact entries ("nyomokban tartalmazhat"): the recipe's and its ingredients' own. */
  mayContain: Allergen[];
  /** No recipe behind it: its kitchen-process cross-contact was never assessed (said to every guest). */
  crossContactUnassessed: boolean;
  /** Gross selling price, HUF; null when it cannot be priced now (see priceIssue). */
  price: number | null;
  priceIssue: string | null;
  /** Why the guest may not order it (allergy rules); null = allowed. */
  blocked: string | null;
  warnings: string[];
  /** A diet meal whose recipe was withdrawn or changed since (0018): not orderable until the diet is updated. */
  unavailable: string | null;
}

/** One approved diet of the guest, with its meals by weekday. */
export interface OrderDiet {
  id: number;
  title: string;
  trainerName: string;
  validFrom: string;
  validTo: string;
  meals: Partial<Record<DayKey, Partial<Record<MealSlot, Dish>>>>;
}

export interface OrderContext {
  today: string;
  window: { first: string; last: string };
  /** The first approved diet in the window (kept for the screens that show one). */
  diet: OrderDiet | null;
  /** Every approved diet overlapping the window, in date order (0020: consecutive diets can be ordered together). */
  diets: OrderDiet[];
  menu: Record<MealSlot, Dish[]>;
  /** Meals already ordered (date|slot): one meal, one dish – also across orders. */
  taken: string[];
  delivery: DeliveryPreferences;
  pricing: LivePricing & { mode: "mintaar" | "alapanyag" };
  /** Set when ordering is not possible now (no active pricing, …). */
  blockedReason: string | null;
  /** Public discount rules for the browser's preview (no codes, no coupons). */
  rules: DiscountRule[];
  settings: DiscountSettings;
  /** The guest is linked to a trainer: the referral discount can be asked for with the trainer's code. */
  trainerLinked: boolean;
  riskNotice: { id: number; version: string; text: string; severeText: string } | null;
  allergies: { allergen: Allergen; severity: "intolerancia" | "allergia" | "sulyos" }[];
  dislikes: string[];
}

export interface QuoteResult {
  ok: boolean;
  errors: string[];
  quote: LiveQuote | null;
  /** Which discount was asked for but not applied, and why. */
  discountNote: string | null;
  checkedAt: string;
}

export type PlaceResult = { ok: true; number: string; total: number } | { ok: false; errors: string[]; quote: LiveQuote | null };

/* ================================================================== prices (system, read-only) */

type DbRule = typeof t.discountRules.$inferSelect;
type Version = typeof t.pricingSettings.$inferSelect;

export interface PricingData {
  version: Version | null;
  ingredients: Map<number, { purchasePricePerKg: number | null; yieldFactor: number; name: string; slug: string }>;
  rules: DbRule[];
  settings: DiscountSettings;
  /** Uses of each coded rule on orders that are not cancelled: in total and by this guest. */
  uses: Map<number, { total: number; mine: number }>;
}

export function loadPricingData(db: Database, customerId: number): Promise<PricingData> {
  return asSystem(db, async (tx) => {
    const [version] = await tx.select().from(t.pricingSettings).where(eq(t.pricingSettings.active, true)).limit(1);
    const ingredients = await tx
      .select({
        id: t.ingredients.id,
        purchasePricePerKg: t.ingredients.purchasePricePerKg,
        yieldFactor: t.ingredients.yieldFactor,
        name: t.ingredients.name,
        slug: t.ingredients.slug,
      })
      .from(t.ingredients);
    const rules = await tx.select().from(t.discountRules).where(and(eq(t.discountRules.active, true), eq(t.discountRules.scope, "etel")));
    const [s] = await tx.select().from(t.discountSettings).where(eq(t.discountSettings.id, 1));
    const uses = (
      await tx.execute(sql`
        select d.rule_id as "ruleId", count(*)::int as total, count(*) filter (where d.customer_id = ${customerId})::int as mine
        from discount_redemptions d join orders o on o.id = d.order_id
        where o.status <> 'lemondva' group by d.rule_id`)
    ).rows as { ruleId: number; total: number; mine: number }[];
    return {
      uses: new Map(uses.map((u) => [u.ruleId, { total: u.total, mine: u.mine }])),
      version: version ?? null,
      ingredients: new Map(ingredients.map(({ id, ...rest }) => [id, rest])),
      rules,
      settings: s
        ? { stackingEnabled: s.stackingEnabled, maxTotalRate: s.maxTotalRate, floorAtIngredientCost: s.floorAtIngredientCost }
        : { stackingEnabled: false, maxTotalRate: 0.25, floorAtIngredientCost: true },
    };
  });
}

const toRule = (r: DbRule): DiscountRule => ({
  id: r.key,
  type: r.type,
  label: r.label,
  kind: r.kind,
  value: r.value,
  active: r.active,
  validFrom: r.validFrom ?? undefined,
  validTo: r.validTo ?? undefined,
  conditions: (r.conditions ?? {}) as DiscountRule["conditions"],
  code: r.code ?? undefined,
  combinableWith: (r.combinableWith ?? []) as DiscountRule["combinableWith"],
  priority: r.priority,
});

const PREPAID_KEY = "elore_fizetett";
const REFERRAL_KEY = "edzoi_ajanlas";

function livePricing(v: Version): LivePricing & { mode: "mintaar" | "alapanyag" } {
  return {
    id: v.id,
    mode: v.mode,
    packagingPerMeal: v.packagingPerMeal,
    deliveryFeePerDrop: v.deliveryFeePerDrop,
    minOrderValue: v.minOrderValue,
  };
}

function pricingParameters(v: Version): PricingParameters {
  return {
    labourPerSlot: v.labourPerSlot,
    minPricePerSlot: v.minPricePerSlot,
    overheadPerPortion: v.overheadPerPortion,
    overheadRate: v.overheadRate,
    profitMode: v.profitMode,
    profitRate: v.profitRate,
    vatRate: v.vatRate,
    roundTo: v.roundTo,
  };
}

/**
 * The selling price of one dish from the active pricing version: a menu dish's own price if the admin
 * set one; otherwise the version's fixed price for the meal ("mintaar") or the ingredient-based price
 * ("alapanyag", which needs the VAT rate and every ingredient's purchase price – nothing is guessed).
 */
export function priceDish(pd: PricingData, slot: MealSlot, items: { ingredientId: number; amount: number }[], ownPrice: number | null) {
  const v = pd.version;
  const known = items.map((i) => ({ ...i, ing: pd.ingredients.get(i.ingredientId) }));
  const allPriced = known.every((i) => i.ing && i.ing.purchasePricePerKg !== null && i.ing.yieldFactor > 0);
  const ingredientCost = allPriced
    ? Math.round(known.reduce((s, i) => s + (i.amount / 1000 / i.ing!.yieldFactor) * (i.ing!.purchasePricePerKg as number), 0))
    : null;
  if (!v) return { price: null, issue: "Nincs érvényes árazási beállítás.", ingredientCost };
  if (ownPrice !== null) return { price: ownPrice, issue: null, ingredientCost };
  if (v.mode === "mintaar") return { price: v.samplePrices[slot], issue: null, ingredientCost };
  const r = priceMeal(
    slot,
    known.map((i) => ({
      ingredient: {
        slug: i.ing?.slug ?? String(i.ingredientId),
        name: i.ing?.name ?? "ismeretlen alapanyag",
        purchasePricePerKg: i.ing?.purchasePricePerKg ?? null,
        yieldFactor: i.ing?.yieldFactor ?? 1,
      },
      amount: i.amount,
    })),
    pricingParameters(v),
  );
  if (r.ok) return { price: r.price.gross, issue: null, ingredientCost: Math.round(r.price.ingredientCost) };
  const issue =
    r.reason === "nincs_afa"
      ? "Az ÁFA-kulcs még nincs beállítva, ezért az alapanyag-alapú ár nem számolható."
      : r.reason === "arazatlan_alapanyag"
        ? `Ár nélküli alapanyag: ${r.missing.join(", ")}.`
        : r.message;
  return { price: null, issue, ingredientCost };
}

/* ================================================================== the guest's side */

const run = async <T>(db: Database, user: AuthUser, fn: (tx: Tx, customerId: number) => Promise<T>): Promise<T> => {
  assertRole(user, "ugyfel");
  const ctx = contextOf(user);
  return withContext(db, ctx, (tx) => fn(tx, (ctx as { customerId: number }).customerId));
};

const ingredientCols = {
  ingredientId: t.ingredients.id,
  slug: t.ingredients.slug,
  name: t.ingredients.name,
  unit: t.ingredients.unit,
  kcal: t.ingredients.kcal,
  protein: t.ingredients.protein,
  carbs: t.ingredients.carbs,
  fat: t.ingredients.fat,
  pieceWeight: t.ingredients.pieceWeight,
  allergens: t.ingredients.allergens,
};

type IngredientRow = {
  ingredientId: number;
  slug: string;
  name: string;
  unit: "g" | "ml";
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  pieceWeight: number | null;
  allergens: Allergen[] | null;
};

const toItem = (r: IngredientRow & { amount: number; pieces?: number | null; preparation?: string | null }): DishItem => ({
  ingredientId: r.ingredientId,
  slug: r.slug,
  name: r.name,
  unit: r.unit,
  amount: r.amount,
  pieces: r.pieces ?? null,
  preparation: r.preparation ?? null,
  per100: { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat },
  pieceWeight: r.pieceWeight ?? null,
  allergens: r.allergens ?? null,
});

interface GuestData {
  facts: Awaited<ReturnType<typeof guestFacts>>;
  severe: Allergen[];
  trainerId: number | null;
  diet: OrderDiet | null;
  diets: OrderDiet[];
  menu: Record<MealSlot, Dish[]>;
  taken: Set<string>;
  riskNotice: OrderContext["riskNotice"];
}

/** The approved diets that overlap the ordering window, in date order. */
async function approvedDiets(tx: Tx, customerId: number, first: string, last: string) {
  return tx
    .select({
      id: t.diets.id,
      title: t.diets.title,
      validFrom: t.diets.validFrom,
      validTo: t.diets.validTo,
      trainerName: t.trainers.displayName,
      source: t.diets.source,
    })
    .from(t.diets)
    .leftJoin(t.trainers, eq(t.trainers.id, t.diets.trainerId))
    .where(and(eq(t.diets.customerId, customerId), eq(t.diets.status, "jovahagyva"), gte(t.diets.validTo, first), lte(t.diets.validFrom, last)))
    .orderBy(asc(t.diets.validFrom), asc(t.diets.id));
}

async function loadGuest(tx: Tx, customerId: number, pd: PricingData, window: { first: string; last: string }): Promise<GuestData> {
  const facts = await guestFacts(tx, customerId);
  const severe = facts.allergies.filter((a) => a.severity === "sulyos").map((a) => a.allergen);
  const [me] = await tx.select({ trainerId: t.customers.trainerId }).from(t.customers).where(eq(t.customers.id, customerId));

  // The plan: every approved diet in the window.
  const ds = await approvedDiets(tx, customerId, window.first, window.last);
  const planRows = ds.length
    ? await tx
        .select({
          dietId: t.dietMeals.dietId,
          mealId: t.dietMeals.id,
          day: t.dietMeals.day,
          slot: t.dietMeals.slot,
          mealName: t.dietMeals.name,
          recipeId: t.dietMeals.recipeId,
          amount: t.dietMealItems.amount,
          pieces: t.dietMealItems.pieces,
          preparation: t.dietMealItems.preparation,
          ...ingredientCols,
        })
        .from(t.dietMeals)
        .innerJoin(t.dietMealItems, eq(t.dietMealItems.mealId, t.dietMeals.id))
        .innerJoin(t.ingredients, eq(t.ingredients.id, t.dietMealItems.ingredientId))
        .where(inArray(t.dietMeals.dietId, ds.map((d) => d.id)))
        .orderBy(asc(t.dietMeals.id), asc(t.dietMealItems.position), asc(t.dietMealItems.id))
    : [];

  // The menu: approved, active dishes of the active menu, with their base portions.
  const menuRows = await tx
    .select({
      recipeId: t.recipes.id,
      name: t.recipes.name,
      slot: t.recipes.slot,
      description: t.recipes.description,
      price: t.catalogRecipes.price,
      position: t.catalogRecipes.position,
    })
    .from(t.catalogRecipes)
    .innerJoin(t.catalogs, eq(t.catalogs.id, t.catalogRecipes.catalogId))
    .innerJoin(t.recipes, eq(t.recipes.id, t.catalogRecipes.recipeId))
    .where(and(eq(t.catalogs.kind, "etlap"), eq(t.catalogs.active, true), eq(t.recipes.status, "jovahagyva"), eq(t.recipes.active, true)))
    .orderBy(asc(t.catalogRecipes.position), asc(t.recipes.name));
  const menuIds = menuRows.map((r) => r.recipeId);
  const recipeItemRows = menuIds.length
    ? await tx
        .select({ recipeId: t.recipeItems.recipeId, amount: t.recipeItems.amount, ...ingredientCols })
        .from(t.recipeItems)
        .innerJoin(t.ingredients, eq(t.ingredients.id, t.recipeItems.ingredientId))
        .where(inArray(t.recipeItems.recipeId, menuIds))
        .orderBy(asc(t.recipeItems.recipeId), asc(t.recipeItems.position), asc(t.recipeItems.id))
    : [];

  const safetyOf = await mealSafety(
    tx,
    facts,
    [...planRows.map((r) => r.recipeId).filter((x): x is number => x !== null), ...menuIds],
    [...planRows, ...recipeItemRows].map((r) => r.ingredientId),
    planRows.map((r) => r.mealId),
  );

  const makeDish = (
    source: OrderSource,
    slot: MealSlot,
    name: string,
    recipeId: number | null,
    description: string,
    items: DishItem[],
    ownPrice: number | null,
    mealId: number | null = null,
  ): Dish => {
    const safety = safetyOf(recipeId, items, mealId);
    const priced = priceDish(pd, slot, items, ownPrice);
    return {
      source,
      recipeId,
      slot,
      name,
      description,
      items,
      ...safety,
      price: priced.price,
      priceIssue: priced.issue,
    };
  };

  const byMeal = new Map<number, typeof planRows>();
  for (const r of planRows) byMeal.set(r.mealId, [...(byMeal.get(r.mealId) ?? []), r]);
  const diets: OrderDiet[] = ds.map((d) => {
    const meals: OrderDiet["meals"] = {};
    for (const rows of byMeal.values()) {
      const r0 = rows[0];
      if (r0.dietId !== d.id) continue;
      (meals[r0.day] ??= {})[r0.slot] = makeDish("terv", r0.slot, r0.mealName, r0.recipeId, "", rows.map(toItem), null, r0.mealId);
    }
    return { id: d.id, title: d.title, trainerName: d.source === "ai" ? AI_AUTHOR : (d.trainerName ?? ""), validFrom: d.validFrom, validTo: d.validTo, meals };
  });

  const menu = Object.fromEntries(SLOT_ORDER.map((s) => [s, [] as Dish[]])) as Record<MealSlot, Dish[]>;
  for (const m of menuRows) {
    const items = recipeItemRows.filter((r) => r.recipeId === m.recipeId).map(toItem);
    menu[m.slot].push(makeDish("etlap", m.slot, m.name, m.recipeId, m.description, items, m.price));
  }

  const takenRows = await tx
    .select({ date: t.orderItems.date, slot: t.orderItems.slot })
    .from(t.orderItems)
    .innerJoin(t.orders, eq(t.orders.id, t.orderItems.orderId))
    .where(
      and(
        eq(t.orders.customerId, customerId),
        ne(t.orders.status, "lemondva"),
        eq(t.orderItems.status, "aktiv"),
        gte(t.orderItems.date, window.first),
      ),
    );

  const [notice] = await tx
    .select({ id: t.riskNotices.id, version: t.riskNotices.version, text: t.riskNotices.text, severeText: t.riskNotices.severeText })
    .from(t.riskNotices)
    .where(eq(t.riskNotices.active, true))
    .limit(1);

  return {
    facts,
    severe,
    trainerId: me?.trainerId ?? null,
    diet: diets[0] ?? null,
    diets,
    menu,
    taken: new Set(takenRows.map(choiceKey)),
    riskNotice: notice ?? null,
  };
}

const DEFAULT_DELIVERY: DeliveryPreferences = {
  mode: "kiszallitas",
  address: { ...DEFAULT_TOWN, street: "", note: "" },
  timeSlotId: "reggel-6-8",
  frequency: "ketnaponta",
  packaging: "komposztalhato",
};

/** Everything the order screens need: the plan, the menu with each dish's verdict and price, the guest's settings. */
export async function getOrderContext(db: Database, user: AuthUser, now: Date | number = Date.now()): Promise<OrderContext> {
  assertRole(user, "ugyfel");
  const today = todayIso(now);
  const window = orderWindow(today);
  const pd = await loadPricingData(db, user.customerId!);
  return run(db, user, async (tx, customerId) => {
    const g = await loadGuest(tx, customerId, pd, window);
    const [p] = await tx.select().from(t.deliveryProfiles).where(eq(t.deliveryProfiles.customerId, customerId));
    const delivery: DeliveryPreferences = p
      ? {
          mode: p.mode,
          address: { postalCode: p.postalCode, city: p.city, street: p.street, note: p.note },
          timeSlotId: p.timeSlotId,
          frequency: p.frequency,
          packaging: p.packaging,
        }
      : DEFAULT_DELIVERY;
    const blockedReason = !pd.version
      ? "Jelenleg nincs érvényes árazási beállítás, ezért a rendelés szünetel. Kérjük, próbáld később."
      : !g.riskNotice
        ? "Jelenleg nincs érvényes kockázati tájékoztató, ezért a rendelés szünetel. Kérjük, próbáld később."
        : null;
    // Only the rules that need no code go to the browser, for the preview; codes and coupons stay here.
    const publicRules = pd.rules.filter((r) => r.code === null && (r.key === PREPAID_KEY || r.key === REFERRAL_KEY || r.type === "napi")).map(toRule);
    return {
      today,
      window,
      diet: g.diet,
      diets: g.diets,
      menu: g.menu,
      taken: [...g.taken],
      delivery,
      pricing: pd.version ? livePricing(pd.version) : { id: 0, mode: "mintaar", packagingPerMeal: { komposztalhato: 0, visszavalthato: 0 }, deliveryFeePerDrop: 0, minOrderValue: 0 },
      blockedReason,
      rules: publicRules,
      settings: pd.settings,
      trainerLinked: g.trainerId !== null,
      riskNotice: g.riskNotice,
      allergies: g.facts.allergies,
      dislikes: g.facts.dislikes.map((x) => x.name),
    };
  });
}

/* ================================================================== checking and pricing a request */

const FREQUENCIES = DELIVERY_FREQUENCIES.map((f) => f.id);
const PACKAGINGS = PACKAGING_OPTIONS.map((p) => p.id);
const DISCOUNTS: DiscountChoice[] = ["nincs", "elore_fizetett", "edzoi_ajanlas", "kupon"];
/** 4 weeks × 7 days × 5 meals. */
const MAX_ITEMS = 140;

/** Untrusted input from the browser: only the expected shape passes. */
export function parseRequest(raw: unknown): OrderRequest | null {
  const r = raw as Partial<OrderRequest> | null;
  if (!r || typeof r !== "object") return null;
  const a = r.address as Partial<OrderAddress> | undefined;
  const ok =
    Array.isArray(r.choices) &&
    r.choices.length <= MAX_ITEMS &&
    r.choices.every(
      (c) =>
        !!c &&
        typeof c.date === "string" &&
        typeof c.slot === "string" &&
        (c.source === "terv" || c.source === "etlap") &&
        (c.recipeId === null || (Number.isInteger(c.recipeId) && c.recipeId > 0)),
    ) &&
    (r.mode === "kiszallitas" || r.mode === "szemelyes_atvetel") &&
    FREQUENCIES.includes(r.frequency as DeliveryFrequency) &&
    PACKAGINGS.includes(r.packaging as PackagingId) &&
    typeof r.timeSlotId === "string" &&
    !!a &&
    ["postalCode", "city", "street", "note"].every((k) => typeof a[k as keyof OrderAddress] === "string") &&
    DISCOUNTS.includes(r.discount as DiscountChoice) &&
    typeof r.code === "string" &&
    r.code.length <= 40;
  if (!ok) return null;
  return {
    choices: r.choices!.map((c) => ({ date: c.date, slot: c.slot, source: c.source, recipeId: c.source === "etlap" ? c.recipeId : null })),
    mode: r.mode!,
    frequency: r.frequency!,
    packaging: r.packaging!,
    timeSlotId: r.timeSlotId!,
    address: { postalCode: a!.postalCode!.trim(), city: a!.city!.trim(), street: a!.street!.trim(), note: a!.note!.trim().slice(0, 300) },
    discount: r.discount!,
    code: r.code!.trim().toUpperCase(),
  };
}

interface Resolved {
  errors: string[];
  lines: (PricedLine & { snapshot: t.OrderItemSnapshot[]; dietId: number | null })[];
  quote: LiveQuote | null;
  discountNote: string | null;
  /** The DB rule of each applied discount, by key. */
  appliedRules: DbRule[];
  coupon: DbRule | null;
  dietId: number | null;
  timeSlotLabel: string;
  guest: GuestData;
}

/** Checks the request against the guest's data and prices it with the database's prices. */
async function resolve(tx: Tx, customerId: number, req: OrderRequest, pd: PricingData, today: string): Promise<Resolved> {
  const window = orderWindow(today);
  const guest = await loadGuest(tx, customerId, pd, window);
  const errors = new Set<string>(checkChoices(req.choices, today));
  const lines: Resolved["lines"] = [];

  if (!pd.version) errors.add("Jelenleg nincs érvényes árazási beállítás, ezért a rendelés szünetel.");
  for (const c of req.choices) {
    if (guest.taken.has(choiceKey(c))) {
      errors.add(`Erre az étkezésre már van rendelésed (${c.date}): egy étkezéshez egy étel tartozhat.`);
      continue;
    }
    let dish: Dish | undefined;
    const d = c.source === "terv" ? dietOn(guest.diets, c.date) : null;
    if (c.source === "terv") {
      dish = d?.meals[dayKeyOf(c.date)]?.[c.slot];
      if (!dish) {
        errors.add(`Ez az étkezés nem szerepel a jóváhagyott étrendedben (${c.date}).`);
        continue;
      }
    } else {
      dish = guest.menu[c.slot]?.find((m) => m.recipeId === c.recipeId);
      if (!dish) {
        errors.add("A kiválasztott étel nincs az étlapon ennél az étkezésnél.");
        continue;
      }
    }
    if (dish.blocked) {
      errors.add(`${dish.name}: nem rendelhető – ${dish.blocked}.`);
      continue;
    }
    if (dish.unavailable) {
      errors.add(`${dish.name}: most nem rendelhető – ${dish.unavailable}. Válassz helyette az étlapról.`);
      continue;
    }
    if (dish.price === null) {
      errors.add(`${dish.name}: most nem rendelhető – ${dish.priceIssue ?? "nincs ára"}`);
      continue;
    }
    const priced = priceDish(pd, c.slot, dish.items, null);
    lines.push({
      date: c.date,
      slot: c.slot,
      source: c.source,
      recipeId: dish.recipeId,
      name: dish.name,
      unitPrice: dish.price,
      ingredientCost: priced.ingredientCost,
      dietId: d?.id ?? null,
      snapshot: dish.items.map((i) => ({
        ingredientId: i.ingredientId,
        ingredient: i.slug,
        amount: i.amount,
        unit: i.unit,
        ...(i.pieces ? { pieces: i.pieces } : {}),
      })),
    });
  }

  // Fulfilment.
  const prefs: DeliveryPreferences = { mode: req.mode, address: req.address, timeSlotId: req.timeSlotId, frequency: req.frequency, packaging: req.packaging };
  const deliveryErrors = validateDeliveryPreferences(prefs);
  for (const e of Object.values(deliveryErrors)) if (e) errors.add(e === "4 számjegy." ? "Az irányítószám 4 számjegy." : e);
  const slots = req.mode === "kiszallitas" ? DELIVERY_TIME_SLOTS : PICKUP_TIME_SLOTS;
  const slot = slots.find((s) => s.id === req.timeSlotId);
  if (!slot || !slot.available) errors.add("Válassz egy szabad idősávot.");

  // Discounts: only the one asked for; codes are checked here, never in the browser.
  let discountNote: string | null = null;
  let coupon: DbRule | null = null;
  const rules: DbRule[] = pd.rules.filter((r) => r.type === "napi" && r.code === null);
  const requested: string[] = [];
  const codes: string[] = [];
  if (req.discount === "elore_fizetett") {
    const r = pd.rules.find((x) => x.key === PREPAID_KEY);
    // Its condition is an online advance payment, which cannot be made yet: never granted on an unpaid order.
    if (!ONLINE_PREPAYMENT_AVAILABLE) errors.add(PREPAID_UNAVAILABLE);
    else if (r) {
      rules.push(r);
      requested.push(r.key);
    } else discountNote = "Az előre fizetett heti kedvezmény most nem érhető el.";
  } else if (req.discount === "edzoi_ajanlas") {
    const r = pd.rules.find((x) => x.key === REFERRAL_KEY);
    const codeOk = guest.trainerId !== null && req.code !== "" && (await referralCodeOk(tx, req.code));
    if (!r) discountNote = "A személyi edzői ajánlás kedvezménye most nem érhető el.";
    else if (guest.trainerId === null) errors.add("Az edzői ajánlás kedvezménye csak edzőhöz kapcsolt fióknak jár.");
    else if (!codeOk) errors.add("Ez nem a te edződ érvényes ajánlói kódja.");
    else {
      rules.push(r);
      requested.push(r.key);
    }
  } else if (req.discount === "kupon") {
    const r = req.code ? pd.rules.find((x) => x.code !== null && x.code.toUpperCase() === req.code) : undefined;
    if (!req.code) errors.add("Add meg a kuponkódot.");
    else if (!r) errors.add("Nincs ilyen érvényes kupon.");
    else if (r.trainerId !== null && r.trainerId !== guest.trainerId) errors.add("Ezt a kupont csak az edző saját vendégei használhatják.");
    else {
      const uses = pd.uses.get(r.id) ?? { total: 0, mine: 0 };
      if (r.maxUses !== null && uses.total >= r.maxUses) errors.add("Ezt a kupont már a megengedett számban felhasználták.");
      else if (r.maxUsesPerCustomer !== null && uses.mine >= r.maxUsesPerCustomer) errors.add("Ezt a kupont már annyiszor használtad, ahányszor lehet.");
      else {
        rules.push(r);
        codes.push(req.code);
        coupon = r;
      }
    }
  }

  let quote: LiveQuote | null = null;
  if (pd.version && lines.length > 0) {
    quote = quoteLive({
      lines,
      mode: req.mode,
      frequency: req.frequency,
      packaging: req.packaging,
      pricing: livePricing(pd.version),
      rules: rules.map(toRule),
      settings: pd.settings,
      requested,
      codes,
      today,
    });
    if (quote.minimumShortfall > 0) {
      errors.add(`A minimális kosárérték ${formatFt(pd.version.minOrderValue)}. Még ${formatFt(quote.minimumShortfall)} értékben válassz étkezést.`);
    }
    const asked = requested[0] ?? coupon?.key;
    if (asked && !quote.discounts.some((d) => d.ruleId === asked)) {
      const why = quote.notApplied.find((n) => n.ruleId === asked)?.reason;
      discountNote =
        asked === PREPAID_KEY
          ? `Az előre fizetett heti kedvezmény azokra a naptári hetekre jár, amelyekben legalább ${(pd.rules.find((x) => x.key === PREPAID_KEY)?.conditions as { minDaysPerWeek?: number })?.minDaysPerWeek ?? 1} napra rendelsz – ebben a rendelésben nincs ilyen hét.`
          : (why ?? "A kedvezmény erre a rendelésre nem érvényes.");
    }
  }
  if (coupon && quote && !quote.discounts.some((d) => d.ruleId === coupon!.key)) coupon = null;

  const appliedRules = quote ? quote.discounts.map((d) => pd.rules.find((r) => r.key === d.ruleId)!).filter(Boolean) : [];
  return {
    errors: [...errors],
    lines,
    quote,
    discountNote,
    appliedRules,
    coupon,
    // The order's diet: the first one it orders from (each line keeps its own).
    dietId: sortLines(lines).find((l) => l.dietId !== null)?.dietId ?? null,
    timeSlotLabel: slot?.label ?? "",
    guest,
  };
}

/** Is the code an active, valid referral code of the guest's own trainer? (Codes are readable by their trainer only.) */
async function referralCodeOk(tx: Tx, code: string) {
  const res = await tx.execute(sql`select app_referral_code_ok(${code}) as ok`);
  return Boolean((res.rows[0] as { ok: boolean }).ok);
}

/** The binding price of the request, with every rule checked – nothing is recorded. */
export async function quoteMyOrder(db: Database, user: AuthUser, raw: unknown, now: Date | number = Date.now()): Promise<QuoteResult> {
  assertRole(user, "ugyfel");
  const checkedAt = new Date(now).toISOString();
  const req = parseRequest(raw);
  if (!req) return { ok: false, errors: ["Hibás rendelési adatok."], quote: null, discountNote: null, checkedAt };
  const today = todayIso(now);
  const pd = await loadPricingData(db, user.customerId!);
  return run(db, user, async (tx, customerId) => {
    const r = await resolve(tx, customerId, req, pd, today);
    return { ok: r.errors.length === 0, errors: r.errors, quote: r.quote, discountNote: r.discountNote, checkedAt };
  });
}

const one = async (tx: Tx, q: ReturnType<typeof sql>) => Number(((await tx.execute(q)).rows[0] as { id: number }).id);

/** The database's refusal in words (the triggers' messages are written for the guest). */
function refusal(e: unknown): string | null {
  let err: unknown = e;
  while (err instanceof Error && !("code" in err) && err.cause) err = err.cause;
  const code = (err as { code?: unknown })?.code;
  if (code === "23514" || code === "P0001" || code === "42501") return err instanceof Error ? err.message : String(err);
  if (code === "23505") return "Erre az étkezésre már van rendelésed: egy étkezéshez egy étel tartozhat.";
  return null;
}

/**
 * Records the order: the guest's acceptance of the risk notice, the order with its price snapshot, the
 * items with the prescribed foods and amounts, the discounts and the coupon's use – in one transaction.
 * The database checks everything once more and assigns the order number.
 */
export async function placeMyOrder(db: Database, user: AuthUser, raw: unknown, now: Date | number = Date.now()): Promise<PlaceResult> {
  assertRole(user, "ugyfel");
  const req = parseRequest(raw);
  const extra = raw as Partial<PlaceRequest> | null;
  if (!req || typeof extra?.acceptRisk !== "boolean" || typeof extra.acceptSevere !== "boolean" || !Number.isInteger(extra.riskNoticeId) || !Number.isInteger(extra.expectedTotal)) {
    return { ok: false, errors: ["Hibás rendelési adatok."], quote: null };
  }
  const today = todayIso(now);
  const pd = await loadPricingData(db, user.customerId!);
  try {
    return await run(db, user, async (tx, customerId): Promise<PlaceResult> => {
      const r = await resolve(tx, customerId, req, pd, today);
      const errors = [...r.errors];
      const notice = r.guest.riskNotice;
      if (!notice) errors.push("Jelenleg nincs érvényes kockázati tájékoztató, ezért a rendelés szünetel.");
      else if (notice.id !== extra.riskNoticeId) errors.push("A kockázati tájékoztató időközben megváltozott. Olvasd el és fogadd el az újat.");
      if (!extra.acceptRisk) errors.push("A rendeléshez el kell fogadnod a kockázati tájékoztatót.");
      if (r.guest.severe.length > 0 && !extra.acceptSevere) errors.push("Súlyos allergia esetén a külön megerősítés is szükséges.");
      if (errors.length > 0 || !r.quote || !pd.version || !notice) return { ok: false, errors, quote: r.quote };
      if (r.quote.total !== extra.expectedTotal) {
        return {
          ok: false,
          errors: [`Az ár időközben megváltozott: a rendelés végösszege most ${formatFt(r.quote.total)}. Nézd át, és add le újra.`],
          quote: r.quote,
        };
      }
      const q = r.quote;

      // Raw inserts naming only the columns the guest may write (drizzle would also name the defaulted ones).
      const ack = await one(tx, sql`
        insert into risk_acknowledgements (customer_id, notice_id, severe)
        values (${customerId}, ${notice.id}, ${r.guest.severe.length > 0}) returning id`);
      const delivery = req.mode === "kiszallitas";
      const order = (
        await tx.execute(sql`
          insert into orders (number, customer_id, mode, address_snapshot, time_slot_id, time_slot_label, frequency, packaging,
            first_date, last_date, meal_count, meals_subtotal, packaging_total, drop_count, delivery_total, discount_total, total,
            pricing_settings_id, diet_id, trainer_id, coupon_rule_id, risk_acknowledgement_id)
          values ('', ${customerId}, ${req.mode}::fulfilment_mode, ${delivery ? JSON.stringify(req.address) : null}::jsonb,
            ${req.timeSlotId}, ${r.timeSlotLabel}, ${q.dayCount <= 1 ? "naponta" : req.frequency}::delivery_frequency,
            ${req.packaging}::packaging, ${q.lines[0].date}, ${q.lines[q.lines.length - 1].date}, ${q.mealCount}, ${q.mealsSubtotal},
            ${q.packagingTotal}, ${q.dropCount}, ${q.deliveryTotal}, ${q.discountAmount}, ${q.total}, ${pd.version.id}, ${r.dietId},
            ${r.guest.trainerId}, ${r.coupon?.id ?? null}, ${ack})
          returning id, number`)
      ).rows[0] as { id: number; number: string };
      const byKey = new Map(r.lines.map((l) => [choiceKey(l), l]));
      const rows = q.lines.map((l) => {
        const full = byKey.get(choiceKey(l))!;
        return sql`(${order.id}, ${l.date}, ${l.slot}::meal_slot, ${l.name}, ${JSON.stringify(full.snapshot)}::jsonb, ${l.ingredientCost},
          ${l.unitPrice}, 1, ${l.source}::order_item_source, ${l.recipeId}, ${full.dietId})`;
      });
      await tx.execute(sql`
        insert into order_items (order_id, date, slot, meal_name, items_snapshot, ingredient_cost, unit_price, quantity, source, recipe_id, diet_id)
        values ${sql.join(rows, sql`, `)}`);
      for (const d of q.discounts) {
        const rule = r.appliedRules.find((x) => x.key === d.ruleId)!;
        const code = rule.code !== null || rule.key === REFERRAL_KEY ? req.code : null;
        await tx.execute(sql`
          insert into order_discounts (order_id, rule_id, rule_key, type, label, kind, value, base, amount, code)
          values (${order.id}, ${rule.id}, ${rule.key}, ${rule.type}::discount_type, ${rule.label}, ${rule.kind}::discount_kind,
            ${rule.value}, ${d.base}, ${d.amount}, ${code})`);
      }
      if (r.coupon) {
        await tx.execute(sql`
          insert into discount_redemptions (rule_id, customer_id, order_id, code) values (${r.coupon.id}, ${customerId}, ${order.id}, ${req.code})`);
      }
      return { ok: true, number: order.number, total: q.total };
    });
  } catch (e) {
    const message = refusal(e);
    if (message) return { ok: false, errors: [message], quote: null };
    throw e;
  }
}

/** For the confirmation and the order's page: one of the guest's own orders with its lines. */
export function getMyOrderDetail(db: Database, user: AuthUser, number: string) {
  return run(db, user, async (tx, customerId) => {
    const [o] = await tx
      .select({
        id: t.orders.id,
        number: t.orders.number,
        placedAt: t.orders.placedAt,
        status: t.orders.status,
        paymentStatus: t.orders.paymentStatus,
        mode: t.orders.mode,
        // The address is not readable as a column in the guest's (and trainer's) database role (0008).
        address: sql<typeof t.orders.$inferSelect.addressSnapshot>`app_my_order_address(${t.orders.id})`,
        timeSlotLabel: t.orders.timeSlotLabel,
        frequency: t.orders.frequency,
        packaging: t.orders.packaging,
        firstDate: t.orders.firstDate,
        lastDate: t.orders.lastDate,
        mealCount: t.orders.mealCount,
        mealsSubtotal: t.orders.mealsSubtotal,
        packagingTotal: t.orders.packagingTotal,
        dropCount: t.orders.dropCount,
        deliveryTotal: t.orders.deliveryTotal,
        discountTotal: t.orders.discountTotal,
        total: t.orders.total,
      })
      .from(t.orders)
      .where(and(eq(t.orders.customerId, customerId), eq(t.orders.number, number)));
    if (!o) return null;
    const items = await tx
      .select({
        date: t.orderItems.date,
        slot: t.orderItems.slot,
        name: t.orderItems.mealName,
        unitPrice: t.orderItems.unitPrice,
        quantity: t.orderItems.quantity,
        source: t.orderItems.source,
        status: t.orderItems.status,
        snapshot: t.orderItems.itemsSnapshot,
      })
      .from(t.orderItems)
      .where(eq(t.orderItems.orderId, o.id))
      .orderBy(asc(t.orderItems.date), asc(t.orderItems.id));
    const discounts = await tx
      .select({ label: t.orderDiscounts.label, kind: t.orderDiscounts.kind, value: t.orderDiscounts.value, amount: t.orderDiscounts.amount })
      .from(t.orderDiscounts)
      .where(eq(t.orderDiscounts.orderId, o.id));
    // Whether the guest may cancel it now, by the admin's rule (0026). Asked of the database, which decides again.
    const [chk] = (await tx.execute(sql`select app_my_order_cancel_check(${o.id}) as c`)).rows as { c: CancelCheck }[];
    const ids = [...new Set(items.flatMap((i) => i.snapshot.map((s) => s.ingredientId).filter((x): x is number => typeof x === "number")))];
    const names = ids.length
      ? new Map((await tx.select({ id: t.ingredients.id, name: t.ingredients.name }).from(t.ingredients).where(inArray(t.ingredients.id, ids))).map((r) => [r.id, r.name]))
      : new Map<number, string>();
    return {
      ...o,
      placedAt: o.placedAt.toISOString(),
      items: items
        .sort((a, b) => a.date.localeCompare(b.date) || SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot))
        .map(({ snapshot, ...i }) => ({
          ...i,
          portion: snapshot.map((s) => `${(s.ingredientId && names.get(s.ingredientId)) || s.ingredient} ${s.amount} ${s.unit}`).join(", "),
        })),
      discounts,
      cancel: chk?.c ?? { allowed: false, code: "nincs" as const },
    };
  });
}

export type MyOrderDetail = NonNullable<Awaited<ReturnType<typeof getMyOrderDetail>>>;

/** The database's answer on a guest's own cancellation (app_my_order_cancel_check, 0026). */
export interface CancelCheck {
  allowed: boolean;
  code: null | "kikapcsolva" | "nincs" | "allapot" | "visszaigazolt" | "fizetett" | "hatarido";
  minDays?: number;
  /** 0031: the deadline's time of day ("12:00"), or null for the end of the deadline day. */
  cutoff?: string | null;
  /** The last day the guest can cancel this order themselves. */
  lastDay?: string | null;
  /** 0031: the whole order's deadline, local time "YYYY-MM-DDTHH:MM" (exclusive). */
  deadline?: string | null;
  /** 0031: whether single days may be cancelled (admin rule). */
  partial?: boolean;
  /** 0031: each live day with its own deadline and whether it may be cancelled now. */
  days?: CancelDay[];
}

export interface CancelDay {
  date: string;
  deadline: string | null;
  allowed: boolean;
  code: null | "allapot" | "visszaigazolt" | "fizetett" | "hatarido" | "reszleges_ki";
}

/**
 * The guest cancels one day of their order (0031), if the admin's rule allows day cancellation and the day's
 * deadline has not passed. The database checks again, cancels the day's lines (prices kept), logs and notifies; when
 * nothing live is left the order is cancelled too.
 */
export async function cancelMyOrderDay(
  db: Database,
  user: AuthUser,
  number: string,
  day: string,
  reason: string,
): Promise<{ ok: true; orderCancelled: boolean; paymentStatus: string } | { ok: false; error: string }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, error: "Ismeretlen nap." };
  try {
    return await run(db, user, async (tx, customerId) => {
      const [o] = await tx
        .select({ id: t.orders.id })
        .from(t.orders)
        .where(and(eq(t.orders.customerId, customerId), eq(t.orders.number, number)));
      if (!o) return { ok: false as const, error: "Nincs ilyen rendelésed." };
      const [r] = (await tx.execute(sql`select app_my_order_cancel_day(${o.id}, ${day}::date, ${reason.slice(0, 300)}) as r`)).rows as {
        r: { orderCancelled: boolean; payment: string };
      }[];
      return { ok: true as const, orderCancelled: r.r.orderCancelled, paymentStatus: r.r.payment };
    });
  } catch (e) {
    const message = refusal(e);
    if (message) return { ok: false, error: message };
    throw e;
  }
}

/**
 * The guest cancels their own order, if the admin's rule allows it (0026). The database checks the rule, the owner
 * and the deadline again, keeps the prices, cancels the lines, logs it and notifies; a paid order waits for a refund.
 */
export async function cancelMyOrder(
  db: Database,
  user: AuthUser,
  number: string,
  reason: string,
): Promise<{ ok: true; paymentStatus: string } | { ok: false; error: string }> {
  try {
    return await run(db, user, async (tx, customerId) => {
      const [o] = await tx
        .select({ id: t.orders.id })
        .from(t.orders)
        .where(and(eq(t.orders.customerId, customerId), eq(t.orders.number, number)));
      if (!o) return { ok: false as const, error: "Nincs ilyen rendelésed." };
      const [r] = (await tx.execute(sql`select app_my_order_cancel(${o.id}, ${reason.slice(0, 300)}) as p`)).rows as { p: string }[];
      return { ok: true as const, paymentStatus: r.p };
    });
  } catch (e) {
    const message = refusal(e);
    if (message) return { ok: false, error: message };
    throw e;
  }
}

