import { asc, desc, eq } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { withContext, type Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import { contextOf, deleteUserSessions, type AuthUser } from "@/server/auth/core";
import type { DietPlan } from "@/lib/types";
import { assertRole } from "./access";
import { loadDiet } from "./customer";

/*
 * Administrators have full access (database role agora_staff). The screens for
 * it come in stage 4; these are the reads and the one sensitive change the
 * permission model needs now: assigning a customer to a trainer, with a reason.
 */

const run = async <T>(db: Database, user: AuthUser, fn: (tx: Tx) => Promise<T>): Promise<T> => {
  assertRole(user, "admin");
  return withContext(db, contextOf(user), fn);
};

export function listCustomers(db: Database, user: AuthUser) {
  return run(db, user, (tx) =>
    tx
      .select({
        customerId: t.customers.id,
        lastName: t.users.lastName,
        firstName: t.users.firstName,
        email: t.users.email,
        phone: t.customers.phone,
        active: t.users.active,
        trainer: t.trainers.displayName,
      })
      .from(t.customers)
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .leftJoin(t.trainers, eq(t.trainers.id, t.customers.trainerId))
      .orderBy(asc(t.users.lastName), asc(t.users.firstName)),
  );
}

export function getCustomerDietsForAdmin(db: Database, user: AuthUser, customerId: number): Promise<DietPlan[]> {
  return run(db, user, async (tx) => {
    const ids = await tx.select({ id: t.diets.id }).from(t.diets).where(eq(t.diets.customerId, customerId)).orderBy(desc(t.diets.validFrom));
    return (await Promise.all(ids.map((d) => loadDiet(tx, d.id)))).filter((d): d is DietPlan => d !== null);
  });
}

/** Decision D6: the trainer link is lasting; only an admin changes it, with a reason that is kept. */
export function assignTrainer(db: Database, user: AuthUser, customerId: number, trainerId: number | null, reason: string) {
  if (!reason.trim()) return Promise.resolve({ ok: false as const, error: "Add meg az edzőváltás okát." });
  return run(db, user, async (tx) => {
    const [c] = await tx.select({ trainerId: t.customers.trainerId }).from(t.customers).where(eq(t.customers.id, customerId));
    if (!c) return { ok: false as const, error: "Nincs ilyen ügyfél." };
    await tx
      .update(t.customers)
      .set({ trainerId, trainerCodeId: null, trainerLinkedAt: trainerId ? new Date() : null })
      .where(eq(t.customers.id, customerId));
    await tx.insert(t.customerTrainerHistory).values({
      customerId,
      fromTrainerId: c.trainerId,
      toTrainerId: trainerId,
      source: "admin",
      reason: reason.trim(),
      changedBy: user.userId,
    });
    return { ok: true as const };
  });
}

/** Disables or re-enables an account; disabling signs the user out everywhere. */
export async function setUserActive(db: Database, user: AuthUser, userId: number, active: boolean) {
  await run(db, user, (tx) => tx.update(t.users).set({ active }).where(eq(t.users.id, userId)));
  if (!active) await deleteUserSessions(db, userId);
}
