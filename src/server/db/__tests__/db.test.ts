import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { count, eq, sql } from "drizzle-orm";
import { connect, migrate, type Connection } from "../connect";
import { seedDemo, seedReference } from "../seed";
import { createAdmin } from "../admin";
import * as t from "../schema";
import { foods } from "@/data/foods";
import { DISCOUNT_RULES } from "@/data/discounts";
import { MEAL_PRICES } from "@/data/ordering";
import { currentDiet } from "@/data/meal-plan";
import { verifyPassword } from "@/server/auth/password";

let conn: Connection;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rows = async (table: any) =>
  (await conn.db.select({ n: count() }).from(table))[0].n;

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
}, 30_000);

afterAll(async () => {
  await conn.close();
});

describe("migrations and reference data", () => {
  it("creates every table", async () => {
    const res = await conn.db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public'`,
    );
    const names = res.rows.map((r) => r.table_name);
    for (const name of ["users", "sessions", "customers", "diets", "diet_meal_items", "orders", "order_items", "discount_redemptions", "pricing_settings"]) {
      expect(names).toContain(name);
    }
  });

  it("loads today's configuration and can run twice", async () => {
    await seedReference(conn.db);
    await seedReference(conn.db);
    expect(await rows(t.ingredients)).toBe(Object.keys(foods).length);
    expect(await rows(t.discountRules)).toBe(DISCOUNT_RULES.length);
    expect(await rows(t.discountSettings)).toBe(1);

    const pricing = await conn.db.select().from(t.pricingSettings);
    expect(pricing).toHaveLength(1);
    expect(pricing[0]).toMatchObject({ mode: "mintaar", active: true, vatRate: null, deliveryFeePerDrop: 990, minOrderValue: 2000 });
    expect(pricing[0].samplePrices).toEqual(MEAL_PRICES);
  });

  it("leaves purchase prices empty for the admin to fill in", async () => {
    const priced = await conn.db.select({ n: count() }).from(t.ingredients).where(sql`${t.ingredients.purchasePricePerKg} is not null`);
    expect(priced[0].n).toBe(0);
  });

  it("allows only one active pricing version", async () => {
    const [base] = await conn.db.select().from(t.pricingSettings);
    const copy: Partial<typeof base> = { ...base };
    delete copy.id;
    delete copy.createdAt;
    await expect(conn.db.insert(t.pricingSettings).values({ ...(copy as typeof base), active: true })).rejects.toThrow();
    await expect(conn.db.insert(t.pricingSettings).values({ ...(copy as typeof base), active: false })).resolves.toBeDefined();
  });

  it("caps the total discount at 25%", async () => {
    await expect(conn.db.update(t.discountSettings).set({ maxTotalRate: 0.3 })).rejects.toThrow();
  });
});

describe("accounts", () => {
  it("stores e-mails lower-case and unique", async () => {
    const admin = await createAdmin(conn.db, { email: " Admin@Agora.HU ", lastName: "Teszt", firstName: "Admin", password: "hosszu-jelszo-1" });
    expect(admin.email).toBe("admin@agora.hu");
    await expect(
      createAdmin(conn.db, { email: "admin@agora.hu", lastName: "X", firstName: "Y", password: "hosszu-jelszo-2" }),
    ).rejects.toThrow();
    await expect(
      conn.db.insert(t.users).values({ email: "Nagybetu@x.hu", passwordHash: "x", lastName: "a", firstName: "b" }),
    ).rejects.toThrow();
  });

  it("rejects a short password", async () => {
    await expect(
      createAdmin(conn.db, { email: "masik@agora.hu", lastName: "X", firstName: "Y", password: "rovid" }),
    ).rejects.toThrow(/10 karakter/);
  });

  it("stores only a password hash", async () => {
    const [u] = await conn.db.select().from(t.users).where(eq(t.users.email, "admin@agora.hu"));
    expect(u.passwordHash).not.toContain("hosszu-jelszo-1");
    expect(await verifyPassword("hosszu-jelszo-1", u.passwordHash)).toBe(true);
    expect(await verifyPassword("rossz-jelszo-1", u.passwordHash)).toBe(false);
  });
});

describe("demo data", () => {
  it("stores the sample diet exactly as prescribed", async () => {
    const result = await seedDemo(conn.db, "demo-jelszo-123");
    expect(result.created).toBe(true);
    expect((await seedDemo(conn.db, "demo-jelszo-123")).created).toBe(false);

    const meals = await conn.db.select().from(t.dietMeals);
    const expectedMeals = currentDiet.days.flatMap((d) => d.meals);
    expect(meals).toHaveLength(expectedMeals.length);

    const items = await conn.db
      .select({ day: t.dietMeals.day, slot: t.dietMeals.slot, slug: t.ingredients.slug, amount: t.dietMealItems.amount, pieces: t.dietMealItems.pieces })
      .from(t.dietMealItems)
      .innerJoin(t.dietMeals, eq(t.dietMealItems.mealId, t.dietMeals.id))
      .innerJoin(t.ingredients, eq(t.dietMealItems.ingredientId, t.ingredients.id));
    const expected = currentDiet.days.flatMap((d) =>
      d.meals.flatMap((m) => m.items.map((i) => ({ day: d.day, slot: m.slot, slug: i.foodId, amount: i.amount, pieces: i.pieces ?? null }))),
    );
    expect(items).toHaveLength(expected.length);
    expect(items).toEqual(expect.arrayContaining(expected));
  });

  it("links the customer to the trainer and keeps the history", async () => {
    const [c] = await conn.db.select().from(t.customers);
    expect(c.trainerId).not.toBeNull();
    expect(await rows(t.customerTrainerHistory)).toBe(1);
    expect(await rows(t.deliveryProfiles)).toBe(1);
  });
});
