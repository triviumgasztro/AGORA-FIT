import { eq } from "drizzle-orm";
import { foods } from "@/data/foods";
import {
  MEAL_PRICES,
  DELIVERY_FEE_PER_DROP,
  PACKAGING_OPTIONS,
} from "@/data/ordering";
import { DISCOUNT_RULES, DISCOUNT_SETTINGS } from "@/data/discounts";
import { currentDiet } from "@/data/meal-plan";
import {
  customer as sampleCustomer,
  savedDeliveryPreferences,
} from "@/data/customer";
import { MIN_ORDER_VALUE } from "@/lib/ordering/rules";
import { hashPassword } from "@/server/auth/password";
import { CONSENT_VERSION } from "@/server/auth/core";
import type { Database } from "./connect";
import { asSystem, type Tx } from "./context";
import * as t from "./schema";

const ZERO = { reggeli: 0, tizorai: 0, ebed: 0, uzsonna: 0, vacsora: 0 };

/**
 * Reference data every installation needs, taken from today's configuration:
 * ingredients (nutrition only – purchase prices are left empty for the admin),
 * the first pricing version (the current fixed meal prices, VAT not set – D3),
 * the discount rules and settings. Safe to run more than once.
 */
export function seedReference(database: Database) {
  return asSystem(database, (db) => insertReference(db));
}

async function insertReference(db: Tx) {
  await db
    .insert(t.ingredients)
    .values(
      Object.values(foods).map((f) => ({
        slug: f.id,
        name: f.name,
        unit: f.unit,
        kcal: f.per100.kcal,
        protein: f.per100.protein,
        carbs: f.per100.carbs,
        fat: f.per100.fat,
        pieceWeight: f.pieceWeight ?? null,
      })),
    )
    .onConflictDoNothing({ target: t.ingredients.slug });

  const [existingPricing] = await db
    .select({ id: t.pricingSettings.id })
    .from(t.pricingSettings)
    .limit(1);
  if (!existingPricing) {
    await db.insert(t.pricingSettings).values({
      mode: "mintaar",
      samplePrices: { ...MEAL_PRICES },
      labourPerSlot: ZERO,
      minPricePerSlot: ZERO,
      packagingPerMeal: Object.fromEntries(
        PACKAGING_OPTIONS.map((p) => [p.id, p.pricePerMeal]),
      ) as Record<"komposztalhato" | "visszavalthato", number>,
      deliveryFeePerDrop: DELIVERY_FEE_PER_DROP,
      minOrderValue: MIN_ORDER_VALUE,
      vatRate: null,
      active: true,
      note: "Kezdő beállítás: a mostani rögzített étkezésárak. Az ÁFA-kulcs beállítandó.",
    });
  }

  await db
    .insert(t.discountRules)
    .values(
      DISCOUNT_RULES.map((r) => ({
        key: r.id,
        type: r.type,
        label: r.label,
        kind: r.kind,
        value: r.value,
        active: r.active,
        validFrom: r.validFrom ?? null,
        validTo: r.validTo ?? null,
        conditions: r.conditions ?? {},
        code: r.code ?? null,
        combinableWith: r.combinableWith ?? [],
        priority: r.priority,
      })),
    )
    .onConflictDoNothing({ target: t.discountRules.key });

  await db
    .insert(t.discountSettings)
    .values({ id: 1, ...DISCOUNT_SETTINGS })
    .onConflictDoNothing({ target: t.discountSettings.id });
}

/**
 * Demo accounts for development only (never on the live site): the sample
 * trainer with code SZABO-D-24 and the sample customer with her diet and
 * delivery settings. Both get the given password.
 */
export function seedDemo(database: Database, password: string) {
  return asSystem(database, (db) => insertDemo(db, password));
}

async function insertDemo(db: Tx, password: string) {
  const [existing] = await db
    .select({ id: t.users.id })
    .from(t.users)
    .where(eq(t.users.email, sampleCustomer.email));
  if (existing) return { created: false as const };

  const passwordHash = await hashPassword(password);
  const [first, ...rest] = currentDiet.trainerName.split(" ");

  const [trainerUser] = await db
    .insert(t.users)
    .values({
      email: "szabo.daniel@example.hu",
      passwordHash,
      role: "edzo",
      lastName: first,
      firstName: rest.join(" "),
    })
    .returning();
  const [trainer] = await db
    .insert(t.trainers)
    .values({
      userId: trainerUser.id,
      displayName: currentDiet.trainerName,
      title: currentDiet.trainerTitle,
    })
    .returning();
  const [code] = await db
    .insert(t.trainerCodes)
    .values({ code: "SZABO-D-24", trainerId: trainer.id })
    .returning();

  const now = new Date();
  const [customerUser] = await db
    .insert(t.users)
    .values({
      email: sampleCustomer.email,
      passwordHash,
      role: "ugyfel",
      lastName: sampleCustomer.lastName,
      firstName: sampleCustomer.firstName,
    })
    .returning();
  const [customer] = await db
    .insert(t.customers)
    .values({
      userId: customerUser.id,
      phone: sampleCustomer.phone,
      acceptedTermsAt: now,
      acceptedPrivacyAt: now,
      healthDataConsentAt: now,
      trainerId: trainer.id,
      trainerCodeId: code.id,
      trainerLinkedAt: now,
      path: "edzoi",
    })
    .returning();
  await db.insert(t.consents).values(
    (["aszf", "adatkezeles", "egeszsegugyi"] as const).map((kind) => ({
      userId: customerUser.id,
      kind,
      version: CONSENT_VERSION,
      givenAt: now,
    })),
  );
  await db.insert(t.customerTrainerHistory).values({
    customerId: customer.id,
    toTrainerId: trainer.id,
    source: "kod",
    reason: "Regisztráció ajánlói kóddal (demó)",
  });

  const d = savedDeliveryPreferences;
  await db.insert(t.deliveryProfiles).values({
    customerId: customer.id,
    mode: d.mode,
    postalCode: d.address.postalCode,
    city: d.address.city,
    street: d.address.street,
    note: d.address.note,
    timeSlotId: d.timeSlotId,
    frequency: d.frequency,
    packaging: d.packaging,
  });

  const ingredientIds = new Map(
    (
      await db
        .select({ id: t.ingredients.id, slug: t.ingredients.slug })
        .from(t.ingredients)
    ).map((r) => [r.slug, r.id]),
  );
  const [diet] = await db
    .insert(t.diets)
    .values({
      customerId: customer.id,
      trainerId: trainer.id,
      title: currentDiet.title,
      validFrom: currentDiet.validFrom,
      validTo: currentDiet.validTo,
      targetKcal: currentDiet.dailyTarget.kcal,
      targetProtein: currentDiet.dailyTarget.protein,
      targetCarbs: currentDiet.dailyTarget.carbs,
      targetFat: currentDiet.dailyTarget.fat,
      status: "jovahagyva",
      approvedAt: now,
    })
    .returning();
  for (const day of currentDiet.days) {
    for (const meal of day.meals) {
      const [row] = await db
        .insert(t.dietMeals)
        .values({
          dietId: diet.id,
          day: day.day,
          slot: meal.slot,
          name: meal.name,
        })
        .returning();
      await db.insert(t.dietMealItems).values(
        meal.items.map((item, position) => {
          const ingredientId = ingredientIds.get(item.foodId);
          if (!ingredientId)
            throw new Error(
              `Ismeretlen alapanyag a mintaétrendben: ${item.foodId}`,
            );
          return {
            mealId: row.id,
            ingredientId,
            amount: item.amount,
            pieces: item.pieces ?? null,
            preparation: item.preparation ?? null,
            position,
          };
        }),
      );
    }
  }
  return {
    created: true as const,
    customerEmail: sampleCustomer.email,
    trainerEmail: trainerUser.email,
  };
}
