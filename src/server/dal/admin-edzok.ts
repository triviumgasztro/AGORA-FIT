import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import * as t from "@/server/db/schema";
import { deleteUserSessions, temporaryPassword, type AuthUser } from "@/server/auth/core";
import { hashPassword } from "@/server/auth/password";
import { EMAIL_RE, TRAINER_CODE_RE } from "@/lib/auth-rules";
import { adminRead, adminWrite, fail, ok, type Result } from "./admin-common";
import { DEMO_EMAIL_RESERVED, isDemoEmail } from "@/server/db/demo-accounts";

/*
 * Admin: trainers, their referral codes, catalogs and coupons, and the guest list
 * (stage 4b). Trainer accounts are created by the admin with a temporary password
 * that must be changed at first sign-in (D10) – there is no e-mail service yet.
 */

/** A trainer coupon may give at most this much (the discount engine caps all discounts at 25%). */
export const MAX_COUPON_RATE = 0.25;

export function listTrainers(db: Database, user: AuthUser) {
  return adminRead(db, user, async (tx) => {
    const rows = await tx
      .select({
        id: t.trainers.id,
        displayName: t.trainers.displayName,
        title: t.trainers.title,
        active: t.trainers.active,
        email: t.users.email,
        mustChangePassword: t.users.mustChangePassword,
        lastLoginAt: t.users.lastLoginAt,
        guests: sql<number>`(select count(*)::int from customers c where c.trainer_id = ${t.trainers.id})`,
        codes: sql<string[]>`coalesce((select array_agg(code order by code) from trainer_codes tc where tc.trainer_id = ${t.trainers.id} and tc.active), '{}')`,
      })
      .from(t.trainers)
      .innerJoin(t.users, eq(t.users.id, t.trainers.userId))
      .orderBy(asc(t.trainers.displayName));
    return rows;
  });
}

export function getTrainer(db: Database, user: AuthUser, id: number) {
  return adminRead(db, user, async (tx) => {
    const [trainer] = await tx
      .select({
        id: t.trainers.id,
        userId: t.users.id,
        displayName: t.trainers.displayName,
        title: t.trainers.title,
        active: t.trainers.active,
        email: t.users.email,
        lastName: t.users.lastName,
        firstName: t.users.firstName,
        mustChangePassword: t.users.mustChangePassword,
        lastLoginAt: t.users.lastLoginAt,
      })
      .from(t.trainers)
      .innerJoin(t.users, eq(t.users.id, t.trainers.userId))
      .where(eq(t.trainers.id, id));
    if (!trainer) return null;
    const codes = await tx.select().from(t.trainerCodes).where(eq(t.trainerCodes.trainerId, id)).orderBy(asc(t.trainerCodes.code));
    const catalogs = await tx
      .select({ id: t.catalogs.id, name: t.catalogs.name })
      .from(t.trainerCatalogs)
      .innerJoin(t.catalogs, eq(t.catalogs.id, t.trainerCatalogs.catalogId))
      .where(eq(t.trainerCatalogs.trainerId, id))
      .orderBy(asc(t.catalogs.name));
    const availableCatalogs = await tx
      .select({ id: t.catalogs.id, name: t.catalogs.name })
      .from(t.catalogs)
      .where(and(eq(t.catalogs.kind, "altalanos"), eq(t.catalogs.active, true)))
      .orderBy(asc(t.catalogs.name));
    const coupons = await tx
      .select({
        id: t.discountRules.id,
        code: t.discountRules.code,
        label: t.discountRules.label,
        value: t.discountRules.value,
        active: t.discountRules.active,
        validFrom: t.discountRules.validFrom,
        validTo: t.discountRules.validTo,
        maxUses: t.discountRules.maxUses,
        maxUsesPerCustomer: t.discountRules.maxUsesPerCustomer,
        used: sql<number>`(select count(*)::int from discount_redemptions r where r.rule_id = ${t.discountRules.id})`,
      })
      .from(t.discountRules)
      .where(eq(t.discountRules.trainerId, id))
      .orderBy(desc(t.discountRules.createdAt));
    const guests = await tx
      .select({ customerId: t.customers.id, lastName: t.users.lastName, firstName: t.users.firstName, linkedAt: t.customers.trainerLinkedAt })
      .from(t.customers)
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .where(eq(t.customers.trainerId, id))
      .orderBy(asc(t.users.lastName), asc(t.users.firstName));
    return {
      trainer,
      codes,
      catalogs,
      availableCatalogs: availableCatalogs.filter((c) => !catalogs.some((x) => x.id === c.id)),
      coupons,
      guests,
    };
  });
}

export interface TrainerInput {
  email: string;
  lastName: string;
  firstName: string;
  displayName: string;
  title: string;
}

function validateTrainer(input: TrainerInput, withEmail: boolean): string | null {
  if (withEmail && !EMAIL_RE.test(input.email.trim())) return "Adj meg egy érvényes e-mail-címet.";
  if (withEmail && isDemoEmail(input.email)) return DEMO_EMAIL_RESERVED;
  if (!input.lastName.trim() || !input.firstName.trim()) return "Add meg a vezeték- és keresztnevet.";
  if (!input.displayName.trim()) return "Add meg a megjelenített nevet (ezt látják a vendégek).";
  return null;
}

/**
 * Creates a trainer account and returns the temporary password ONCE – it is not stored
 * anywhere in readable form. The trainer must change it at first sign-in.
 */
export async function createTrainer(
  db: Database,
  user: AuthUser,
  input: TrainerInput & { code: string },
): Promise<Result<{ trainerId: number; temporaryPassword: string }>> {
  const error = validateTrainer(input, true);
  if (error) return fail(error);
  const code = input.code.trim().toUpperCase();
  if (code && !TRAINER_CODE_RE.test(code)) return fail("Az ajánlói kód 4–20 karakter: nagybetű, szám és kötőjel.");
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  return adminWrite(db, user, async (tx) => {
    const [u] = await tx
      .insert(t.users)
      .values({
        email: input.email.trim().toLowerCase(),
        passwordHash,
        role: "edzo",
        lastName: input.lastName.trim(),
        firstName: input.firstName.trim(),
        mustChangePassword: true,
      })
      .returning({ id: t.users.id });
    const [trainer] = await tx
      .insert(t.trainers)
      .values({ userId: u.id, displayName: input.displayName.trim(), title: input.title.trim() || "Személyi edző" })
      .returning({ id: t.trainers.id });
    if (code) await tx.insert(t.trainerCodes).values({ code, trainerId: trainer.id });
    return ok({ trainerId: trainer.id, temporaryPassword: password });
  });
}

export function updateTrainer(db: Database, user: AuthUser, id: number, input: Omit<TrainerInput, "email">): Promise<Result<number>> {
  const error = validateTrainer({ ...input, email: "" }, false);
  if (error) return Promise.resolve(fail(error));
  return adminWrite(db, user, async (tx) => {
    const [tr] = await tx
      .update(t.trainers)
      .set({ displayName: input.displayName.trim(), title: input.title.trim() || "Személyi edző" })
      .where(eq(t.trainers.id, id))
      .returning({ userId: t.trainers.userId });
    if (!tr) return fail("Nincs ilyen edző.");
    await tx.update(t.users).set({ lastName: input.lastName.trim(), firstName: input.firstName.trim() }).where(eq(t.users.id, tr.userId));
    return ok(id);
  });
}

/** Disabling signs the trainer out everywhere; their guests keep the link (only an admin changes it, D6). */
export async function setTrainerActive(db: Database, user: AuthUser, id: number, active: boolean): Promise<Result<number>> {
  const result = await adminWrite(db, user, async (tx) => {
    const [tr] = await tx.update(t.trainers).set({ active }).where(eq(t.trainers.id, id)).returning({ userId: t.trainers.userId });
    if (!tr) return fail("Nincs ilyen edző.");
    await tx.update(t.users).set({ active }).where(eq(t.users.id, tr.userId));
    return ok(tr.userId);
  });
  if (result.ok && !active) await deleteUserSessions(db, result.value);
  return result.ok ? ok(id) : result;
}

/** A new temporary password (shown once); the trainer is signed out and must change it. */
export async function resetTrainerPassword(db: Database, user: AuthUser, id: number): Promise<Result<{ temporaryPassword: string }>> {
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  const result = await adminWrite(db, user, async (tx) => {
    const [tr] = await tx.select({ userId: t.trainers.userId }).from(t.trainers).where(eq(t.trainers.id, id));
    if (!tr) return fail("Nincs ilyen edző.");
    await tx
      .update(t.users)
      .set({ passwordHash, mustChangePassword: true, failedLogins: 0, lockedUntil: null })
      .where(and(eq(t.users.id, tr.userId), eq(t.users.role, "edzo")));
    return ok(tr.userId);
  });
  if (!result.ok) return result;
  await deleteUserSessions(db, result.value);
  return ok({ temporaryPassword: password });
}

export function addTrainerCode(db: Database, user: AuthUser, trainerId: number, codeInput: string): Promise<Result<number>> {
  const code = codeInput.trim().toUpperCase();
  if (!TRAINER_CODE_RE.test(code)) return Promise.resolve(fail("Az ajánlói kód 4–20 karakter: nagybetű, szám és kötőjel."));
  return adminWrite(db, user, async (tx) => {
    await tx.insert(t.trainerCodes).values({ code, trainerId });
    return ok(trainerId);
  });
}

export function setTrainerCodeActive(db: Database, user: AuthUser, codeId: number, active: boolean): Promise<Result<number>> {
  return adminWrite(db, user, async (tx) => {
    const [row] = await tx.update(t.trainerCodes).set({ active }).where(eq(t.trainerCodes.id, codeId)).returning({ trainerId: t.trainerCodes.trainerId });
    return row ? ok(row.trainerId) : fail("Nincs ilyen kód.");
  });
}

export interface CouponInput {
  code: string;
  label: string;
  /** Fraction: 0.1 = 10%. */
  rate: number;
  validFrom: string | null;
  validTo: string | null;
  maxUses: number | null;
  maxUsesPerCustomer: number | null;
}

/** A trainer's own coupon: only that trainer's guests can use it (the database checks it too), on meals only. */
export function createTrainerCoupon(db: Database, user: AuthUser, trainerId: number, input: CouponInput): Promise<Result<number>> {
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,20}$/.test(code)) return Promise.resolve(fail("A kuponkód 4–20 karakter: nagybetű, szám és kötőjel."));
  if (!input.label.trim()) return Promise.resolve(fail("Adj a kuponnak megnevezést."));
  if (!Number.isFinite(input.rate) || input.rate <= 0 || input.rate > MAX_COUPON_RATE)
    return Promise.resolve(fail(`A kedvezmény 1% és ${MAX_COUPON_RATE * 100}% között lehet.`));
  const date = /^\d{4}-\d{2}-\d{2}$/;
  if ((input.validFrom && !date.test(input.validFrom)) || (input.validTo && !date.test(input.validTo))) return Promise.resolve(fail("Hibás dátum."));
  if (input.validFrom && input.validTo && input.validFrom > input.validTo) return Promise.resolve(fail("Az érvényesség vége nem lehet a kezdete előtt."));
  for (const v of [input.maxUses, input.maxUsesPerCustomer]) {
    if (v !== null && (!Number.isInteger(v) || v < 1)) return Promise.resolve(fail("A felhasználási korlát pozitív egész szám legyen, vagy maradjon üresen."));
  }
  return adminWrite(db, user, async (tx) => {
    const [trainer] = await tx.select({ id: t.trainers.id }).from(t.trainers).where(eq(t.trainers.id, trainerId));
    if (!trainer) return fail("Nincs ilyen edző.");
    const [clash] = await tx.select({ id: t.trainerCodes.id }).from(t.trainerCodes).where(eq(t.trainerCodes.code, code));
    if (clash) return fail("Ez a kód már ajánlói kódként foglalt.");
    const [row] = await tx
      .insert(t.discountRules)
      .values({
        key: `kupon-edzo-${trainerId}-${code.toLowerCase()}`,
        type: "kupon",
        label: input.label.trim(),
        kind: "szazalek",
        value: input.rate,
        code,
        trainerId,
        scope: "etel",
        validFrom: input.validFrom,
        validTo: input.validTo,
        maxUses: input.maxUses,
        maxUsesPerCustomer: input.maxUsesPerCustomer,
        createdBy: user.userId,
      })
      .returning({ id: t.discountRules.id });
    return ok(row.id);
  });
}

export function setCouponActive(db: Database, user: AuthUser, ruleId: number, active: boolean): Promise<Result<number>> {
  return adminWrite(db, user, async (tx) => {
    const [row] = await tx
      .update(t.discountRules)
      .set({ active })
      .where(and(eq(t.discountRules.id, ruleId), sql`${t.discountRules.trainerId} is not null`))
      .returning({ trainerId: t.discountRules.trainerId });
    return row ? ok(row.trainerId!) : fail("Nincs ilyen edzői kupon.");
  });
}

/* ================================================================ guests */

export function listGuests(db: Database, user: AuthUser) {
  return adminRead(db, user, (tx) =>
    tx
      .select({
        customerId: t.customers.id,
        userId: t.users.id,
        lastName: t.users.lastName,
        firstName: t.users.firstName,
        email: t.users.email,
        phone: t.customers.phone,
        active: t.users.active,
        path: t.customers.path,
        trainerId: t.customers.trainerId,
        trainer: t.trainers.displayName,
        createdAt: t.customers.createdAt,
      })
      .from(t.customers)
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .leftJoin(t.trainers, eq(t.trainers.id, t.customers.trainerId))
      .orderBy(asc(t.users.lastName), asc(t.users.firstName)),
  );
}
