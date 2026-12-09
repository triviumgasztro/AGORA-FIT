import { and, asc, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { withContext, type Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import { contextOf, type AuthUser } from "@/server/auth/core";
import type { DietPlan } from "@/lib/types";
import type { PastOrder } from "@/data/customer";
import type { Allergen } from "@/server/db/schema";
import { ForbiddenError, assertRole } from "./access";
import { loadDiet, toPastOrders } from "./customer";
import { dbMessage, fail, ok, type Result } from "./admin-common";

/*
 * A trainer sees only the customers assigned to them: name, e-mail, phone, diets
 * and orders – read-only. No delivery address, no purchase prices. The same rule
 * is enforced by the database (role agora_app, row-level security).
 */

const run = async <T>(db: Database, user: AuthUser, fn: (tx: Tx, trainerId: number) => Promise<T>): Promise<T> => {
  assertRole(user, "edzo");
  const ctx = contextOf(user);
  return withContext(db, ctx, (tx) => fn(tx, (ctx as { trainerId: number }).trainerId));
};

/** Reads in the trainer's own database context. Throws ForbiddenError for anyone else. */
export const trainerRead = run;

/** A change in the trainer's context; a refusal by the database comes back as { ok: false }. */
export async function trainerWrite<T>(db: Database, user: AuthUser, fn: (tx: Tx, trainerId: number) => Promise<Result<T>>): Promise<Result<T>> {
  assertRole(user, "edzo");
  try {
    return await run(db, user, fn);
  } catch (e) {
    const message = dbMessage(e);
    if (message) return fail(message);
    throw e;
  }
}

/** Throws unless the customer is assigned to this trainer. */
export async function assertAssigned(tx: Tx, trainerId: number, customerId: number) {
  const [row] = await tx
    .select({ id: t.customers.id })
    .from(t.customers)
    .where(and(eq(t.customers.id, customerId), eq(t.customers.trainerId, trainerId)));
  if (!row) throw new ForbiddenError("Ez az ügyfél nincs hozzád rendelve.");
}

export interface TrainerCustomerDTO {
  customerId: number;
  name: string;
  email: string;
  phone: string;
  linkedAt: string | null;
  orderCount: number;
}

export function listMyCustomers(db: Database, user: AuthUser): Promise<TrainerCustomerDTO[]> {
  return run(db, user, myCustomers);
}

async function myCustomers(tx: Tx, trainerId: number): Promise<TrainerCustomerDTO[]> {
  {
    const rows = await tx
      .select({
        customerId: t.customers.id,
        lastName: t.users.lastName,
        firstName: t.users.firstName,
        email: t.users.email,
        phone: t.customers.phone,
        linkedAt: t.customers.trainerLinkedAt,
        orderCount: count(t.orders.id),
      })
      .from(t.customers)
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .leftJoin(t.orders, eq(t.orders.customerId, t.customers.id))
      .where(eq(t.customers.trainerId, trainerId))
      .groupBy(t.customers.id, t.users.id)
      .orderBy(asc(t.users.lastName), asc(t.users.firstName));
    return rows.map((r) => ({
      customerId: r.customerId,
      name: `${r.lastName} ${r.firstName}`,
      email: r.email,
      phone: r.phone,
      linkedAt: r.linkedAt ? r.linkedAt.toISOString().slice(0, 10) : null,
      orderCount: Number(r.orderCount),
    }));
  }
}

export function getCustomerDiets(db: Database, user: AuthUser, customerId: number): Promise<DietPlan[]> {
  return run(db, user, async (tx, trainerId) => {
    await assertAssigned(tx, trainerId, customerId);
    const ids = await tx
      .select({ id: t.diets.id })
      .from(t.diets)
      .where(eq(t.diets.customerId, customerId))
      .orderBy(desc(t.diets.validFrom));
    const diets = await Promise.all(ids.map((d) => loadDiet(tx, d.id)));
    return diets.filter((d): d is DietPlan => d !== null);
  });
}

export function getCustomerOrders(db: Database, user: AuthUser, customerId: number): Promise<PastOrder[]> {
  return run(db, user, async (tx, trainerId) => {
    await assertAssigned(tx, trainerId, customerId);
    const rows = await tx
      .select({
        id: t.orders.id,
        number: t.orders.number,
        placedAt: t.orders.placedAt,
        status: t.orders.status,
        paymentStatus: t.orders.paymentStatus,
        mode: t.orders.mode,
        firstDate: t.orders.firstDate,
        lastDate: t.orders.lastDate,
        mealCount: t.orders.mealCount,
        total: t.orders.total,
      })
      .from(t.orders)
      .where(eq(t.orders.customerId, customerId))
      .orderBy(desc(t.orders.firstDate));
    return toPastOrders(tx, rows);
  });
}

export function listMyTrainerCodes(db: Database, user: AuthUser) {
  return run(db, user, myCodes);
}

function myCodes(tx: Tx, trainerId: number) {
  return tx
    .select({ code: t.trainerCodes.code, active: t.trainerCodes.active, validFrom: t.trainerCodes.validFrom, validTo: t.trainerCodes.validTo })
    .from(t.trainerCodes)
    .where(eq(t.trainerCodes.trainerId, trainerId))
    .orderBy(asc(t.trainerCodes.code));
}

/* ============================================================ stage 4c: the trainer's screens */

export interface GuestAllergy {
  allergen: Allergen;
  severity: "intolerancia" | "allergia" | "sulyos";
}

/** Allergies and avoided ingredients of one guest (the trainer may read them; never body data). */
export async function guestFacts(tx: Tx, customerId: number) {
  const allergies: GuestAllergy[] = await tx
    .select({ allergen: t.customerAllergies.allergen, severity: t.customerAllergies.severity })
    .from(t.customerAllergies)
    .where(eq(t.customerAllergies.customerId, customerId))
    .orderBy(asc(t.customerAllergies.allergen));
  const dislikes = await tx
    .select({ id: t.ingredients.id, name: t.ingredients.name })
    .from(t.customerDislikes)
    .innerJoin(t.ingredients, eq(t.ingredients.id, t.customerDislikes.ingredientId))
    .where(eq(t.customerDislikes.customerId, customerId))
    .orderBy(asc(t.ingredients.name));
  return { allergies, dislikes };
}

/** The trainer's own card and the guests' overview for the home screen. */
export function trainerHome(db: Database, user: AuthUser, today: string) {
  return run(db, user, async (tx, trainerId) => {
    const [me] = await tx.select({ displayName: t.trainers.displayName, title: t.trainers.title }).from(t.trainers).where(eq(t.trainers.id, trainerId));
    const guests = await myCustomers(tx, trainerId);
    const ids = guests.map((g) => g.customerId);
    const allergies = ids.length
      ? await tx
          .select({ customerId: t.customerAllergies.customerId, allergen: t.customerAllergies.allergen, severity: t.customerAllergies.severity })
          .from(t.customerAllergies)
          .where(inArray(t.customerAllergies.customerId, ids))
      : [];
    const diets = ids.length
      ? await tx
          .select({ customerId: t.diets.customerId, title: t.diets.title, status: t.diets.status, validFrom: t.diets.validFrom, validTo: t.diets.validTo })
          .from(t.diets)
          .where(and(inArray(t.diets.customerId, ids), gte(t.diets.validTo, today)))
          .orderBy(asc(t.diets.validFrom))
      : [];
    const codes = await myCodes(tx, trainerId);
    return {
      me: me ?? { displayName: user.lastName, title: "" },
      codes: codes.filter((c) => c.active && (!c.validTo || c.validTo >= today)).map((c) => c.code),
      guests: guests.map((g) => {
        const mine = allergies.filter((a) => a.customerId === g.customerId);
        const current = diets.filter((d) => d.customerId === g.customerId);
        return {
          ...g,
          allergyCount: mine.length,
          severe: mine.some((a) => a.severity === "sulyos"),
          published: current.find((d) => d.status === "jovahagyva") ?? null,
          drafts: current.filter((d) => String(d.status) === "piszkozat").length,
        };
      }),
    };
  });
}

/** One of the trainer's guests: contact, allergies, diets and orders. No address, no body data. */
export function getMyGuest(db: Database, user: AuthUser, customerId: number) {
  return run(db, user, async (tx, trainerId) => {
    await assertAssigned(tx, trainerId, customerId);
    const [g] = await tx
      .select({
        customerId: t.customers.id,
        lastName: t.users.lastName,
        firstName: t.users.firstName,
        email: t.users.email,
        phone: t.customers.phone,
        linkedAt: t.customers.trainerLinkedAt,
      })
      .from(t.customers)
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .where(eq(t.customers.id, customerId));
    const facts = await guestFacts(tx, customerId);
    const diets = await tx
      .select({
        id: t.diets.id,
        title: t.diets.title,
        validFrom: t.diets.validFrom,
        validTo: t.diets.validTo,
        status: t.diets.status,
        source: t.diets.source,
        mine: sql<boolean>`${t.diets.trainerId} = ${trainerId} and ${t.diets.source} = 'edzo'`,
        meals: sql<number>`(select count(*)::int from diet_meals m where m.diet_id = ${t.diets.id})`,
      })
      .from(t.diets)
      .where(eq(t.diets.customerId, customerId))
      .orderBy(desc(t.diets.validFrom), desc(t.diets.id));
    return { ...g, name: `${g.lastName} ${g.firstName}`, ...facts, diets };
  });
}

/** Every order of the trainer's guests, newest first (read-only). */
export function listMyGuestOrders(db: Database, user: AuthUser) {
  return run(db, user, async (tx, trainerId) =>
    tx
      .select({
        id: t.orders.id,
        number: t.orders.number,
        customerId: t.orders.customerId,
        lastName: t.users.lastName,
        firstName: t.users.firstName,
        status: t.orders.status,
        firstDate: t.orders.firstDate,
        lastDate: t.orders.lastDate,
        mealCount: t.orders.mealCount,
        total: t.orders.total,
        couponRuleId: t.orders.couponRuleId,
      })
      .from(t.orders)
      .innerJoin(t.customers, eq(t.customers.id, t.orders.customerId))
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .where(eq(t.customers.trainerId, trainerId))
      .orderBy(desc(t.orders.firstDate), desc(t.orders.id))
      .limit(200),
  );
}

/** The trainer's own coupons (set by AGORA) and how many of their guests' orders used them. */
export function myCoupons(db: Database, user: AuthUser) {
  return run(db, user, async (tx, trainerId) => {
    const list = (await tx.execute(sql`select rule_id, code, label, active from app_my_coupon_codes()`)).rows as {
      rule_id: number;
      code: string;
      label: string;
      active: boolean;
    }[];
    if (list.length === 0) return [];
    const ids = list.map((c) => c.rule_id);
    const rules = await tx
      .select({ id: t.discountRules.id, kind: t.discountRules.kind, value: t.discountRules.value, validFrom: t.discountRules.validFrom, validTo: t.discountRules.validTo })
      .from(t.discountRules)
      .where(and(inArray(t.discountRules.id, ids), eq(t.discountRules.trainerId, trainerId)));
    const uses = await tx
      .select({ ruleId: t.orders.couponRuleId, n: count(t.orders.id) })
      .from(t.orders)
      .where(inArray(t.orders.couponRuleId, ids))
      .groupBy(t.orders.couponRuleId);
    return list.map((c) => {
      const r = rules.find((x) => x.id === c.rule_id);
      return {
        code: c.code,
        label: c.label,
        active: c.active,
        kind: r?.kind ?? "szazalek",
        value: r?.value ?? 0,
        validFrom: r?.validFrom ?? null,
        validTo: r?.validTo ?? null,
        uses: Number(uses.find((u) => u.ruleId === c.rule_id)?.n ?? 0),
      };
    });
  });
}

/**
 * Package 6: an invitation by e-mail with the trainer's own active code. The database writes the
 * message (the trainer cannot change its text), limits it to 20 a day and one per address a day, and
 * refuses an address that already has an account. In Preview mode nothing is sent.
 */
export function sendInvite(db: Database, user: AuthUser, email: string, site: string): Promise<Result<number>> {
  return trainerWrite(db, user, async (tx) => {
    const r = await tx.execute(sql`select app_trainer_invite(${email}, ${site}) as id`);
    return ok((r.rows[0] as { id: number }).id);
  });
}
