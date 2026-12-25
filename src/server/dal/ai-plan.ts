import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { withContext, type Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import type { Allergen } from "@/server/db/schema";
import { contextOf, CONSENT_VERSION, type AuthUser } from "@/server/auth/core";
import { addDays, todayIso } from "@/lib/ordering/calendar";
import { ORDER_HORIZON_DAYS, ORDER_LEAD_DAYS } from "@/lib/ordering/rules";
import { DAYS, PORTION_FACTORS, ZERO, addNutrition, type Day, type Per100, type Slot } from "@/lib/diet-editor";
import {
  assessRisk,
  computeTargets,
  FISH_CATEGORIES,
  FORMULA_VERSION,
  MEAT_CATEGORIES,
  QUESTIONNAIRE_VERSION,
  slotShares,
  slotsFor,
  validateProfile,
  type DietStyle,
  type Goal,
  type ProfileErrors,
  type ProfileInput,
  type Screening,
  type TargetReviewStatus,
} from "@/lib/ai-planner/targets";
import {
  checkDay,
  fitMeal,
  mealNutrition,
  mealWithinRules,
  pickReplacement,
  planDay,
  planWeek,
  portionItems,
  seedOf,
  type Candidate,
  type DayCheck,
  type MacroTargets,
  type PlanMeal,
  type WeekContext,
} from "@/lib/ai-planner/plan";
import { AI_AUTHOR, AI_DIET_TITLE } from "@/lib/ai-planner/labels";
import { assertRole } from "./access";
import { dbMessage, fail, ok, type Result } from "./admin-common";
import { loadPricingData, priceDish, type PricingData } from "./orders";
import { applyHealthInput, type HealthInput } from "./allergies";
import { guestFacts, judge, mealProblems, mealSafety } from "./meal-safety";
import { ingredientTraces, mealTraces, recipeRisks, withTraces } from "./cross-contact";

/*
 * Self-service (MI) diet planning for a guest without a trainer (docs/ai-etrendtervezes.md).
 *
 * Everything runs in the guest's own database context (role agora_app, row-level security): the
 * guest reads and writes only their own profile and their own "ai" diets, and only while the database
 * agrees they may plan (app_ai_planning_allowed: no trainer, the self-service path, a valid MI consent,
 * a profile without a risk flag). The dish pool is read the same way, so only recipes the database lets
 * this guest see – the active MI catalogue's approved, active recipes – can ever be offered.
 *
 * Two locks, as everywhere: this module checks every pick (safe for this guest, allowed portion, grams
 * inside the recipe's range); the database checks the same again on commit (app_check_diet_meal).
 * Saving a plan never creates an order: ordering stays the existing flow (/rendeles) on the active plan.
 */

/** A text[] literal ({"a","b"}), each element quoted, for a parameter. */
const pgTextArray = (list: string[]) => `{${list.map((x) => `"${x.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")}}`;

/** A refusal after writes began: thrown to roll the transaction back, returned as { ok: false }. */
class Refusal extends Error {}

const run = async <T>(db: Database, user: AuthUser, fn: (tx: Tx, customerId: number) => Promise<T>): Promise<T> => {
  assertRole(user, "ugyfel");
  const ctx = contextOf(user);
  return withContext(db, ctx, (tx) => fn(tx, (ctx as { customerId: number }).customerId));
};

async function write<T>(db: Database, user: AuthUser, fn: (tx: Tx, customerId: number) => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await run(db, user, fn);
  } catch (e) {
    if (e instanceof Refusal) return fail(e.message);
    const message = dbMessage(e);
    if (message) return fail(message);
    throw e;
  }
}

export type GuestPath = "edzoi" | "onallo" | "rendeles";

export { AI_AUTHOR, AI_DIET_TITLE };

/* ================================================================== the guest's state */

export interface AiProfileDTO extends ProfileInput {
  riskFlag: boolean;
  /** The professional review of the targets (0025); planning waits while it is pending or refused. */
  review: { status: TargetReviewStatus; reasons: string[]; note: string; decidedAt: string | null };
  riskCheckedAt: string | null;
  targets: MacroTargets & { bmr: number; tdee: number };
  formulaVersion: string;
  updatedAt: string;
}

export interface AiStatus {
  path: GuestPath | null;
  hasTrainer: boolean;
  consent: boolean;
  profile: AiProfileDTO | null;
  /** The database's own verdict: may this guest plan now. */
  allowed: boolean;
  /** The plan in force (or next), and an unsaved draft, if any. */
  activeId: number | null;
  draftId: number | null;
  /** The guest's AI plans not yet closed (newest first), for the overview. */
  plans: { id: number; status: "piszkozat" | "jovahagyva"; validFrom: string; validTo: string }[];
  /** Ingredient categories for the "liked" question (admin data). */
  categories: string[];
  /** The goal chosen at registration (the questionnaire starts from it until a profile is saved). */
  startGoal: Goal | null;
  hasSevereAllergy: boolean;
}

async function consentActive(tx: Tx, userId: number) {
  const [c] = await tx
    .select({ id: t.consents.id })
    .from(t.consents)
    .where(and(eq(t.consents.userId, userId), eq(t.consents.kind, "mi_tervezes"), sql`${t.consents.withdrawnAt} is null`));
  return Boolean(c);
}

async function allowedNow(tx: Tx) {
  const r = await tx.execute(sql`select app_ai_planning_allowed() as ok`);
  return Boolean((r.rows[0] as { ok: boolean }).ok);
}

const toProfileDTO = (p: typeof t.aiProfiles.$inferSelect): AiProfileDTO => ({
  sex: p.sex,
  age: p.age,
  heightCm: p.heightCm,
  weightKg: p.weightKg,
  targetWeightKg: p.targetWeightKg,
  goal: p.goal,
  pace: p.pace,
  activity: p.activity,
  workType: p.workType,
  trainingPerWeek: p.trainingPerWeek,
  trainingType: p.trainingType,
  mealsPerDay: p.mealsPerDay,
  dietStyle: p.dietStyle,
  likedCategories: p.likedCategories,
  sports: p.sports,
  dislikedRecipes: p.dislikedRecipes,
  riskFlag: p.riskFlag,
  review: { status: p.targetReview, reasons: p.targetReviewReasons, note: p.targetReviewNote, decidedAt: p.targetReviewedAt?.toISOString() ?? null },
  riskCheckedAt: p.riskCheckedAt?.toISOString() ?? null,
  targets: { kcal: p.targetKcal, protein: p.targetProtein, carbs: p.targetCarbs, fat: p.targetFat, bmr: p.bmr, tdee: p.tdee },
  formulaVersion: p.formulaVersion,
  updatedAt: p.updatedAt.toISOString(),
});

async function myAiDiets(tx: Tx, customerId: number) {
  return tx
    .select({ id: t.diets.id, status: t.diets.status, validFrom: t.diets.validFrom, validTo: t.diets.validTo })
    .from(t.diets)
    .where(and(eq(t.diets.customerId, customerId), eq(t.diets.source, "ai"), ne(t.diets.status, "lejart")))
    .orderBy(desc(t.diets.id));
}

export function getAiStatus(db: Database, user: AuthUser, today = todayIso(Date.now())): Promise<AiStatus> {
  return run(db, user, async (tx, customerId) => {
    const [me] = await tx
      .select({ path: t.customers.path, trainerId: t.customers.trainerId, aiGoal: t.customers.aiGoal })
      .from(t.customers)
      .where(eq(t.customers.id, customerId));
    const [p] = await tx.select().from(t.aiProfiles).where(eq(t.aiProfiles.customerId, customerId));
    const diets = await myAiDiets(tx, customerId);
    const active = diets
      .filter((d) => d.status === "jovahagyva" && d.validTo >= today)
      .sort((a, b) => (a.validFrom <= today ? 0 : 1) - (b.validFrom <= today ? 0 : 1) || a.validFrom.localeCompare(b.validFrom))[0];
    const draft = diets.find((d) => d.status === "piszkozat");
    const cats = await tx.execute(sql`select distinct category from ingredients where active and category <> '' order by category`);
    const facts = await guestFacts(tx, customerId);
    return {
      path: (me?.path ?? null) as GuestPath | null,
      hasTrainer: me?.trainerId != null,
      consent: await consentActive(tx, user.userId),
      profile: p ? toProfileDTO(p) : null,
      allowed: await allowedNow(tx),
      activeId: active?.id ?? null,
      draftId: draft?.id ?? null,
      plans: diets
        .filter((d) => d.status === "piszkozat" || (d.status === "jovahagyva" && d.validTo >= today))
        .map((d) => ({ id: d.id, status: d.status as "piszkozat" | "jovahagyva", validFrom: d.validFrom, validTo: d.validTo })),
      categories: (cats.rows as { category: string }[]).map((r) => r.category),
      startGoal: me?.aiGoal ?? null,
      hasSevereAllergy: facts.allergies.some((a) => a.severity === "sulyos"),
    };
  });
}

/* ================================================================== path, consent, profile */

/** The guest's own choice between self-service planning and ordering only (no trainer: see D6). */
export function setMyPath(db: Database, user: AuthUser, path: GuestPath): Promise<Result<undefined>> {
  if (path !== "onallo" && path !== "rendeles") return Promise.resolve(fail("Edzőhöz az edződ meghívó kódjával kapcsolódhatsz."));
  return write(db, user, async (tx) => {
    await tx.execute(sql`select app_set_my_path(${path})`);
    return ok(undefined);
  });
}

/** The automated-planning consent (3.4): a new row; withdrawing stamps the active one. */
export function setAiConsent(db: Database, user: AuthUser, give: boolean): Promise<Result<undefined>> {
  return write(db, user, async (tx) => {
    const active = await consentActive(tx, user.userId);
    // Named columns: the guest's database role may write only these (a generated insert lists every column).
    if (give && !active) await tx.execute(sql`insert into consents (user_id, kind, version) values (${user.userId}, 'mi_tervezes', ${CONSENT_VERSION})`);
    if (!give && active) {
      await tx
        .update(t.consents)
        .set({ withdrawnAt: new Date() })
        .where(and(eq(t.consents.userId, user.userId), eq(t.consents.kind, "mi_tervezes"), sql`${t.consents.withdrawnAt} is null`));
    }
    return ok(undefined);
  });
}

export type ProfileSaveResult =
  | { ok: true; risk: false; targets: MacroTargets; review: TargetReviewStatus }
  | { ok: true; risk: true; reasons: string[]; closedPlans: number }
  | { ok: false; errors: ProfileErrors };

/**
 * Saves the questionnaire. The screening answers are only used here: the profile keeps whether they
 * raised a risk, when, and under which questionnaire version. Changing the profile never changes a
 * saved plan or an order – the next generated plan uses the new targets.
 */
export async function saveAiProfile(
  db: Database,
  user: AuthUser,
  input: ProfileInput,
  screening: Screening,
  health?: HealthInput,
): Promise<ProfileSaveResult> {
  const errors = validateProfile(input);
  if (Object.keys(errors).length) return { ok: false, errors };
  const risk = assessRisk(input, screening);
  const computed = computeTargets(input);
  if (!risk.risk && !computed.ok) return { ok: false, errors: { form: computed.reason } };
  try {
    return await run(db, user, async (tx, customerId) => {
      const [me] = await tx.select({ trainerId: t.customers.trainerId }).from(t.customers).where(eq(t.customers.id, customerId));
      if (me?.trainerId != null) return { ok: false as const, errors: { form: "Edzőhöz kapcsolt fiókban az étrendet az edződ készíti." } };
      // The questionnaire's allergy step: saved by the same rules as the allergies page, in this transaction.
      if (health) {
        const h = await applyHealthInput(tx, user.userId, customerId, health, todayIso(Date.now()));
        if (!h.ok) throw new Refusal(h.errors.join(" "));
      }
      if (risk.needsSevereMarking) {
        const facts = await guestFacts(tx, customerId);
        if (!facts.allergies.some((a) => a.severity === "sulyos")) {
          throw new Refusal("Anafilaxiás reakció után jelöld az allergiádat súlyosként (Allergiák lépés), csak utána készítünk étrendet.");
        }
      }
      // Only dishes of the MI catalogue count as disliked ones (unknown ids are dropped).
      const known = new Set((await plannerDishes(tx)).map((r) => r.id));
      const disliked = [...new Set(input.dislikedRecipes ?? [])].filter((id) => known.has(id));
      const targets = !risk.risk && computed.ok ? computed.targets : null;
      const values = {
        sex: input.sex,
        age: input.age,
        heightCm: input.heightCm,
        weightKg: input.weightKg,
        targetWeightKg: input.targetWeightKg,
        goal: input.goal,
        pace: input.pace,
        activity: input.activity,
        workType: input.workType,
        trainingPerWeek: input.trainingPerWeek,
        trainingType: input.trainingType,
        mealsPerDay: input.mealsPerDay,
        dietStyle: input.dietStyle,
        likedCategories: [...new Set(input.likedCategories)],
        sports: (input.sports ?? "").trim(),
        dislikedRecipes: disliked,
        riskFlag: risk.risk,
        riskCheckedAt: new Date(),
        questionnaireVersion: QUESTIONNAIRE_VERSION,
        formulaVersion: FORMULA_VERSION,
        bmr: targets?.bmr ?? 0,
        tdee: targets?.tdee ?? 0,
        targetKcal: targets?.kcal ?? 0,
        targetProtein: targets?.protein ?? 0,
        targetCarbs: targets?.carbs ?? 0,
        targetFat: targets?.fat ?? 0,
      };
      const [existing] = await tx.select({ id: t.aiProfiles.id }).from(t.aiProfiles).where(eq(t.aiProfiles.customerId, customerId));
      if (existing) await tx.update(t.aiProfiles).set({ ...values, updatedAt: new Date() }).where(eq(t.aiProfiles.id, existing.id));
      else {
        const v = values;
        await tx.execute(sql`
          insert into ai_profiles (customer_id, sex, age, height_cm, weight_kg, target_weight_kg, goal, pace, activity, work_type,
            training_per_week, training_type, meals_per_day, diet_style, liked_categories, sports, disliked_recipes, risk_flag, risk_checked_at,
            questionnaire_version, formula_version, bmr, tdee, target_kcal, target_protein, target_carbs, target_fat)
          values (${customerId}, ${v.sex}, ${v.age}, ${v.heightCm}, ${v.weightKg}, ${v.targetWeightKg}, ${v.goal}, ${v.pace}, ${v.activity},
            ${v.workType}, ${v.trainingPerWeek}, ${v.trainingType}, ${v.mealsPerDay}, ${v.dietStyle},
            ${pgTextArray(v.likedCategories)}::text[], ${v.sports}, ${`{${v.dislikedRecipes.join(",")}}`}::integer[], ${v.riskFlag}, ${v.riskCheckedAt},
            ${QUESTIONNAIRE_VERSION}, ${FORMULA_VERSION}, ${v.bmr}, ${v.tdee}, ${v.targetKcal}, ${v.targetProtein}, ${v.targetCarbs}, ${v.targetFat})`);
      }
      // Filling in the questionnaire is choosing the self-service path.
      await tx.execute(sql`select app_set_my_path('onallo')`);
      if (!risk.risk) {
        // The database decided whether the targets may be used without a person's review (0025).
        const [after] = await tx.select({ review: t.aiProfiles.targetReview }).from(t.aiProfiles).where(eq(t.aiProfiles.customerId, customerId));
        return { ok: true as const, risk: false as const, targets: targets!, review: after.review };
      }
      // A risk signal: no automatic plan any more – the guest's own MI plans are closed (placed orders stay as they are).
      const closed = await tx.execute(sql`update diets set status = 'lejart'
        where customer_id = ${customerId} and source = 'ai' and status in ('piszkozat', 'jovahagyva') returning id`);
      return { ok: true as const, risk: true as const, reasons: risk.reasons, closedPlans: closed.rows.length };
    });
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, errors: { form: e.message } };
    const message = dbMessage(e);
    if (message) return { ok: false, errors: { form: message } };
    throw e;
  }
}

/* ================================================================== the dish pool */

/** The approved, active dishes of the active MI catalogue, as the guest's own context sees them. */
function miDishes(tx: Tx) {
  return tx
    .select({ id: t.recipes.id, name: t.recipes.name, slot: t.recipes.slot, description: t.recipes.description, position: t.catalogRecipes.position })
    .from(t.catalogRecipes)
    .innerJoin(t.catalogs, eq(t.catalogs.id, t.catalogRecipes.catalogId))
    .innerJoin(t.recipes, eq(t.recipes.id, t.catalogRecipes.recipeId))
    .where(and(eq(t.catalogs.kind, "mi"), eq(t.catalogs.active, true), eq(t.recipes.status, "jovahagyva"), eq(t.recipes.active, true)))
    .orderBy(asc(t.catalogRecipes.position), asc(t.recipes.id));
}

/**
 * The planner's dishes by name, for "what do you not like" – already before the first questionnaire
 * (the database gives only ids, names and slots, and only to a guest on the own-diet path with consent).
 */
async function plannerDishes(tx: Tx): Promise<{ id: number; name: string; slot: Slot }[]> {
  const r = await tx.execute(sql`select id, name, slot from app_planner_dishes()`);
  return (r.rows as { id: number; name: string; slot: Slot }[]).map((x) => ({ id: Number(x.id), name: x.name, slot: x.slot }));
}

export function listPlannerDishes(db: Database, user: AuthUser): Promise<{ id: number; name: string; slot: Slot }[]> {
  return run(db, user, plannerDishes);
}

interface PoolEntry extends Candidate {
  description: string;
  allergens: Allergen[];
  mayContain: Allergen[];
  warnings: string[];
}

interface Pool {
  bySlot: Record<string, PoolEntry[]>;
  byId: Map<number, PoolEntry>;
  /** Recipes of the MI catalogue this guest may not have, with the reason (for the "why not" view). */
  blocked: Map<number, string>;
}

const styleBlocks = (style: DietStyle, categories: string[]) =>
  (style !== "mindenevo" && categories.some((c) => MEAT_CATEGORIES.includes(c))) ||
  (style === "vegetarianus" && categories.some((c) => FISH_CATEGORIES.includes(c)));

/**
 * The dishes the planner may use for this guest: approved, active recipes of the active MI catalogue
 * (read in the guest's own context, so the database decides what is visible), every ingredient with
 * allergen data, no contained allergen or avoided ingredient, severe allergy only with an approved
 * assessment (the same rules as ordering: `judge`), and the diet style.
 */
async function loadPool(tx: Tx, customerId: number, style: DietStyle, disliked: readonly number[] = []): Promise<Pool> {
  const recipes = await miDishes(tx);
  const ids = recipes.map((r) => r.id);
  const items = ids.length
    ? await tx
        .select({
          recipeItemId: t.recipeItems.id,
          recipeId: t.recipeItems.recipeId,
          ingredientId: t.recipeItems.ingredientId,
          amount: t.recipeItems.amount,
          minAmount: t.recipeItems.minAmount,
          maxAmount: t.recipeItems.maxAmount,
          kcal: t.ingredients.kcal,
          protein: t.ingredients.protein,
          carbs: t.ingredients.carbs,
          fat: t.ingredients.fat,
          allergens: t.ingredients.allergens,
          category: t.ingredients.category,
          active: t.ingredients.active,
        })
        .from(t.recipeItems)
        .innerJoin(t.ingredients, eq(t.ingredients.id, t.recipeItems.ingredientId))
        .where(inArray(t.recipeItems.recipeId, ids))
        .orderBy(asc(t.recipeItems.recipeId), asc(t.recipeItems.position), asc(t.recipeItems.id))
    : [];
  const facts = await guestFacts(tx, customerId);
  const severe = facts.allergies.filter((a) => a.severity === "sulyos").map((a) => a.allergen);
  const { cross, severeOk: severeOkOf } = await recipeRisks(tx, ids, severe);
  const traces = await ingredientTraces(tx, items.map((i) => i.ingredientId));

  const pool: Pool = { bySlot: {}, byId: new Map(), blocked: new Map() };
  for (const r of recipes) {
    const lines = items.filter((i) => i.recipeId === r.id);
    if (disliked.includes(r.id)) {
      pool.blocked.set(r.id, "A kérdőívben megjelölted, hogy nem szereted.");
      continue;
    }
    if (lines.length === 0) {
      pool.blocked.set(r.id, "A receptnek nincsenek összetevői.");
      continue;
    }
    if (lines.some((l) => l.allergens === null)) {
      pool.blocked.set(r.id, "Egy összetevőjének hiányzik az allergénadata.");
      continue;
    }
    if (lines.some((l) => !l.active)) {
      pool.blocked.set(r.id, "Egy összetevője inaktív.");
      continue;
    }
    const severeOk = severeOkOf.get(r.id) ?? [];
    const crossContact = cross.filter((c) => c.recipeId === r.id);
    const parts = withTraces(
      lines.map((l) => ({ ingredientId: l.ingredientId, allergens: l.allergens })),
      traces,
    );
    const verdict = judge(facts, parts, { crossContact, severeOk });
    if (verdict.blocked) {
      pool.blocked.set(r.id, verdict.blocked);
      continue;
    }
    const categories = [...new Set(lines.map((l) => l.category).filter(Boolean))];
    if (styleBlocks(style, categories)) {
      pool.blocked.set(r.id, "Nem illik az étrendi irányodhoz.");
      continue;
    }
    const entry: PoolEntry = {
      recipeId: r.id,
      name: r.name,
      slot: r.slot,
      description: r.description,
      categories,
      items: lines.map((l) => ({
        recipeItemId: l.recipeItemId,
        ingredientId: l.ingredientId,
        base: l.amount,
        min: l.minAmount ?? l.amount,
        max: l.maxAmount ?? l.amount,
        per100: { kcal: l.kcal, protein: l.protein, carbs: l.carbs, fat: l.fat },
      })),
      allergens: [...new Set(lines.flatMap((l) => l.allergens ?? []))],
      mayContain: mealTraces(
        parts,
        crossContact.filter((c) => c.risk === "nyomokban").map((c) => c.allergen),
      ),
      warnings: verdict.warnings,
    };
    (pool.bySlot[r.slot] ??= []).push(entry);
    pool.byId.set(r.id, entry);
  }
  return pool;
}

/* ================================================================== reading a plan */

type ProfileRow = typeof t.aiProfiles.$inferSelect;

/** The profile, only if the database lets this guest plan now; otherwise a refusal in words. */
async function plannable(tx: Tx, customerId: number, userId: number): Promise<ProfileRow> {
  const [me] = await tx.select({ path: t.customers.path, trainerId: t.customers.trainerId }).from(t.customers).where(eq(t.customers.id, customerId));
  if (me?.trainerId != null) throw new Refusal("Edzőhöz kapcsolt fiókban az étrendet az edződ készíti.");
  const [p] = await tx.select().from(t.aiProfiles).where(eq(t.aiProfiles.customerId, customerId));
  if (!p) throw new Refusal("Előbb töltsd ki a célokról szóló kérdőívet.");
  if (p.riskFlag) throw new Refusal("A kérdőív alapján nem készítünk automatikus étrendet. Kérd orvos vagy dietetikus tanácsát; az étlapról addig is rendelhetsz.");
  if (!(await consentActive(tx, userId))) throw new Refusal("Az automatikus étrendtervezéshez a hozzájárulásod szükséges.");
  if (String(me?.path) !== "onallo") throw new Refusal("Az önálló étrendtervezés nincs bekapcsolva.");
  if (!(await allowedNow(tx))) throw new Refusal("Most nem tervezhetsz önállóan étrendet.");
  return p;
}

const targetsOf = (p: ProfileRow): MacroTargets => ({ kcal: p.targetKcal, protein: p.targetProtein, carbs: p.targetCarbs, fat: p.targetFat });

export interface AiMealDTO {
  id: number;
  day: Day;
  slot: Slot;
  recipeId: number | null;
  name: string;
  description: string;
  portionFactor: number;
  items: { name: string; amount: number; unit: "g" | "ml" }[];
  nutrition: Per100;
  price: number | null;
  priceIssue: string | null;
  allergens: Allergen[];
  mayContain: Allergen[];
  warnings: string[];
  /** Set when the dish is no longer allowed for this guest (e.g. a new allergy): it must be swapped. */
  blocked: string | null;
}

export interface AiDayDTO {
  day: Day;
  meals: AiMealDTO[];
  total: Per100;
  price: number;
  /** Against the daily targets, with the generation's tolerances (shown, not enforced on edits). */
  check: Pick<DayCheck, "ok" | "problems">;
}

export interface SwapOptionDTO {
  recipeId: number;
  name: string;
  description: string;
  /** At the recipe's base portion. */
  nutrition: Per100;
  price: number | null;
  allergens: Allergen[];
  mayContain: Allergen[];
  warnings: string[];
}

export interface AiPlanDTO {
  id: number;
  title: string;
  status: "piszkozat" | "jovahagyva" | "lejart";
  validFrom: string;
  validTo: string;
  targets: MacroTargets;
  slots: Slot[];
  days: AiDayDTO[];
  week: { total: Per100; price: number; average: Per100 };
  options: Partial<Record<Slot, SwapOptionDTO[]>>;
  portionFactors: number[];
}

async function ownAiDiet(tx: Tx, customerId: number, dietId: number) {
  const [d] = await tx
    .select({
      id: t.diets.id,
      customerId: t.diets.customerId,
      source: t.diets.source,
      status: t.diets.status,
      title: t.diets.title,
      validFrom: t.diets.validFrom,
      validTo: t.diets.validTo,
      kcal: t.diets.targetKcal,
      protein: t.diets.targetProtein,
      carbs: t.diets.targetCarbs,
      fat: t.diets.targetFat,
    })
    .from(t.diets)
    .where(eq(t.diets.id, dietId));
  // Row-level security hides other guests' diets: for them the diet simply does not exist.
  if (!d || d.customerId !== customerId || d.source !== "ai") throw new Refusal("Nincs ilyen saját étrended.");
  if (d.status === "lejart") throw new Refusal("Ez az étrend már le van zárva.");
  return d;
}

async function mealsOf(tx: Tx, dietId: number) {
  const meals = await tx
    .select({ id: t.dietMeals.id, day: t.dietMeals.day, slot: t.dietMeals.slot, name: t.dietMeals.name, recipeId: t.dietMeals.recipeId, portionFactor: t.dietMeals.portionFactor })
    .from(t.dietMeals)
    .where(eq(t.dietMeals.dietId, dietId))
    .orderBy(asc(t.dietMeals.id));
  const ids = meals.map((m) => m.id);
  const items = ids.length
    ? await tx
        .select({
          mealId: t.dietMealItems.mealId,
          recipeItemId: t.dietMealItems.recipeItemId,
          ingredientId: t.dietMealItems.ingredientId,
          amount: t.dietMealItems.amount,
          name: t.ingredients.name,
          unit: t.ingredients.unit,
          kcal: t.ingredients.kcal,
          protein: t.ingredients.protein,
          carbs: t.ingredients.carbs,
          fat: t.ingredients.fat,
          allergens: t.ingredients.allergens,
        })
        .from(t.dietMealItems)
        .innerJoin(t.ingredients, eq(t.ingredients.id, t.dietMealItems.ingredientId))
        .where(inArray(t.dietMealItems.mealId, ids))
        .orderBy(asc(t.dietMealItems.position), asc(t.dietMealItems.id))
    : [];
  return meals.map((m) => ({ ...m, items: items.filter((i) => i.mealId === m.id) }));
}

const nutritionOfRows = (rows: { amount: number; kcal: number; protein: number; carbs: number; fat: number }[]): Per100 =>
  rows.reduce((s, r) => addNutrition(s, { kcal: (r.kcal * r.amount) / 100, protein: (r.protein * r.amount) / 100, carbs: (r.carbs * r.amount) / 100, fat: (r.fat * r.amount) / 100 }), ZERO);

const SLOT_ORDER: Slot[] = ["reggeli", "tizorai", "ebed", "uzsonna", "vacsora"];

async function buildPlan(tx: Tx, customerId: number, dietId: number, pd: PricingData | null): Promise<AiPlanDTO> {
  const d = await ownAiDiet(tx, customerId, dietId);
  const [p] = await tx.select().from(t.aiProfiles).where(eq(t.aiProfiles.customerId, customerId));
  const pool = await loadPool(tx, customerId, p?.dietStyle ?? "mindenevo", p?.dislikedRecipes);
  const meals = await mealsOf(tx, dietId);
  const targets: MacroTargets = { kcal: d.kcal, protein: d.protein, carbs: d.carbs, fat: d.fat };
  const usedSlots = new Set(meals.map((m) => m.slot));
  const slots = SLOT_ORDER.filter((s) => usedSlots.has(s) || (p && slotsFor(p.mealsPerDay).includes(s)));

  // A saved meal no longer in the pool (its recipe changed, the guest's allergies did, …) still shows what it
  // is made of: its own allergens and risks, judged by the same rule – never an empty list.
  const outside = meals.filter((m) => m.recipeId === null || !pool.byId.has(m.recipeId));
  const safetyOf = outside.length
    ? await mealSafety(
        tx,
        await guestFacts(tx, customerId),
        outside.map((m) => m.recipeId).filter((x): x is number => x !== null),
        outside.flatMap((m) => m.items.map((i) => i.ingredientId)),
      )
    : null;

  // A meal whose recipe was withdrawn or changed since it was planned (0018) cannot be ordered: said, not hidden.
  const problems = await mealProblems(
    tx,
    meals.map((m) => m.id),
  );
  const problemText = (id: number) => (problems.has(id) ? `Most nem rendelhető: ${problems.get(id)} – cseréld le, vagy tervezd újra az étkezést.` : null);

  const priceOf = (slot: Slot, items: { ingredientId: number; amount: number }[]) => (pd ? priceDish(pd, slot, items, null) : { price: null, issue: "Az ár most nem számolható." });

  const days: AiDayDTO[] = DAYS.map((day) => {
    const dayMeals = meals.filter((m) => m.day === day).sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));
    const out: AiMealDTO[] = dayMeals.map((m) => {
      const entry = m.recipeId !== null ? pool.byId.get(m.recipeId) : undefined;
      const priced = priceOf(m.slot, m.items);
      return {
        id: m.id,
        day,
        slot: m.slot,
        recipeId: m.recipeId,
        name: m.name,
        description: entry?.description ?? "",
        portionFactor: m.portionFactor,
        items: m.items.map((i) => ({ name: i.name, amount: i.amount, unit: i.unit })),
        nutrition: nutritionOfRows(m.items),
        price: priced.price,
        priceIssue: priced.issue,
        ...(entry
          ? { allergens: entry.allergens, mayContain: entry.mayContain, warnings: entry.warnings, blocked: problemText(m.id) }
          : (() => {
              const own = safetyOf!(m.recipeId, m.items);
              return {
                allergens: own.allergens,
                mayContain: own.mayContain,
                warnings: own.warnings,
                blocked:
                  problemText(m.id) ||
                  (m.recipeId !== null && pool.blocked.get(m.recipeId)) ||
                  own.blocked ||
                  "Ez az étel már nem szerepel a számodra választható kínálatban – cseréld le.",
              };
            })()),
      };
    });
    const total = out.reduce((s, m) => addNutrition(s, m.nutrition), ZERO);
    const check = checkDay(total, targets);
    return { day, meals: out, total, price: out.reduce((s, m) => s + (m.price ?? 0), 0), check: { ok: check.ok, problems: check.problems } };
  });
  const weekTotal = days.reduce((s, x) => addNutrition(s, x.total), ZERO);
  const filled = days.filter((x) => x.meals.length > 0).length || 1;

  const options: AiPlanDTO["options"] = {};
  for (const s of slots) {
    options[s] = (pool.bySlot[s] ?? []).map((c) => {
      const items = portionItems(c, 1);
      return {
        recipeId: c.recipeId,
        name: c.name,
        description: c.description,
        nutrition: mealNutrition(c, items),
        price: priceOf(s, items).price,
        allergens: c.allergens,
        mayContain: c.mayContain,
        warnings: c.warnings,
      };
    });
  }
  return {
    id: d.id,
    title: d.title,
    status: d.status as AiPlanDTO["status"],
    validFrom: d.validFrom,
    validTo: d.validTo,
    targets,
    slots,
    days,
    week: {
      total: weekTotal,
      price: days.reduce((s, x) => s + x.price, 0),
      average: { kcal: weekTotal.kcal / filled, protein: weekTotal.protein / filled, carbs: weekTotal.carbs / filled, fat: weekTotal.fat / filled },
    },
    options,
    portionFactors: [...PORTION_FACTORS],
  };
}

/** One of the guest's own AI plans with nutrition, prices and the dishes they may swap to. */
export async function getAiPlan(db: Database, user: AuthUser, dietId: number): Promise<AiPlanDTO | null> {
  assertRole(user, "ugyfel");
  const pd = await loadPricingData(db, (contextOf(user) as { customerId: number }).customerId).catch(() => null);
  try {
    return await run(db, user, (tx, customerId) => buildPlan(tx, customerId, dietId, pd));
  } catch (e) {
    if (e instanceof Refusal) return null;
    throw e;
  }
}

/* ================================================================== generating and editing */

async function logGeneration(tx: Tx, customerId: number, dietId: number | null, kind: "het" | "nap" | "etkezes", okFlag: boolean, reason: string) {
  await tx.execute(sql`
    insert into ai_generations (customer_id, diet_id, kind, ok, reason, formula_version)
    values (${customerId}, ${dietId}, ${kind}, ${okFlag}, ${reason.slice(0, 500)}, ${FORMULA_VERSION})`);
}

/** A failed generation is recorded for the admin in its own transaction (the refusal rolls the other back). */
async function logFailure(db: Database, user: AuthUser, dietId: number | null, kind: "het" | "nap" | "etkezes", reason: string) {
  await run(db, user, (tx, customerId) => logGeneration(tx, customerId, dietId, kind, false, reason)).catch(() => undefined);
}

/** Writes a plan's meals and their grams in two statements, however many meals there are. */
async function insertMeals(tx: Tx, dietId: number, meals: PlanMeal[]) {
  if (meals.length === 0) return;
  const rows = meals.map((m) => sql`(${dietId}, ${m.day}::day_key, ${m.slot}::meal_slot, ${m.name}, ${m.recipeId}, 'recept'::diet_meal_kind, ${m.portionFactor})`);
  const r = await tx.execute(sql`
    insert into diet_meals (diet_id, day, slot, name, recipe_id, kind, portion_factor)
    values ${sql.join(rows, sql`, `)}
    returning id, day::text as day, slot::text as slot`);
  // A diet has one meal per day and slot (diet_meals_day_slot_uq), so day and slot find each new id.
  const idOf = new Map((r.rows as { id: number; day: string; slot: string }[]).map((x) => [`${x.day}|${x.slot}`, Number(x.id)]));
  const items = meals.flatMap((m) =>
    m.items.map((i, position) => sql`(${idOf.get(`${m.day}|${m.slot}`)!}, ${i.ingredientId}, ${i.amount}, ${position}, ${i.recipeItemId})`),
  );
  if (items.length > 0) await tx.execute(sql`insert into diet_meal_items (meal_id, ingredient_id, amount, position, recipe_item_id) values ${sql.join(items, sql`, `)}`);
}

async function insertItems(tx: Tx, mealId: number, items: PlanMeal["items"]) {
  if (items.length === 0) return;
  const rows = items.map((i, position) => sql`(${mealId}, ${i.ingredientId}, ${i.amount}, ${position}, ${i.recipeItemId})`);
  await tx.execute(sql`insert into diet_meal_items (meal_id, ingredient_id, amount, position, recipe_item_id) values ${sql.join(rows, sql`, `)}`);
}

/** Replaces one meal's dish, portion and grams (the database re-checks the meal on commit). */
async function rewriteMeal(tx: Tx, mealId: number, m: Pick<PlanMeal, "recipeId" | "name" | "portionFactor" | "items">) {
  await tx.execute(sql`delete from diet_meal_items where meal_id = ${mealId}`);
  await tx.execute(sql`update diet_meals set recipe_id = ${m.recipeId}, name = ${m.name}, kind = 'recept'::diet_meal_kind, portion_factor = ${m.portionFactor} where id = ${mealId}`);
  await insertItems(tx, mealId, m.items);
}

export interface GenerateInput {
  /** 1–4 weeks from the first day that can still be ordered. */
  weeks: number;
}

/**
 * Generates a whole week for the guest (repeating over 1–4 weeks, like a trainer's weekly diet) into
 * their single draft: a new draft, or the existing one is rewritten. Nothing inaccurate is saved: if a
 * day cannot meet the tolerances, nothing changes and the failure is recorded for the admin.
 */
export async function generatePlan(db: Database, user: AuthUser, input: GenerateInput, now = Date.now()): Promise<Result<number>> {
  if (!Number.isInteger(input.weeks) || input.weeks < 1 || input.weeks > 4) return fail("1 és 4 hét közötti időszakot választhatsz.");
  const today = todayIso(now);
  const validFrom = addDays(today, ORDER_LEAD_DAYS);
  const validTo = [addDays(validFrom, input.weeks * 7 - 1), addDays(today, ORDER_HORIZON_DAYS)].sort()[0];
  let failure: string | null = null;
  const result = await write(db, user, async (tx, customerId) => {
    const p = await plannable(tx, customerId, user.userId);
    const pool = await loadPool(tx, customerId, p.dietStyle, p.dislikedRecipes);
    const slots = slotsFor(p.mealsPerDay);
    const [{ n }] = (await tx.execute(sql`select count(*)::int as n from ai_generations where customer_id = ${customerId} and kind = 'het'`)).rows as { n: number }[];
    const seed = seedOf(customerId, validFrom, FORMULA_VERSION, p.targetKcal, p.mealsPerDay, n);
    const week = planWeek(DAYS, slots, pool.bySlot, targetsOf(p), { likedCategories: p.likedCategories }, seed);
    if (!week.ok) {
      failure = week.reason ?? "A terv nem készíthető el.";
      throw new Refusal(failure);
    }
    const [draft] = await tx
      .select({ id: t.diets.id })
      .from(t.diets)
      .where(and(eq(t.diets.customerId, customerId), eq(t.diets.source, "ai"), eq(t.diets.status, "piszkozat")))
      .orderBy(desc(t.diets.id))
      .limit(1);
    let dietId: number;
    if (draft) {
      dietId = draft.id;
      await tx.execute(sql`delete from diet_meals where diet_id = ${dietId}`);
      await tx.execute(sql`
        update diets set title = ${AI_DIET_TITLE}, valid_from = ${validFrom}, valid_to = ${validTo}, target_kcal = ${p.targetKcal},
          target_protein = ${p.targetProtein}, target_carbs = ${p.targetCarbs}, target_fat = ${p.targetFat}
        where id = ${dietId}`);
    } else {
      const r = await tx.execute(sql`
        insert into diets (customer_id, trainer_id, title, valid_from, valid_to, target_kcal, target_protein, target_carbs, target_fat, status, source)
        values (${customerId}, null, ${AI_DIET_TITLE}, ${validFrom}, ${validTo}, ${p.targetKcal}, ${p.targetProtein}, ${p.targetCarbs}, ${p.targetFat}, 'piszkozat', 'ai')
        returning id`);
      dietId = Number((r.rows[0] as { id: number }).id);
    }
    await insertMeals(tx, dietId, week.days.flatMap((d) => d.meals));
    await logGeneration(tx, customerId, dietId, "het", true, "");
    return ok(dietId);
  });
  if (!result.ok && failure) await logFailure(db, user, null, "het", failure);
  return result;
}

async function editableMeal(tx: Tx, customerId: number, mealId: number) {
  const [m] = await tx
    .select({ id: t.dietMeals.id, dietId: t.dietMeals.dietId, day: t.dietMeals.day, slot: t.dietMeals.slot, recipeId: t.dietMeals.recipeId, portionFactor: t.dietMeals.portionFactor })
    .from(t.dietMeals)
    .where(eq(t.dietMeals.id, mealId));
  if (!m) throw new Refusal("Nincs ilyen étkezés az étrendedben.");
  const diet = await ownAiDiet(tx, customerId, m.dietId);
  return { ...m, diet };
}

/** The other meals of the day, as planner meals (their own recipe data from the pool, if still allowed). */
async function dayContext(tx: Tx, dietId: number, day: Day, exceptMealId: number | null, pool: Pool) {
  const meals = await mealsOf(tx, dietId);
  const others = meals.filter((m) => m.day === day && m.id !== exceptMealId);
  const othersTotal = others.reduce((s, m) => addNutrition(s, nutritionOfRows(m.items)), ZERO);
  const ctx: WeekContext = { uses: new Map(), previous: {} };
  for (const m of meals) if (m.recipeId !== null && m.day !== day) ctx.uses.set(m.recipeId, (ctx.uses.get(m.recipeId) ?? 0) + 1);
  const prevDay = DAYS[(DAYS.indexOf(day) + 6) % 7];
  for (const m of meals) if (m.day === prevDay && m.recipeId !== null) ctx.previous[m.slot] = m.recipeId;
  void pool;
  return { meals, others, othersTotal, ctx };
}

const shareOf = (targets: MacroTargets, slots: Slot[], slot: Slot): MacroTargets => {
  const f = slotShares(slots.includes(slot) ? slots : [...slots, slot])[slot];
  return { kcal: targets.kcal * f, protein: targets.protein * f, carbs: targets.carbs * f, fat: targets.fat * f };
};

/** Swaps a meal to another allowed dish; its portion and grams are fitted to the rest of the day. */
export function swapMeal(db: Database, user: AuthUser, mealId: number, recipeId: number): Promise<Result<undefined>> {
  return write(db, user, async (tx, customerId) => {
    const p = await plannable(tx, customerId, user.userId);
    const m = await editableMeal(tx, customerId, mealId);
    const pool = await loadPool(tx, customerId, p.dietStyle, p.dislikedRecipes);
    const c = pool.byId.get(recipeId);
    if (!c) throw new Refusal(pool.blocked.get(recipeId) ? `Ez az étel számodra nem választható: ${pool.blocked.get(recipeId)}` : "Ez az étel nem szerepel a számodra választható kínálatban.");
    if (c.slot !== m.slot) throw new Refusal("Ez az étel nem ehhez az étkezéshez való.");
    const { othersTotal, meals } = await dayContext(tx, m.dietId, m.day, m.id, pool);
    const slots = [...new Set(meals.filter((x) => x.day === m.day).map((x) => x.slot))];
    const targets: MacroTargets = { kcal: m.diet.kcal, protein: m.diet.protein, carbs: m.diet.carbs, fat: m.diet.fat };
    const fitted = fitMeal(c, othersTotal, targets, shareOf(targets, slots, m.slot));
    const bad = mealWithinRules(c, { recipeId: c.recipeId, slot: m.slot, ...fitted });
    if (bad) throw new Refusal(bad);
    await rewriteMeal(tx, m.id, { recipeId: c.recipeId, name: c.name, ...fitted });
    return ok(undefined);
  });
}

/** Sets an allowed portion size; every amount becomes the recipe's base × factor (inside its range). */
export function setMealPortion(db: Database, user: AuthUser, mealId: number, factor: number): Promise<Result<undefined>> {
  if (!(PORTION_FACTORS as readonly number[]).includes(factor)) return Promise.resolve(fail("Ilyen adagméret nem választható."));
  return write(db, user, async (tx, customerId) => {
    const p = await plannable(tx, customerId, user.userId);
    const m = await editableMeal(tx, customerId, mealId);
    const pool = await loadPool(tx, customerId, p.dietStyle, p.dislikedRecipes);
    const c = m.recipeId !== null ? pool.byId.get(m.recipeId) : undefined;
    if (!c) throw new Refusal("Ez az étel már nem választható számodra – cseréld le egy másikra.");
    const items = portionItems(c, factor);
    const bad = mealWithinRules(c, { recipeId: c.recipeId, slot: m.slot, portionFactor: factor, items });
    if (bad) throw new Refusal(bad);
    await rewriteMeal(tx, m.id, { recipeId: c.recipeId, name: c.name, portionFactor: factor, items });
    return ok(undefined);
  });
}

/** A different dish for one meal (seeded, avoiding the current one and the week's repeats), fitted to the day. */
export async function regenerateMeal(db: Database, user: AuthUser, mealId: number): Promise<Result<undefined>> {
  let failure: { dietId: number | null; reason: string } | null = null;
  const result = await write(db, user, async (tx, customerId) => {
    const p = await plannable(tx, customerId, user.userId);
    const m = await editableMeal(tx, customerId, mealId);
    const pool = await loadPool(tx, customerId, p.dietStyle, p.dislikedRecipes);
    const options = pool.bySlot[m.slot] ?? [];
    const { othersTotal, meals, ctx } = await dayContext(tx, m.dietId, m.day, m.id, pool);
    const [{ n }] = (await tx.execute(sql`select count(*)::int as n from ai_generations where diet_id = ${m.dietId}`)).rows as { n: number }[];
    const c = pickReplacement(options, m.slot, m.recipeId, ctx, { likedCategories: p.likedCategories }, seedOf(customerId, m.id, n));
    if (!c || (c.recipeId === m.recipeId && options.length <= 1)) {
      failure = { dietId: m.dietId, reason: "Ehhez az étkezéshez nincs másik választható étel." };
      throw new Refusal(failure.reason);
    }
    const slots = [...new Set(meals.filter((x) => x.day === m.day).map((x) => x.slot))];
    const targets: MacroTargets = { kcal: m.diet.kcal, protein: m.diet.protein, carbs: m.diet.carbs, fat: m.diet.fat };
    const fitted = fitMeal(c, othersTotal, targets, shareOf(targets, slots, m.slot));
    await rewriteMeal(tx, m.id, { recipeId: c.recipeId, name: c.name, ...fitted });
    await logGeneration(tx, customerId, m.dietId, "etkezes", true, "");
    return ok(undefined);
  });
  if (!result.ok && failure) await logFailure(db, user, (failure as { dietId: number | null }).dietId, "etkezes", (failure as { reason: string }).reason);
  return result;
}

/** A new combination for one day, tuned to the targets; the other days stay. Nothing inaccurate is saved. */
export async function regenerateDay(db: Database, user: AuthUser, dietId: number, day: string): Promise<Result<undefined>> {
  if (!(DAYS as readonly string[]).includes(day)) return fail("Ismeretlen nap.");
  const d = day as Day;
  let failure: string | null = null;
  const result = await write(db, user, async (tx, customerId) => {
    const p = await plannable(tx, customerId, user.userId);
    const diet = await ownAiDiet(tx, customerId, dietId);
    const pool = await loadPool(tx, customerId, p.dietStyle, p.dislikedRecipes);
    const { meals, ctx } = await dayContext(tx, dietId, d, null, pool);
    const current = meals.filter((m) => m.day === d).sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));
    const slots = current.length ? current.map((m) => m.slot) : slotsFor(p.mealsPerDay);
    const targets: MacroTargets = { kcal: diet.kcal, protein: diet.protein, carbs: diet.carbs, fat: diet.fat };
    const [{ n }] = (await tx.execute(sql`select count(*)::int as n from ai_generations where diet_id = ${dietId}`)).rows as { n: number }[];
    const avoid = new Set([current.map((m) => m.recipeId).join(",")]);
    const r = planDay(d, slots, pool.bySlot, targets, ctx, { likedCategories: p.likedCategories }, seedOf(customerId, dietId, d, n), {}, avoid);
    if (!r.ok) {
      failure = r.reason ?? "A nap nem tervezhető újra.";
      throw new Refusal(failure);
    }
    await tx.execute(sql`delete from diet_meals where diet_id = ${dietId} and day = ${d}::day_key`);
    await insertMeals(tx, dietId, r.meals);
    await logGeneration(tx, customerId, dietId, "nap", true, "");
    return ok(undefined);
  });
  if (!result.ok && failure) await logFailure(db, user, dietId, "nap", failure);
  return result;
}

/**
 * Activates the draft: from now on it is the guest's plan (week view, ordering from the plan). An
 * earlier active AI plan for an overlapping period is shortened to end the day before, or closed.
 * Activation never orders anything.
 */
export function activatePlan(db: Database, user: AuthUser, dietId: number): Promise<Result<undefined>> {
  return write(db, user, async (tx, customerId) => {
    await plannable(tx, customerId, user.userId);
    const d = await ownAiDiet(tx, customerId, dietId);
    if (d.status !== "piszkozat") throw new Refusal("Ez az étrend már aktív.");
    const meals = await mealsOf(tx, dietId);
    if (meals.length === 0) throw new Refusal("Üres étrendet nem lehet aktiválni.");
    const overlapping = await tx
      .select({ id: t.diets.id, source: t.diets.source, title: t.diets.title, validFrom: t.diets.validFrom, validTo: t.diets.validTo })
      .from(t.diets)
      .where(
        and(
          eq(t.diets.customerId, customerId),
          ne(t.diets.id, dietId),
          eq(t.diets.status, "jovahagyva"),
          sql`${t.diets.validFrom} <= ${d.validTo} and ${t.diets.validTo} >= ${d.validFrom}`,
        ),
      );
    for (const o of overlapping) {
      if (o.source !== "ai") throw new Refusal(`Erre az időszakra már van jóváhagyott étrended („${o.title}”, ${o.validFrom} – ${o.validTo}).`);
      if (o.validFrom < d.validFrom) await tx.execute(sql`update diets set valid_to = ${addDays(d.validFrom, -1)} where id = ${o.id}`);
      else await tx.execute(sql`update diets set status = 'lejart' where id = ${o.id}`);
    }
    await tx.execute(sql`update diets set status = 'jovahagyva' where id = ${dietId}`);
    return ok(undefined);
  });
}

/** Closes a plan (draft or active): it disappears from the week view and from ordering. Orders stay. */
export function closePlan(db: Database, user: AuthUser, dietId: number): Promise<Result<undefined>> {
  return write(db, user, async (tx, customerId) => {
    await ownAiDiet(tx, customerId, dietId);
    await tx.execute(sql`update diets set status = 'lejart' where id = ${dietId}`);
    return ok(undefined);
  });
}
