import { and, asc, count, desc, eq } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { withContext, type Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import { contextOf, type AuthUser } from "@/server/auth/core";
import type { DietPlan } from "@/lib/types";
import type { PastOrder } from "@/data/customer";
import { ForbiddenError, assertRole } from "./access";
import { loadDiet, toPastOrders } from "./customer";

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

/** Throws unless the customer is assigned to this trainer. */
async function assertAssigned(tx: Tx, trainerId: number, customerId: number) {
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
  return run(db, user, async (tx, trainerId) => {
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
  });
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
  return run(db, user, (tx, trainerId) =>
    tx
      .select({ code: t.trainerCodes.code, active: t.trainerCodes.active, validFrom: t.trainerCodes.validFrom, validTo: t.trainerCodes.validTo })
      .from(t.trainerCodes)
      .where(eq(t.trainerCodes.trainerId, trainerId))
      .orderBy(asc(t.trainerCodes.code)),
  );
}
