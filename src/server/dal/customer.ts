import { and, asc, desc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { withContext, type Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import { contextOf, type AuthUser } from "@/server/auth/core";
import type { DeliveryPreferences, DietPlan, DayKey, MealSlot } from "@/lib/types";
import type { PastOrder } from "@/data/customer";
import { PHONE_RE } from "@/lib/auth-rules";
import { validateDeliveryPreferences } from "@/lib/delivery-rules";
import { AI_AUTHOR, AI_AUTHOR_TITLE } from "@/lib/ai-planner/labels";
import { assertRole } from "./access";
import { guestFacts, mealSafety } from "./meal-safety";

/*
 * The customer's own data. Two independent locks:
 *  1. here: the role is checked and every query is filtered to the user's own customer id;
 *  2. in the database: the request runs as role agora_app with row-level security,
 *     so even a query without the filter could not return anyone else's rows.
 * Only DTOs leave this module – no password hashes, internal notes or costs.
 */

const run = async <T>(db: Database, user: AuthUser, fn: (tx: Tx, customerId: number) => Promise<T>): Promise<T> => {
  assertRole(user, "ugyfel");
  const ctx = contextOf(user);
  return withContext(db, ctx, (tx) => fn(tx, (ctx as { customerId: number }).customerId));
};

export interface AccountDTO {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  memberSince: string;
  trainer: { name: string; title: string } | null;
}

export function getMyAccount(db: Database, user: AuthUser): Promise<AccountDTO> {
  return run(db, user, async (tx, customerId) => {
    const [row] = await tx
      .select({
        firstName: t.users.firstName,
        lastName: t.users.lastName,
        email: t.users.email,
        phone: t.customers.phone,
        createdAt: t.customers.createdAt,
        trainerName: t.trainers.displayName,
        trainerTitle: t.trainers.title,
      })
      .from(t.customers)
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .leftJoin(t.trainers, eq(t.trainers.id, t.customers.trainerId))
      .where(eq(t.customers.id, customerId));
    if (!row) throw new Error("Az ügyféladatlap nem található.");
    return {
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
      phone: row.phone,
      memberSince: row.createdAt.toISOString().slice(0, 10),
      trainer: row.trainerName ? { name: row.trainerName, title: row.trainerTitle ?? "" } : null,
    };
  });
}

export type ProfileInput = { lastName: string; firstName: string; phone: string };

export function validateProfile(input: ProfileInput): Partial<Record<keyof ProfileInput, string>> {
  const e: Partial<Record<keyof ProfileInput, string>> = {};
  if (!input.lastName.trim()) e.lastName = "Add meg a vezetékneved.";
  if (!input.firstName.trim()) e.firstName = "Add meg a keresztneved.";
  if (!PHONE_RE.test(input.phone.trim())) e.phone = "Adj meg egy érvényes telefonszámot.";
  return e;
}

/** Name and phone. The e-mail address changes only with a confirmation e-mail (not yet available). */
export function updateMyProfile(db: Database, user: AuthUser, input: ProfileInput) {
  const errors = validateProfile(input);
  if (Object.keys(errors).length > 0) return Promise.resolve({ ok: false as const, errors });
  return run(db, user, async (tx, customerId) => {
    await tx
      .update(t.users)
      .set({ lastName: input.lastName.trim(), firstName: input.firstName.trim() })
      .where(eq(t.users.id, user.userId));
    await tx.update(t.customers).set({ phone: input.phone.trim() }).where(eq(t.customers.id, customerId));
    return { ok: true as const };
  });
}

export function getMyDeliveryProfile(db: Database, user: AuthUser): Promise<DeliveryPreferences | null> {
  return run(db, user, async (tx, customerId) => {
    const [p] = await tx.select().from(t.deliveryProfiles).where(eq(t.deliveryProfiles.customerId, customerId));
    if (!p) return null;
    return {
      mode: p.mode,
      address: { postalCode: p.postalCode, city: p.city, street: p.street, note: p.note },
      timeSlotId: p.timeSlotId,
      frequency: p.frequency,
      packaging: p.packaging,
    };
  });
}

export function saveMyDeliveryProfile(db: Database, user: AuthUser, value: DeliveryPreferences) {
  const errors = validateDeliveryPreferences(value);
  if (Object.keys(errors).length > 0) return Promise.resolve({ ok: false as const, errors });
  return run(db, user, async (tx, customerId) => {
    const row = {
      mode: value.mode,
      postalCode: value.address.postalCode.trim(),
      city: value.address.city.trim(),
      street: value.address.street.trim(),
      note: value.address.note.trim(),
      timeSlotId: value.timeSlotId,
      frequency: value.frequency,
      packaging: value.packaging,
      updatedAt: new Date(),
    };
    await tx
      .insert(t.deliveryProfiles)
      .values({ customerId, ...row })
      .onConflictDoUpdate({ target: t.deliveryProfiles.customerId, set: row });
    return { ok: true as const };
  });
}

/* ------------------------------------------------------------------ diet */

/** Reads one diet with its meals and prescribed items, in the shape the screens use. */
export async function loadDiet(tx: Tx, dietId: number): Promise<DietPlan | null> {
  const [d] = await tx
    .select({
      id: t.diets.id,
      title: t.diets.title,
      validFrom: t.diets.validFrom,
      validTo: t.diets.validTo,
      status: t.diets.status,
      kcal: t.diets.targetKcal,
      protein: t.diets.targetProtein,
      carbs: t.diets.targetCarbs,
      fat: t.diets.targetFat,
      trainerName: t.trainers.displayName,
      trainerTitle: t.trainers.title,
      source: t.diets.source,
      customerId: t.diets.customerId,
    })
    .from(t.diets)
    .leftJoin(t.trainers, eq(t.trainers.id, t.diets.trainerId))
    .where(eq(t.diets.id, dietId));
  if (!d) return null;
  const rows = await tx
    .select({
      day: t.dietMeals.day,
      slot: t.dietMeals.slot,
      name: t.dietMeals.name,
      mealId: t.dietMeals.id,
      recipeId: t.dietMeals.recipeId,
      ingredientId: t.ingredients.id,
      allergens: t.ingredients.allergens,
      foodId: t.ingredients.slug,
      foodName: t.ingredients.name,
      unit: t.ingredients.unit,
      kcal: t.ingredients.kcal,
      protein: t.ingredients.protein,
      carbs: t.ingredients.carbs,
      fat: t.ingredients.fat,
      pieceWeight: t.ingredients.pieceWeight,
      amount: t.dietMealItems.amount,
      pieces: t.dietMealItems.pieces,
      preparation: t.dietMealItems.preparation,
    })
    .from(t.dietMeals)
    .innerJoin(t.dietMealItems, eq(t.dietMealItems.mealId, t.dietMeals.id))
    .innerJoin(t.ingredients, eq(t.ingredients.id, t.dietMealItems.ingredientId))
    .where(eq(t.dietMeals.dietId, dietId))
    .orderBy(asc(t.dietMeals.id), asc(t.dietMealItems.position));

  // The same verdict the order flow gives: the guest's allergies against what each meal is made of.
  const safetyOf = await mealSafety(
    tx,
    await guestFacts(tx, d.customerId),
    rows.map((r) => r.recipeId).filter((x): x is number => x !== null),
    rows.map((r) => r.ingredientId),
    rows.map((r) => r.mealId),
  );
  const byMeal = new Map<number, typeof rows>();
  for (const r of rows) byMeal.set(r.mealId, [...(byMeal.get(r.mealId) ?? []), r]);

  const days = new Map<DayKey, Map<MealSlot, DietPlan["days"][number]["meals"][number]>>();
  for (const r of rows) {
    const day = days.get(r.day) ?? new Map();
    days.set(r.day, day);
    const meal = day.get(r.slot) ?? {
      id: `${r.day}-${r.slot}`,
      slot: r.slot,
      name: r.name,
      items: [],
      safety: safetyOf(r.recipeId, byMeal.get(r.mealId) ?? [], r.mealId),
    };
    day.set(r.slot, meal);
    meal.items.push({
      foodId: r.foodId,
      // From the database, so ingredients added later by AGORA show with their own name and values.
      food: {
        id: r.foodId,
        name: r.foodName,
        unit: r.unit,
        per100: { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat },
        ...(r.pieceWeight ? { pieceWeight: r.pieceWeight } : {}),
      },
      amount: r.amount,
      ...(r.pieces ? { pieces: r.pieces } : {}),
      ...(r.preparation ? { preparation: r.preparation } : {}),
    });
  }
  return {
    id: String(d.id),
    title: d.title,
    // A self-service (MI) plan has no trainer: the planner is named instead.
    trainerName: d.source === "ai" ? AI_AUTHOR : (d.trainerName ?? ""),
    trainerTitle: d.source === "ai" ? AI_AUTHOR_TITLE : (d.trainerTitle ?? ""),
    validFrom: d.validFrom,
    validTo: d.validTo,
    dailyTarget: { kcal: d.kcal, protein: d.protein, carbs: d.carbs, fat: d.fat },
    status: d.status === "lejart" || d.status === "piszkozat" ? "jovahagyva" : d.status,
    days: [...days].map(([day, meals]) => ({ day, meals: [...meals.values()] })),
    ...(d.source === "ai" ? { selfPlanned: true } : {}),
  };
}

/** The approved diet in force today, or else the next approved one; null when there is none. */
export function getMyActiveDiet(db: Database, user: AuthUser, today: string): Promise<DietPlan | null> {
  return run(db, user, async (tx, customerId) => {
    const approved = and(eq(t.diets.customerId, customerId), eq(t.diets.status, "jovahagyva"), gte(t.diets.validTo, today));
    const [current] = await tx
      .select({ id: t.diets.id })
      .from(t.diets)
      .where(and(approved, lte(t.diets.validFrom, today)))
      .orderBy(desc(t.diets.validFrom))
      .limit(1);
    const [next] = current
      ? [current]
      : await tx.select({ id: t.diets.id }).from(t.diets).where(approved).orderBy(asc(t.diets.validFrom)).limit(1);
    return next ? loadDiet(tx, next.id) : null;
  });
}

export interface DietSummaryDTO {
  id: string;
  title: string;
  trainer: string;
  uploadedAt: string;
  status: "feldolgozasra_var" | "ellenorzes_alatt" | "jovahagyva" | "lejart";
  validFrom: string;
  validTo: string;
}

export function listMyDiets(db: Database, user: AuthUser): Promise<DietSummaryDTO[]> {
  return run(db, user, async (tx, customerId) => {
    const rows = await tx
      .select({
        id: t.diets.id,
        title: t.diets.title,
        trainer: t.trainers.displayName,
        createdAt: t.diets.createdAt,
        status: t.diets.status,
        validFrom: t.diets.validFrom,
        validTo: t.diets.validTo,
      })
      .from(t.diets)
      .leftJoin(t.trainers, eq(t.trainers.id, t.diets.trainerId))
      // A draft is the trainer's work in progress: the guest sees it once it is published.
      .where(and(eq(t.diets.customerId, customerId), ne(t.diets.status, "piszkozat")))
      .orderBy(desc(t.diets.createdAt));
    return rows.map((r) => ({
      id: String(r.id),
      title: r.title,
      trainer: r.trainer ?? "",
      uploadedAt: r.createdAt.toISOString().slice(0, 10),
      status: r.status as DietSummaryDTO["status"],
      validFrom: r.validFrom,
      validTo: r.validTo,
    }));
  });
}

/* ---------------------------------------------------------------- orders */

const orderColumns = {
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
};

type OrderRow = Omit<{ [K in keyof typeof orderColumns]: (typeof orderColumns)[K]["_"]["data"] }, "paymentStatus"> & {
  /** null for the trainer, whose database role cannot read it (0024); the field is then dropped. */
  paymentStatus: (typeof orderColumns)["paymentStatus"]["_"]["data"] | null;
};

export async function toPastOrders(tx: Tx, rows: OrderRow[]): Promise<PastOrder[]> {
  if (rows.length === 0) return [];
  const discounts = await tx
    .select({ orderId: t.orderDiscounts.orderId, key: t.orderDiscounts.ruleKey })
    .from(t.orderDiscounts)
    .where(inArray(t.orderDiscounts.orderId, rows.map((r) => r.id)));
  return rows.map((r) => {
    const key = discounts.find((d) => d.orderId === r.id)?.key;
    return {
      id: r.number,
      placedAt: r.placedAt.toISOString().slice(0, 10),
      from: r.firstDate,
      to: r.lastDate,
      type: r.firstDate === r.lastDate ? "napi" : "heti",
      meals: r.mealCount,
      mode: r.mode,
      discount: key === "elore_fizetett" || key === "edzoi_ajanlas" ? key : "nincs",
      total: r.total,
      status: r.status === "teljesitve" ? "teljesitve" : r.status === "lemondva" ? "lemondva" : "folyamatban",
      payment: r.paymentStatus ?? "fizetesre_var",
      paymentMethod: "—",
    };
  });
}

export function listMyOrders(db: Database, user: AuthUser): Promise<PastOrder[]> {
  return run(db, user, async (tx, customerId) => {
    const rows = await tx
      .select(orderColumns)
      .from(t.orders)
      .where(eq(t.orders.customerId, customerId))
      .orderBy(desc(t.orders.firstDate));
    return toPastOrders(tx, rows);
  });
}

export function getMyOrder(db: Database, user: AuthUser, number: string): Promise<PastOrder | null> {
  return run(db, user, async (tx, customerId) => {
    const rows = await tx
      .select(orderColumns)
      .from(t.orders)
      .where(and(eq(t.orders.customerId, customerId), eq(t.orders.number, number)));
    return (await toPastOrders(tx, rows))[0] ?? null;
  });
}
