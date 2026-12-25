import { sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import type { AuthUser } from "@/server/auth/core";
import type { Slot } from "@/lib/diet-editor";
import { ACTIVITY_FACTOR, suggestedActivity, type Activity, type TargetReviewStatus, type WorkType } from "@/lib/ai-planner/targets";
import { adminRead, adminWrite, ok, type Result } from "./admin-common";

/*
 * The admin's view of self-service (MI) planning (docs/ai-etrendtervezes.md): which guests plan for
 * themselves and what they ordered, which generations failed (and why: usually a narrow MI catalogue),
 * and whether the MI catalogue's dishes have what the planner needs. Read only; the dishes are managed
 * on the existing catalogue and recipe pages. No questionnaire answers are shown here: only the goal,
 * the computed targets and whether planning is paused.
 */

export interface AiGuestRow {
  customerId: number;
  name: string;
  email: string;
  path: "onallo" | "rendeles" | "edzoi" | null;
  hasTrainer: boolean;
  consent: boolean;
  goal: string | null;
  mealsPerDay: number | null;
  targetKcal: number | null;
  /** Planning paused by the questionnaire's risk check (no reasons are stored). */
  paused: boolean;
  /** The professional review of the targets (0025). */
  targetReview: TargetReviewStatus | null;
  profileUpdatedAt: string | null;
  activePlan: { id: number; validFrom: string; validTo: string } | null;
  hasDraft: boolean;
  lastGeneration: { ok: boolean; at: string } | null;
  orders: number;
  aiOrders: number;
  lastOrder: { id: number; number: string; date: string; status: string } | null;
}

export interface FailedGenerationRow {
  id: number;
  at: string;
  customerId: number;
  name: string;
  kind: string;
  reason: string;
  formulaVersion: string;
}

export interface MiCatalogCheck {
  catalogs: { id: number; name: string; active: boolean }[];
  recipes: {
    catalogId: number;
    recipeId: number;
    name: string;
    slot: Slot;
    status: string;
    active: boolean;
    /** At the base portion (the recipe's own amounts). */
    nutrition: { kcal: number; protein: number; carbs: number; fat: number };
    allergens: string[];
    crossContact: string[];
    problems: string[];
    usedInPlans: number;
  }[];
  /** Approved, active dishes per meal (what the planner can choose from). */
  perSlot: Partial<Record<Slot, number>>;
}

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v === null || v === undefined ? null : String(v));

export function listAiGuests(db: Database, user: AuthUser): Promise<AiGuestRow[]> {
  return adminRead(db, user, async (tx) => {
    const r = await tx.execute(sql`
      select c.id, u.last_name, u.first_name, u.email, c.path::text as path, c.trainer_id is not null as has_trainer,
        exists (select 1 from consents k where k.user_id = u.id and k.kind = 'mi_tervezes' and k.withdrawn_at is null) as consent,
        p.goal, p.meals_per_day, p.target_kcal, coalesce(p.risk_flag, false) as paused, p.updated_at as profile_updated_at, p.target_review,
        (select json_build_object('id', d.id, 'validFrom', d.valid_from, 'validTo', d.valid_to) from diets d
          where d.customer_id = c.id and d.source = 'ai' and d.status = 'jovahagyva' and d.valid_to >= current_date
          order by d.valid_from limit 1) as active_plan,
        exists (select 1 from diets d where d.customer_id = c.id and d.source = 'ai' and d.status = 'piszkozat') as has_draft,
        (select json_build_object('ok', g.ok, 'at', g.created_at) from ai_generations g where g.customer_id = c.id order by g.id desc limit 1) as last_generation,
        (select count(*)::int from orders o where o.customer_id = c.id) as orders,
        (select count(*)::int from orders o join diets d on d.id = o.diet_id where o.customer_id = c.id and d.source = 'ai') as ai_orders,
        (select json_build_object('id', o.id, 'number', o.number, 'date', o.created_at, 'status', o.status) from orders o
          where o.customer_id = c.id order by o.id desc limit 1) as last_order
      from customers c
      join users u on u.id = c.user_id
      left join ai_profiles p on p.customer_id = c.id
      where c.path = 'onallo' or p.id is not null or exists (select 1 from diets d where d.customer_id = c.id and d.source = 'ai')
      order by u.last_name, u.first_name`);
    return (r.rows as Row[]).map((x) => {
      const last = x.last_order as { id: number; number: string; date: string; status: string } | null;
      const gen = x.last_generation as { ok: boolean; at: string } | null;
      return {
        customerId: Number(x.id),
        name: `${x.last_name} ${x.first_name}`,
        email: String(x.email),
        path: (x.path ?? null) as AiGuestRow["path"],
        hasTrainer: Boolean(x.has_trainer),
        consent: Boolean(x.consent),
        goal: (x.goal as string | null) ?? null,
        mealsPerDay: x.meals_per_day === null ? null : Number(x.meals_per_day),
        targetKcal: x.target_kcal === null ? null : Number(x.target_kcal),
        paused: Boolean(x.paused),
        targetReview: (x.target_review ?? null) as TargetReviewStatus | null,
        profileUpdatedAt: iso(x.profile_updated_at),
        activePlan: (x.active_plan as AiGuestRow["activePlan"]) ?? null,
        hasDraft: Boolean(x.has_draft),
        lastGeneration: gen ? { ok: Boolean(gen.ok), at: String(gen.at) } : null,
        orders: Number(x.orders),
        aiOrders: Number(x.ai_orders),
        lastOrder: last ? { ...last, date: String(last.date) } : null,
      };
    });
  });
}

export function listFailedGenerations(db: Database, user: AuthUser, limit = 50): Promise<FailedGenerationRow[]> {
  return adminRead(db, user, async (tx) => {
    const r = await tx.execute(sql`
      select g.id, g.created_at, g.customer_id, u.last_name, u.first_name, g.kind, g.reason, g.formula_version
      from ai_generations g join customers c on c.id = g.customer_id join users u on u.id = c.user_id
      where not g.ok order by g.id desc limit ${Math.max(1, Math.min(200, Math.trunc(limit)))}`);
    return (r.rows as Row[]).map((x) => ({
      id: Number(x.id),
      at: iso(x.created_at) ?? "",
      customerId: Number(x.customer_id),
      name: `${x.last_name} ${x.first_name}`,
      kind: String(x.kind),
      reason: String(x.reason ?? ""),
      formulaVersion: String(x.formula_version),
    }));
  });
}

/** What the planner needs from each MI dish: approved and active, ingredients with allergen data, active ingredients, gram ranges. */
export function checkMiCatalog(db: Database, user: AuthUser): Promise<MiCatalogCheck> {
  return adminRead(db, user, async (tx) => {
    const cats = await tx.execute(sql`select id, name, active from catalogs where kind = 'mi' order by id`);
    const rows = await tx.execute(sql`
      select cr.catalog_id, r.id, r.name, r.slot::text as slot, r.status::text as status, r.active,
        coalesce(sum(ri.amount * i.kcal / 100), 0) as kcal, coalesce(sum(ri.amount * i.protein / 100), 0) as protein,
        coalesce(sum(ri.amount * i.carbs / 100), 0) as carbs, coalesce(sum(ri.amount * i.fat / 100), 0) as fat,
        count(ri.id)::int as items,
        count(*) filter (where ri.id is not null and i.allergens is null)::int as unknown_allergens,
        count(*) filter (where ri.id is not null and not i.active)::int as inactive,
        count(*) filter (where ri.id is not null and ri.min_amount is null and ri.max_amount is null)::int as fixed,
        (select coalesce(array_agg(distinct a order by a), '{}') from recipe_items ri2 join ingredients i2 on i2.id = ri2.ingredient_id,
          unnest(coalesce(i2.allergens, '{}')) a where ri2.recipe_id = r.id)::text[] as allergens,
        (select coalesce(array_agg(distinct a order by a), '{}') from (
          select x.allergen::text as a from recipe_cross_contact x where x.recipe_id = r.id and x.risk = 'nyomokban'
          union select y.allergen::text from recipe_items ri3 join ingredient_cross_contact y on y.ingredient_id = ri3.ingredient_id
          where ri3.recipe_id = r.id and y.risk = 'nyomokban') tr)::text[] as cross_contact,
        (select count(distinct m.diet_id)::int from diet_meals m join diets d on d.id = m.diet_id
          where m.recipe_id = r.id and d.source = 'ai' and d.status in ('piszkozat', 'jovahagyva')) as used
      from catalog_recipes cr
      join catalogs c on c.id = cr.catalog_id and c.kind = 'mi'
      join recipes r on r.id = cr.recipe_id
      left join recipe_items ri on ri.recipe_id = r.id
      left join ingredients i on i.id = ri.ingredient_id
      group by cr.catalog_id, cr.position, r.id
      order by cr.catalog_id, r.slot, cr.position, r.id`);
    const recipes = (rows.rows as Row[]).map((x) => {
      const problems: string[] = [];
      if (x.status !== "jovahagyva") problems.push("Nincs jóváhagyva – a tervező nem választhatja.");
      if (!x.active) problems.push("Inaktív recept.");
      if (Number(x.items) === 0) problems.push("Nincsenek összetevői.");
      if (Number(x.unknown_allergens) > 0) problems.push(`${x.unknown_allergens} összetevőjének hiányzik az allergénadata – a tervező kihagyja.`);
      if (Number(x.inactive) > 0) problems.push(`${x.inactive} összetevője inaktív – a tervező kihagyja.`);
      if (Number(x.items) > 0 && Number(x.fixed) === Number(x.items)) problems.push("Egyik összetevőnek sincs grammtartománya: csak adagszorzóval igazítható.");
      return {
        catalogId: Number(x.catalog_id),
        recipeId: Number(x.id),
        name: String(x.name),
        slot: x.slot as Slot,
        status: String(x.status),
        active: Boolean(x.active),
        nutrition: { kcal: Number(x.kcal), protein: Number(x.protein), carbs: Number(x.carbs), fat: Number(x.fat) },
        allergens: (x.allergens as string[]) ?? [],
        crossContact: (x.cross_contact as string[]) ?? [],
        problems,
        usedInPlans: Number(x.used),
      };
    });
    const activeCats = new Set((cats.rows as Row[]).filter((c) => c.active).map((c) => Number(c.id)));
    const perSlot: Partial<Record<Slot, number>> = {};
    const counted = new Set<number>();
    for (const r of recipes) {
      if (!activeCats.has(r.catalogId) || r.status !== "jovahagyva" || !r.active || r.problems.some((p) => /kihagyja|Nincsenek/.test(p))) continue;
      if (counted.has(r.recipeId)) continue;
      counted.add(r.recipeId);
      perSlot[r.slot] = (perSlot[r.slot] ?? 0) + 1;
    }
    return {
      catalogs: (cats.rows as Row[]).map((c) => ({ id: Number(c.id), name: String(c.name), active: Boolean(c.active) })),
      recipes,
      perSlot,
    };
  });
}

/* ================================================================== the targets' professional review (0025) */

export interface AiReviewSettings {
  /** The range of daily energy targets accepted without a person; null: not set (every target is reviewed). */
  kcalMin: number | null;
  kcalMax: number | null;
  basis: string;
  updatedAt: string | null;
  updatedBy: string | null;
}

/**
 * One guest's targets waiting for (or given) a decision: the inputs of the formula and its steps, so the reviewer can
 * follow the number. The questionnaire's health answers are not stored, so they are not shown.
 */
export interface AiReviewRow {
  customerId: number;
  name: string;
  email: string;
  status: TargetReviewStatus;
  reasons: string[];
  sex: string;
  age: number;
  heightCm: number;
  weightKg: number;
  targetWeightKg: number | null;
  bmi: number;
  goal: string;
  activity: Activity;
  activityFactor: number;
  supportedActivity: Activity;
  workType: WorkType;
  trainingPerWeek: number;
  bmr: number;
  tdee: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  formulaVersion: string;
  profileUpdatedAt: string;
  /** An AI plan saved before the review rule (0025) or the profile's last change: still in force. */
  hasActivePlan: boolean;
  note: string;
  decidedAt: string | null;
  decidedBy: string | null;
}

export function getAiReview(db: Database, user: AuthUser): Promise<{ settings: AiReviewSettings; rows: AiReviewRow[] }> {
  return adminRead(db, user, async (tx) => {
    const [s] = (
      await tx.execute(sql`select s.auto_kcal_min, s.auto_kcal_max, s.basis, s.updated_at, u.last_name || ' ' || u.first_name as by
        from ai_target_review_settings s left join users u on u.id = s.updated_by where s.id = 1`)
    ).rows as Row[];
    const r = await tx.execute(sql`
      select c.id, u.last_name, u.first_name, u.email, p.target_review, p.target_review_reasons, p.sex, p.age, p.height_cm, p.weight_kg,
        p.target_weight_kg, p.goal, p.activity, p.work_type, p.training_per_week, p.bmr, p.tdee, p.target_kcal, p.target_protein,
        p.target_carbs, p.target_fat, p.formula_version, p.updated_at, p.target_review_note, p.target_reviewed_at,
        ru.last_name || ' ' || ru.first_name as reviewer,
        exists (select 1 from diets d where d.customer_id = c.id and d.source = 'ai' and d.status = 'jovahagyva' and d.valid_to >= current_date) as active_plan
      from ai_profiles p join customers c on c.id = p.customer_id join users u on u.id = c.user_id
      left join users ru on ru.id = p.target_reviewed_by
      where not p.risk_flag and p.target_review <> 'nem_kell'
      order by (p.target_review = 'felulvizsgalatra_var') desc, p.updated_at desc
      limit 200`);
    const rows = (r.rows as Row[]).map((x): AiReviewRow => {
      const activity = x.activity as Activity;
      const work = x.work_type as WorkType;
      const heightCm = Number(x.height_cm);
      const weightKg = Number(x.weight_kg);
      return {
        customerId: Number(x.id),
        name: `${x.last_name} ${x.first_name}`,
        email: String(x.email),
        status: x.target_review as TargetReviewStatus,
        reasons: (x.target_review_reasons as string[]) ?? [],
        sex: String(x.sex),
        age: Number(x.age),
        heightCm,
        weightKg,
        targetWeightKg: x.target_weight_kg === null ? null : Number(x.target_weight_kg),
        bmi: Math.round((weightKg / (heightCm / 100) ** 2) * 10) / 10,
        goal: String(x.goal),
        activity,
        activityFactor: ACTIVITY_FACTOR[activity],
        supportedActivity: suggestedActivity(work, Number(x.training_per_week)),
        workType: work,
        trainingPerWeek: Number(x.training_per_week),
        bmr: Number(x.bmr),
        tdee: Number(x.tdee),
        kcal: Number(x.target_kcal),
        protein: Number(x.target_protein),
        carbs: Number(x.target_carbs),
        fat: Number(x.target_fat),
        formulaVersion: String(x.formula_version),
        profileUpdatedAt: iso(x.updated_at)!,
        hasActivePlan: Boolean(x.active_plan),
        note: String(x.target_review_note ?? ""),
        decidedAt: iso(x.target_reviewed_at),
        decidedBy: (x.reviewer as string | null) ?? null,
      };
    });
    return {
      settings: {
        kcalMin: s.auto_kcal_min === null ? null : Number(s.auto_kcal_min),
        kcalMax: s.auto_kcal_max === null ? null : Number(s.auto_kcal_max),
        basis: String(s.basis ?? ""),
        updatedAt: s.basis ? iso(s.updated_at) : null,
        updatedBy: (s.by as string | null) ?? null,
      },
      rows,
    };
  });
}

/** Records the range of automatically accepted targets and its basis; returns how many profiles were evaluated again. */
export function setAiReviewSettings(db: Database, user: AuthUser, kcalMin: number | null, kcalMax: number | null, basis: string): Promise<Result<number>> {
  return adminWrite(db, user, async (tx) => {
    const r = await tx.execute(sql`select app_ai_review_settings_set(${kcalMin}, ${kcalMax}, ${basis.trim().slice(0, 450)}) as n`);
    return ok(Number((r.rows[0] as { n: number }).n));
  });
}

/** The admin's decision on one guest's targets (the database checks the role, the state and the basis). */
export function decideAiTargets(db: Database, user: AuthUser, customerId: number, approve: boolean, basis: string): Promise<Result<undefined>> {
  return adminWrite(db, user, async (tx) => {
    await tx.execute(sql`select app_ai_target_review_decide(${customerId}, ${approve}, ${basis.trim().slice(0, 450)})`);
    return ok(undefined);
  });
}
