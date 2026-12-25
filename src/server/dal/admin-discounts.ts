import { eq, sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import type { Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import type { AuthUser } from "@/server/auth/core";
import type { DiscountRuleType } from "@/lib/ordering/discounts";
import { adminRead, adminWrite, fail, ok, type Result } from "./admin-common";
import { MAX_COUPON_RATE } from "./admin-edzok";

/*
 * The admin's discount rules (2026-12-25, 0027). Lists every rule (the trainers' coupons too) with its use, edits the
 * values with a required basis (the database logs every change, old and new), creates a general coupon or a daily
 * rule, switches rules on and off. A rule is never deleted, and its identity (key, type, trainer) does not change.
 *
 * Combining: decision D8 – no stacking at launch – stays. The database refuses switching stacking on (0027), so for
 * now no two discounts combine: an order gets the single best one. What a rule may be combined with can be recorded,
 * but it takes effect only if stacking is ever allowed (by a separate business decision and a migration).
 *
 * Placed orders keep their prices and discount lines (0023): a change here applies to new orders only.
 */

export const DISCOUNT_TYPES: DiscountRuleType[] = ["elore_fizetett_heti", "napi", "edzoi_ajanlas", "kupon"];
export const DISCOUNT_TYPE_LABEL: Record<DiscountRuleType, string> = {
  elore_fizetett_heti: "Előre fizetett heti",
  napi: "Napi",
  edzoi_ajanlas: "Edzői ajánlás",
  kupon: "Kupon",
};

export interface DiscountRuleRow {
  id: number;
  key: string;
  type: DiscountRuleType;
  label: string;
  kind: "szazalek" | "fix";
  value: number;
  active: boolean;
  validFrom: string | null;
  validTo: string | null;
  conditions: { minBasket?: number; minDaysPerWeek?: number; minMealsPerDay?: number; weekdays?: string[]; slots?: string[] };
  code: string | null;
  combinableWith: DiscountRuleType[];
  priority: number;
  maxUses: number | null;
  maxUsesPerCustomer: number | null;
  trainer: string | null;
  scope: string;
  /** Orders (not cancelled) that carry this discount. */
  usedOn: number;
}

export interface DiscountSettingsView {
  /** Decision D8: off at launch (the database refuses switching it on, 0027). */
  stackingEnabled: boolean;
  maxTotalRate: number;
  floorAtIngredientCost: boolean;
}

export function listDiscountRules(db: Database, user: AuthUser): Promise<{ rules: DiscountRuleRow[]; settings: DiscountSettingsView }> {
  return adminRead(db, user, async (tx) => {
    const rules = (
      await tx.execute(sql`
        select r.id, r.key, r.type::text as type, r.label, r.kind::text as kind, r.value::float8 as value, r.active,
               r.valid_from::text as "validFrom", r.valid_to::text as "validTo", r.conditions, r.code, r.combinable_with as "combinableWith",
               r.priority, r.max_uses as "maxUses", r.max_uses_per_customer as "maxUsesPerCustomer", r.scope::text as scope,
               tr.display_name as trainer,
               (select count(distinct d.order_id) from order_discounts d join orders o on o.id = d.order_id
                where d.rule_id = r.id and o.status::text <> 'lemondva')::int as "usedOn"
        from discount_rules r left join trainers tr on tr.id = r.trainer_id
        order by r.active desc, r.priority, r.id`)
    ).rows as unknown as DiscountRuleRow[];
    const [s] = await tx.select().from(t.discountSettings).where(eq(t.discountSettings.id, 1));
    const settings = s
      ? { stackingEnabled: s.stackingEnabled, maxTotalRate: s.maxTotalRate, floorAtIngredientCost: s.floorAtIngredientCost }
      : { stackingEnabled: false, maxTotalRate: 0.25, floorAtIngredientCost: true };
    return { rules: rules.map((r) => ({ ...r, value: Number(r.value) })), settings };
  });
}

/** Whether two rules would combine on one order: only with stacking on, and only if each lists the other's type. */
export function combinesNow(stackingEnabled: boolean, a: Pick<DiscountRuleRow, "type" | "combinableWith">, b: Pick<DiscountRuleRow, "type" | "combinableWith">) {
  return stackingEnabled && a.combinableWith.includes(b.type) && b.combinableWith.includes(a.type);
}

export interface DiscountRuleInput {
  label: string;
  /** Percent (1–100) for "szazalek", HUF for "fix". */
  amount: number;
  active: boolean;
  validFrom: string | null;
  validTo: string | null;
  priority: number;
  maxUses: number | null;
  maxUsesPerCustomer: number | null;
  minBasket: number | null;
  minDaysPerWeek: number | null;
  minMealsPerDay: number | null;
  combinableWith: string[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validate(input: DiscountRuleInput, kind: "szazalek" | "fix"): string | null {
  if (!input.label.trim() || input.label.trim().length > 120) return "Adj meg megnevezést (legfeljebb 120 karakter).";
  if (!Number.isFinite(input.amount)) return "Add meg a kedvezmény mértékét.";
  if (kind === "szazalek" && (input.amount < 1 || input.amount > 100)) return "A százalékos kedvezmény 1 és 100% között lehet.";
  if (kind === "fix" && (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 100_000)) return "A fix kedvezmény 1 és 100 000 Ft közötti egész szám legyen.";
  if ((input.validFrom && !DATE_RE.test(input.validFrom)) || (input.validTo && !DATE_RE.test(input.validTo))) return "Hibás dátum.";
  if (input.validFrom && input.validTo && input.validFrom > input.validTo) return "Az érvényesség vége nem lehet a kezdete előtt.";
  if (!Number.isInteger(input.priority) || input.priority < 0 || input.priority > 1000) return "A sorrend 0 és 1000 közötti egész szám legyen.";
  for (const v of [input.maxUses, input.maxUsesPerCustomer, input.minBasket])
    if (v !== null && (!Number.isInteger(v) || v < 1)) return "A korlátok pozitív egész számok legyenek, vagy maradjanak üresen.";
  if (input.minDaysPerWeek !== null && (!Number.isInteger(input.minDaysPerWeek) || input.minDaysPerWeek < 1 || input.minDaysPerWeek > 7))
    return "A heti napok száma 1 és 7 között lehet.";
  if (input.minMealsPerDay !== null && (!Number.isInteger(input.minMealsPerDay) || input.minMealsPerDay < 1 || input.minMealsPerDay > 5))
    return "A napi étkezések száma 1 és 5 között lehet.";
  if (input.combinableWith.some((c) => !(DISCOUNT_TYPES as string[]).includes(c))) return "Ismeretlen kedvezménytípus.";
  return null;
}

const toValues = (input: DiscountRuleInput, kind: "szazalek" | "fix", keep: DiscountRuleRow["conditions"] = {}) => {
  const conditions: DiscountRuleRow["conditions"] = { ...keep };
  for (const [k, v] of [
    ["minBasket", input.minBasket],
    ["minDaysPerWeek", input.minDaysPerWeek],
    ["minMealsPerDay", input.minMealsPerDay],
  ] as const) {
    if (v === null) delete conditions[k];
    else conditions[k] = v;
  }
  return {
    label: input.label.trim(),
    value: kind === "szazalek" ? Math.round(input.amount * 100) / 10_000 : input.amount,
    active: input.active,
    validFrom: input.validFrom,
    validTo: input.validTo,
    priority: input.priority,
    maxUses: input.maxUses,
    maxUsesPerCustomer: input.maxUsesPerCustomer,
    conditions,
    combinableWith: [...new Set(input.combinableWith)] as DiscountRuleType[],
  };
};

async function setNote(tx: Tx, basis: string) {
  await tx.execute(sql`select set_config('app.change_note', ${basis.trim().slice(0, 450)}, true)`);
}

/** Changes a rule's values (not its identity). The basis is required; the database logs the change. */
export function updateDiscountRule(db: Database, user: AuthUser, id: number, input: DiscountRuleInput, basis: string): Promise<Result<undefined>> {
  if (!basis.trim()) return Promise.resolve(fail("Add meg a módosítás okát (pl. üzleti döntés, dátum)."));
  return adminWrite(db, user, async (tx) => {
    const [r] = await tx
      .select({ kind: t.discountRules.kind, conditions: t.discountRules.conditions, trainerId: t.discountRules.trainerId })
      .from(t.discountRules)
      .where(eq(t.discountRules.id, id));
    if (!r) return fail("Nincs ilyen kedvezményszabály.");
    const error = validate(input, r.kind);
    if (error) return fail(error);
    if (r.trainerId !== null && r.kind === "szazalek" && input.amount > MAX_COUPON_RATE * 100)
      return fail(`Edzői kupon legfeljebb ${MAX_COUPON_RATE * 100}% lehet.`);
    await setNote(tx, basis);
    await tx.update(t.discountRules).set(toValues(input, r.kind, r.conditions)).where(eq(t.discountRules.id, id));
    return ok(undefined);
  });
}

/**
 * A new rule: a general coupon (with a code, for every guest) or a daily rule (no code; its conditions decide). The
 * prepaid weekly and the trainer-referral rules exist once each; a trainer's coupon is made on the trainer's page.
 */
export function createDiscountRule(
  db: Database,
  user: AuthUser,
  type: "kupon" | "napi",
  kind: "szazalek" | "fix",
  code: string | null,
  input: DiscountRuleInput,
  basis: string,
): Promise<Result<number>> {
  if (!basis.trim()) return Promise.resolve(fail("Add meg a létrehozás okát (pl. üzleti döntés, kampány)."));
  if (type !== "kupon" && type !== "napi") return Promise.resolve(fail("Itt kupon vagy napi kedvezmény hozható létre."));
  if (kind !== "szazalek" && kind !== "fix") return Promise.resolve(fail("Ismeretlen kedvezményfajta."));
  const error = validate(input, kind);
  if (error) return Promise.resolve(fail(error));
  const c = code?.trim().toUpperCase() || null;
  if (type === "kupon" && (!c || !/^[A-Z0-9-]{4,20}$/.test(c))) return Promise.resolve(fail("A kuponkód 4–20 karakter: nagybetű, szám és kötőjel."));
  if (type === "napi" && c) return Promise.resolve(fail("A napi kedvezményhez nem tartozik kód."));
  return adminWrite(db, user, async (tx) => {
    if (c) {
      const [clash] = await tx.select({ id: t.trainerCodes.id }).from(t.trainerCodes).where(eq(t.trainerCodes.code, c));
      if (clash) return fail("Ez a kód már ajánlói kódként foglalt.");
    }
    await setNote(tx, basis);
    const key = type === "kupon" ? `kupon-${c!.toLowerCase()}` : `napi-${Date.now().toString(36)}`;
    const [row] = await tx
      .insert(t.discountRules)
      .values({ key, type, kind, code: c, scope: "etel", createdBy: user.userId, ...toValues(input, kind) })
      .returning({ id: t.discountRules.id });
    return ok(row.id);
  });
}

/** The change log of the rules, newest first (from the database's own log). */
export function discountRuleLog(db: Database, user: AuthUser, limit = 30) {
  return adminRead(db, user, async (tx) =>
    (
      await tx.execute(sql`
        select l.id, l.created_at as "at", l.action, l.details, nullif(btrim(coalesce(u.last_name, '') || ' ' || coalesce(u.first_name, '')), '') as who
        from audit_log l left join users u on u.id = l.user_id
        where l.entity = 'discount_rules' order by l.id desc limit ${limit}`)
    ).rows.map((r) => {
      const x = r as { id: number; at: Date | string; action: string; details: { label?: string; kind?: "szazalek" | "fix"; changes?: Record<string, { old: unknown; new: unknown }>; note?: string }; who: string | null };
      return { ...x, at: new Date(x.at).toISOString() };
    }),
  );
}
