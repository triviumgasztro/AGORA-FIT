import { and, asc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { withContext, type Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import { ALLERGENS, type Allergen } from "@/server/db/schema";
import { CONSENT_VERSION, contextOf, type AuthUser } from "@/server/auth/core";
import { todayIso } from "@/lib/ordering/calendar";
import type { MealSlot } from "@/lib/types";
import { assertRole } from "./access";

/*
 * The guest's own allergies, intolerances and avoided ingredients (docs/4-szakasz-terv.md 3.3 C, E and 3.6).
 *
 * They are health data (GDPR art. 9): they are kept only with the guest's explicit, active consent to the
 * processing of health data, and only the guest writes them – in their own database context, where the
 * database lets a guest touch only their own rows. Every change re-checks the guest's future orders in the
 * database (trigger customer_allergies_recheck): a meal that now clashes is marked "allergia_utkozes" and
 * is not produced until AGORA settles it with the guest.
 */

export type Severity = "intolerancia" | "allergia" | "sulyos";
const SEVERITIES: Severity[] = ["intolerancia", "allergia", "sulyos"];

export interface HealthProfile {
  allergies: Partial<Record<Allergen, Severity>>;
  dislikes: number[];
  /** AGORA's ingredient list, to choose the avoided ones from. */
  ingredients: { id: number; name: string; category: string }[];
  /** The active consent to the processing of health data, if given. */
  consent: { version: string; givenAt: string } | null;
  /** The guest's future meals that clash with what they have recorded. */
  conflicts: { number: string; date: string; slot: MealSlot; name: string }[];
  updatedAt: string | null;
}

export interface HealthInput {
  allergies: Partial<Record<Allergen, Severity>>;
  dislikes: number[];
  /** Given on the page when there is no active consent yet. */
  consent: boolean;
}

export type SaveHealthResult = { ok: true; newConflicts: number; conflicts: number } | { ok: false; errors: string[] };

const run = async <T>(db: Database, user: AuthUser, fn: (tx: Tx, customerId: number) => Promise<T>): Promise<T> => {
  assertRole(user, "ugyfel");
  const ctx = contextOf(user);
  return withContext(db, ctx, (tx) => fn(tx, (ctx as { customerId: number }).customerId));
};

async function activeConsent(tx: Tx, userId: number) {
  const [c] = await tx
    .select({ version: t.consents.version, givenAt: t.consents.givenAt })
    .from(t.consents)
    .where(and(eq(t.consents.userId, userId), eq(t.consents.kind, "egeszsegugyi"), isNull(t.consents.withdrawnAt)));
  return c ? { version: c.version, givenAt: c.givenAt.toISOString() } : null;
}

async function futureConflicts(tx: Tx, customerId: number, today: string) {
  return tx
    .select({ number: t.orders.number, date: t.orderItems.date, slot: t.orderItems.slot, name: t.orderItems.mealName })
    .from(t.orderItems)
    .innerJoin(t.orders, eq(t.orders.id, t.orderItems.orderId))
    .where(and(eq(t.orders.customerId, customerId), eq(t.orderItems.status, "allergia_utkozes"), gte(t.orderItems.date, today)))
    .orderBy(asc(t.orderItems.date));
}

export function getMyHealthProfile(db: Database, user: AuthUser, now: Date | number = Date.now()): Promise<HealthProfile> {
  return run(db, user, async (tx, customerId) => {
    const allergies = await tx
      .select({ allergen: t.customerAllergies.allergen, severity: t.customerAllergies.severity, updatedAt: t.customerAllergies.updatedAt })
      .from(t.customerAllergies)
      .where(eq(t.customerAllergies.customerId, customerId));
    const dislikes = await tx.select({ id: t.customerDislikes.ingredientId }).from(t.customerDislikes).where(eq(t.customerDislikes.customerId, customerId));
    const ingredients = await tx
      .select({ id: t.ingredients.id, name: t.ingredients.name, category: t.ingredients.category })
      .from(t.ingredients)
      .where(eq(t.ingredients.active, true))
      .orderBy(asc(t.ingredients.name));
    const latest = allergies.reduce<Date | null>((m, a) => (!m || a.updatedAt > m ? a.updatedAt : m), null);
    return {
      allergies: Object.fromEntries(allergies.map((a) => [a.allergen, a.severity])),
      dislikes: dislikes.map((d) => d.id),
      ingredients,
      consent: await activeConsent(tx, user.userId),
      conflicts: await futureConflicts(tx, customerId, todayIso(now)),
      updatedAt: latest ? latest.toISOString() : null,
    };
  });
}

/** Untrusted input from the browser: only known allergens, severities and ingredient ids pass. */
export function parseHealthInput(raw: unknown): HealthInput | null {
  const r = raw as Partial<HealthInput> | null;
  if (!r || typeof r !== "object" || !r.allergies || typeof r.allergies !== "object" || !Array.isArray(r.dislikes)) return null;
  const entries = Object.entries(r.allergies);
  if (!entries.every(([a, s]) => (ALLERGENS as readonly string[]).includes(a) && SEVERITIES.includes(s as Severity))) return null;
  if (r.dislikes.length > 200 || !r.dislikes.every((d) => Number.isInteger(d) && d > 0)) return null;
  return { allergies: Object.fromEntries(entries) as HealthInput["allergies"], dislikes: [...new Set(r.dislikes)], consent: r.consent === true };
}

/**
 * Saves the guest's allergies and avoided ingredients as given (what is not given is removed). Returns
 * how many future meals clash now, and how many of them only since this change.
 */
export function saveMyHealthProfile(db: Database, user: AuthUser, raw: unknown, now: Date | number = Date.now()): Promise<SaveHealthResult> {
  const input = parseHealthInput(raw);
  if (!input) return Promise.resolve({ ok: false, errors: ["Hibás adatok."] });
  return run(db, user, (tx, customerId) => applyHealthInput(tx, user.userId, customerId, input, todayIso(now)));
}

/**
 * The save itself, inside the caller's guest transaction (the allergies page, and the planner's
 * questionnaire, which asks the same questions): the same consent rule and the same re-check of orders.
 * A refusal is returned before anything is written, except the consent row (the caller rolls back).
 */
export async function applyHealthInput(tx: Tx, userId: number, customerId: number, input: HealthInput, today: string): Promise<SaveHealthResult> {
  if (!(await activeConsent(tx, userId))) {
    if (!input.consent) return { ok: false, errors: ["A mentéshez szükséges, hogy hozzájárulj az egészségügyi adataid kezeléséhez."] };
    await tx.execute(sql`insert into consents (user_id, kind, version) values (${userId}, 'egeszsegugyi', ${CONSENT_VERSION})`);
  }
  if (input.dislikes.length > 0) {
    const [known] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.ingredients).where(inArray(t.ingredients.id, input.dislikes));
    if (known.n !== input.dislikes.length) return { ok: false, errors: ["Ismeretlen alapanyag."] };
  }
  const before = (await futureConflicts(tx, customerId, today)).length;

  const current = await tx
    .select({ allergen: t.customerAllergies.allergen, severity: t.customerAllergies.severity })
    .from(t.customerAllergies)
    .where(eq(t.customerAllergies.customerId, customerId));
  const had = new Map(current.map((c) => [c.allergen, c.severity]));
  for (const [allergen, severity] of had) {
    if (!input.allergies[allergen]) await tx.execute(sql`delete from customer_allergies where customer_id = ${customerId} and allergen = ${allergen}`);
    else if (input.allergies[allergen] !== severity)
      await tx.execute(sql`update customer_allergies set severity = ${input.allergies[allergen]}::allergy_severity, updated_at = now()
        where customer_id = ${customerId} and allergen = ${allergen}`);
  }
  for (const [allergen, severity] of Object.entries(input.allergies) as [Allergen, Severity][]) {
    if (!had.has(allergen))
      await tx.execute(sql`insert into customer_allergies (customer_id, allergen, severity) values (${customerId}, ${allergen}::allergen, ${severity}::allergy_severity)`);
  }

  const oldDislikes = new Set((await tx.select({ id: t.customerDislikes.ingredientId }).from(t.customerDislikes).where(eq(t.customerDislikes.customerId, customerId))).map((d) => d.id));
  for (const id of oldDislikes) if (!input.dislikes.includes(id)) await tx.execute(sql`delete from customer_dislikes where customer_id = ${customerId} and ingredient_id = ${id}`);
  for (const id of input.dislikes) if (!oldDislikes.has(id)) await tx.execute(sql`insert into customer_dislikes (customer_id, ingredient_id) values (${customerId}, ${id})`);

  const after = (await futureConflicts(tx, customerId, today)).length;
  return { ok: true, conflicts: after, newConflicts: Math.max(0, after - before) };
}
