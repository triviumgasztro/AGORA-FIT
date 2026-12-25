import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext, type DbContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { createAdmin } from "@/server/db/admin";
import * as t from "@/server/db/schema";
import {
  authenticate,
  contextOf,
  createSession,
  deleteSession,
  registerCustomer,
  resolveSession,
  signIn,
  type AuthUser,
  type RegistrationInput,
} from "@/server/auth/core";
import { hashPassword } from "@/server/auth/password";
import { ForbiddenError } from "../access";
import * as customerDal from "../customer";
import * as trainerDal from "../trainer";
import * as adminDal from "../admin";

/*
 * Customer A belongs to trainer T1; customer B has no trainer; trainer T2 has nobody.
 * Every rule is checked twice: through the data access layer, and directly in the
 * database (raw SQL in the user's context) – the second shows the database itself
 * refuses, even if a server function forgot a filter.
 */

let conn: Connection;
const PASSWORD = "biztonsagos-jelszo-1";
const u = {} as Record<"A" | "B" | "T1" | "T2" | "ADMIN", AuthUser>;
const ids = { dietA: 0, dietB: 0 };

const reg = (over: Partial<RegistrationInput>): RegistrationInput => ({
  lastName: "Teszt",
  firstName: "Elek",
  email: "x@pelda.hu",
  phone: "+36 30 111 2222",
  password: PASSWORD,
  passwordConfirm: PASSWORD,
  trainerCode: "",
  acceptTerms: true,
  acceptHealthData: true,
  ...over,
});

async function login(email: string): Promise<AuthUser> {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(`login failed: ${email}`);
  const { token } = await createSession(conn.db, r.userId);
  const user = await resolveSession(conn.db, token);
  if (!user) throw new Error("no session");
  return user;
}

async function makeTrainer(email: string, name: string, code: string) {
  const passwordHash = await hashPassword(PASSWORD);
  await asSystem(conn.db, async (tx) => {
    const [user] = await tx
      .insert(t.users)
      .values({ email, passwordHash, role: "edzo", lastName: name, firstName: "Edző" })
      .returning();
    const [trainer] = await tx.insert(t.trainers).values({ userId: user.id, displayName: `${name} Edző` }).returning();
    await tx.insert(t.trainerCodes).values({ code, trainerId: trainer.id });
  });
}

async function makeDietAndOrder(customerId: number, number: string, title: string) {
  return asSystem(conn.db, async (tx) => {
    const [diet] = await tx
      .insert(t.diets)
      .values({ customerId, title, validFrom: "2026-12-07", validTo: "2027-01-03", status: "jovahagyva", targetKcal: 1700 })
      .returning();
    const [meal] = await tx
      .insert(t.dietMeals)
      .values({ dietId: diet.id, day: "hetfo", slot: "ebed", name: `${title} ebéd` })
      .returning();
    const [ing] = await tx.select().from(t.ingredients).where(eq(t.ingredients.slug, "csirkemell"));
    await tx.insert(t.dietMealItems).values({ mealId: meal.id, ingredientId: ing.id, amount: 150 });
    const [pricing] = await tx.select({ id: t.pricingSettings.id }).from(t.pricingSettings).limit(1);
    await tx.insert(t.orders).values({
      number,
      customerId,
      mode: "kiszallitas",
      timeSlotId: "reggel-6-8",
      timeSlotLabel: "6:00 – 8:00",
      frequency: "naponta",
      packaging: "komposztalhato",
      firstDate: "2026-12-14",
      lastDate: "2026-12-14",
      mealCount: 1,
      mealsSubtotal: 3490,
      packagingTotal: 0,
      dropCount: 1,
      deliveryTotal: 990,
      discountTotal: 0,
      total: 4480,
      pricingSettingsId: pricing.id,
      adminNote: "belső megjegyzés",
    });
    await tx.insert(t.deliveryProfiles).values({ customerId, postalCode: "1137", street: `${title} utca 1.` });
    return diet.id;
  });
}

/**
 * Raw SQL in a user's database context – no application filter at all. Drizzle wraps
 * database errors ("Failed query: …"); the database's own reason is surfaced here.
 */
const raw = (ctx: DbContext, query: SQL) =>
  withContext(conn.db, ctx, async (tx) => (await tx.execute(query)).rows as Record<string, unknown>[]).catch((e: unknown) => {
    const cause = e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e);
    throw new Error(cause);
  });
const ctxOf = (user: AuthUser): DbContext => contextOf(user);

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await makeTrainer("t1@pelda.hu", "Első", "ELSO-24");
  await makeTrainer("t2@pelda.hu", "Második", "MASODIK-24");
  expect((await registerCustomer(conn.db, reg({ email: "a@pelda.hu", firstName: "Anna", trainerCode: "elso-24" }))).ok).toBe(true);
  expect((await registerCustomer(conn.db, reg({ email: "b@pelda.hu", firstName: "Béla" }))).ok).toBe(true);
  await createAdmin(conn.db, { email: "admin@pelda.hu", lastName: "Admin", firstName: "Anikó", password: PASSWORD });
  u.A = await login("a@pelda.hu");
  u.B = await login("b@pelda.hu");
  u.T1 = await login("t1@pelda.hu");
  u.T2 = await login("t2@pelda.hu");
  u.ADMIN = await login("admin@pelda.hu");
  ids.dietA = await makeDietAndOrder(u.A.customerId!, "AF-A-1", "Anna");
  ids.dietB = await makeDietAndOrder(u.B.customerId!, "AF-B-1", "Béla");
}, 60_000);

afterAll(async () => {
  await conn.close();
});

describe("1. passwords and sessions", () => {
  it("stores a salted one-way hash, never the password", async () => {
    const rows = await asSystem(conn.db, (tx) => tx.select({ h: t.users.passwordHash }).from(t.users));
    for (const { h } of rows) {
      expect(h).toMatch(/^scrypt\$32768\$8\$1\$[A-Za-z0-9+/=_-]+\$[A-Za-z0-9+/=_-]+$/);
      expect(h).not.toContain(PASSWORD);
    }
    // Same password for everyone, yet every hash differs: each has its own salt.
    expect(new Set(rows.map((r) => r.h)).size).toBe(rows.length);
  });

  it("stores only the SHA-256 of the session token", async () => {
    const { token } = await createSession(conn.db, u.A.userId);
    const stored = await asSystem(conn.db, (tx) => tx.select({ id: t.sessions.id }).from(t.sessions));
    expect(stored.some((s) => s.id === token)).toBe(false);
    expect((await resolveSession(conn.db, token))?.email).toBe("a@pelda.hu");
    await deleteSession(conn.db, token);
    expect(await resolveSession(conn.db, token)).toBeNull();
    expect(await resolveSession(conn.db, "kitalalt-token")).toBeNull();
  });

  it("expires sessions", async () => {
    const { token } = await createSession(conn.db, u.A.userId, new Date("2020-01-01"));
    expect(await resolveSession(conn.db, token)).toBeNull();
  });

  it("answers the same for a wrong password and an unknown e-mail, and locks after 5 failures", async () => {
    expect(await authenticate(conn.db, "nincs@pelda.hu", PASSWORD)).toEqual({ ok: false, reason: "hibas" });
    for (let i = 0; i < 5; i++)
      expect(await authenticate(conn.db, "b@pelda.hu", "rossz-jelszo")).toEqual({ ok: false, reason: "hibas" });
    expect(await authenticate(conn.db, "b@pelda.hu", PASSWORD)).toMatchObject({ ok: false, reason: "zarolva" });
    const later = new Date(Date.now() + 16 * 60_000);
    expect(await authenticate(conn.db, "b@pelda.hu", PASSWORD, later)).toMatchObject({ ok: true });
  });

  it("signIn: the same checks; on success one transaction records the login and creates a usable session", async () => {
    expect(await signIn(conn.db, "nincs@pelda.hu", PASSWORD)).toEqual({ ok: false, reason: "hibas" });
    expect(await signIn(conn.db, "a@pelda.hu", "rossz-jelszo")).toEqual({ ok: false, reason: "hibas" });
    const r = await signIn(conn.db, "A@Pelda.hu ", PASSWORD);
    if (!r.ok) throw new Error("signIn");
    expect(r.user).toEqual({ id: u.A.userId, role: "ugyfel", mustChangePassword: false });
    expect((await resolveSession(conn.db, r.token))?.email).toBe("a@pelda.hu");
    const [row] = await asSystem(conn.db, (tx) =>
      tx.select({ failed: t.users.failedLogins, last: t.users.lastLoginAt }).from(t.users).where(eq(t.users.id, u.A.userId)),
    );
    expect(row.failed).toBe(0);
    expect(row.last).not.toBeNull();
    await deleteSession(conn.db, r.token);
  });
});

describe("registration", () => {
  it("validates on the server", async () => {
    const r = await registerCustomer(
      conn.db,
      reg({ email: "rossz", password: "rovid", passwordConfirm: "mas", acceptHealthData: false }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["acceptHealthData", "email", "password", "passwordConfirm"]);
  });

  it("refuses a taken e-mail (any case) and an unknown trainer code", async () => {
    const dup = await registerCustomer(conn.db, reg({ email: "A@Pelda.hu" }));
    expect(dup.ok === false && dup.errors.email).toBeTruthy();
    const code = await registerCustomer(conn.db, reg({ email: "c@pelda.hu", trainerCode: "NINCS-ILYEN" }));
    expect(code.ok === false && code.errors.trainerCode).toBeTruthy();
  });

  it("links the customer to the trainer of the code and records consents", async () => {
    const [c] = await asSystem(conn.db, (tx) => tx.select().from(t.customers).where(eq(t.customers.id, u.A.customerId!)));
    expect(c.trainerId).toBe(u.T1.trainerId);
    expect(c.healthDataConsentAt).toBeInstanceOf(Date);
    expect(c.acceptedTermsAt).toBeInstanceOf(Date);
  });
});

describe("4. a customer reaches only their own data", () => {
  it("through the data access layer", async () => {
    expect((await customerDal.getMyAccount(conn.db, u.A)).email).toBe("a@pelda.hu");
    expect((await customerDal.listMyOrders(conn.db, u.A)).map((o) => o.id)).toEqual(["AF-A-1"]);
    expect(await customerDal.getMyOrder(conn.db, u.A, "AF-B-1")).toBeNull();
    expect((await customerDal.listMyDiets(conn.db, u.A)).map((d) => d.id)).toEqual([String(ids.dietA)]);
    const diet = await customerDal.getMyActiveDiet(conn.db, u.A, "2026-12-08");
    expect(diet?.days[0].meals[0].name).toBe("Anna ebéd");
    expect((await customerDal.getMyDeliveryProfile(conn.db, u.A))?.address.street).toBe("Anna utca 1.");
  });

  it("directly in the database, without any filter", async () => {
    const A = ctxOf(u.A);
    expect(await raw(A, sql`select title from diets`)).toEqual([{ title: "Anna" }]);
    expect((await raw(A, sql`select name from diet_meals`)).map((r) => r.name)).toEqual(["Anna ebéd"]);
    expect((await raw(A, sql`select count(*)::int as n from diet_meal_items`))[0].n).toBe(1);
    expect((await raw(A, sql`select number from orders`)).map((r) => r.number)).toEqual(["AF-A-1"]);
    expect((await raw(A, sql`select email from users`)).map((r) => r.email)).toEqual(["a@pelda.hu"]);
    expect((await raw(A, sql`select street from delivery_profiles`)).map((r) => r.street)).toEqual(["Anna utca 1."]);
    expect((await raw(A, sql`select id from customers`)).length).toBe(1);
  });

  it("cannot read secrets or internal columns", async () => {
    const A = ctxOf(u.A);
    await expect(raw(A, sql`select password_hash from users`)).rejects.toThrow(/permission denied/);
    await expect(raw(A, sql`select * from sessions`)).rejects.toThrow(/permission denied/);
    await expect(raw(A, sql`select admin_note from orders`)).rejects.toThrow(/permission denied/);
    await expect(raw(A, sql`select purchase_price_per_kg from ingredients`)).rejects.toThrow(/permission denied/);
    await expect(raw(A, sql`select labour_per_slot from pricing_settings`)).rejects.toThrow(/permission denied/);
    await expect(raw(A, sql`select code from discount_rules`)).rejects.toThrow(/permission denied/);
  });

  it("cannot change the prescription, the trainer link, roles or orders", async () => {
    const A = ctxOf(u.A);
    // Since stage 4 trainers may edit their own diets, so the columns are granted – the rows stay out of reach.
    expect(await raw(A, sql`update diet_meal_items set amount = 999 returning id`)).toEqual([]);
    await expect(
      raw(A, sql`insert into diets (customer_id, title, valid_from, valid_to) values (${u.A.customerId}, 'x', '2027-01-01', '2027-01-02')`),
    ).rejects.toThrow(/row-level security/);
    await expect(raw(A, sql`update customers set trainer_id = null`)).rejects.toThrow(/permission denied/);
    await expect(raw(A, sql`update users set role = 'admin'`)).rejects.toThrow(/permission denied/);
    await expect(raw(A, sql`update orders set total = 1`)).rejects.toThrow(/permission denied/);
  });

  it("cannot touch another customer's rows even with an allowed operation", async () => {
    const A = ctxOf(u.A);
    // Updating B's phone and name silently matches no row.
    expect(await raw(A, sql`update customers set phone = 'x' where id = ${u.B.customerId} returning id`)).toEqual([]);
    expect(await raw(A, sql`update users set first_name = 'x' where id = ${u.B.userId} returning id`)).toEqual([]);
    // Moving the own delivery profile over to B is refused by the policy.
    await expect(raw(A, sql`update delivery_profiles set customer_id = ${u.B.customerId}`)).rejects.toThrow(/row-level security/);
  });

  it("sees nothing without a context", async () => {
    const rows = await conn.db.transaction(async (tx) => {
      await tx.execute(sql.raw("set local role agora_app"));
      return (await tx.execute(sql`select count(*)::int as n from diets`)).rows;
    });
    expect(rows[0]).toEqual({ n: 0 });
  });

  it("is refused the trainer and admin functions", async () => {
    await expect(trainerDal.listMyCustomers(conn.db, u.A)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(adminDal.listCustomers(conn.db, u.A)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("5. a trainer sees only the assigned customers", () => {
  it("through the data access layer", async () => {
    expect((await trainerDal.listMyCustomers(conn.db, u.T1)).map((c) => c.email)).toEqual(["a@pelda.hu"]);
    expect((await trainerDal.getCustomerDiets(conn.db, u.T1, u.A.customerId!)).map((d) => d.title)).toEqual(["Anna"]);
    expect((await trainerDal.getCustomerOrders(conn.db, u.T1, u.A.customerId!)).map((o) => o.id)).toEqual(["AF-A-1"]);
    await expect(trainerDal.getCustomerDiets(conn.db, u.T1, u.B.customerId!)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(trainerDal.getCustomerOrders(conn.db, u.T2, u.A.customerId!)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await trainerDal.listMyCustomers(conn.db, u.T2)).toEqual([]);
    expect((await trainerDal.listMyTrainerCodes(conn.db, u.T1)).map((c) => c.code)).toEqual(["ELSO-24"]);
  });

  it("directly in the database", async () => {
    const T1 = ctxOf(u.T1);
    expect((await raw(T1, sql`select title from diets`)).map((r) => r.title)).toEqual(["Anna"]);
    expect((await raw(T1, sql`select number from orders`)).map((r) => r.number)).toEqual(["AF-A-1"]);
    expect((await raw(T1, sql`select email from users order by email`)).map((r) => r.email)).toEqual(["a@pelda.hu", "t1@pelda.hu"]);
    expect((await raw(T1, sql`select code from trainer_codes`)).map((r) => r.code)).toEqual(["ELSO-24"]);
    // The delivery address is not part of a trainer's view.
    // 0024: the trainer's own database role has no right to the delivery profiles at all (it used to see no row).
    await expect(raw(T1, sql`select street from delivery_profiles`)).rejects.toThrow(/permission denied/);
    const T2 = ctxOf(u.T2);
    expect(await raw(T2, sql`select id from diets`)).toEqual([]);
    expect(await raw(T2, sql`select id from customers`)).toEqual([]);
  });

  it("cannot change a diet it did not compose (uploaded or another trainer's)", async () => {
    expect(await raw(ctxOf(u.T1), sql`update diets set title = 'x' returning id`)).toEqual([]);
    expect(await raw(ctxOf(u.T1), sql`delete from diets returning id`).catch((e: Error) => e.message)).toMatch(/permission denied/);
  });

  it("is refused the customer and admin functions", async () => {
    await expect(customerDal.listMyOrders(conn.db, u.T1)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(adminDal.assignTrainer(conn.db, u.T1, u.B.customerId!, u.T1.trainerId, "x")).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("6. an administrator has full access", () => {
  it("sees every customer and diet", async () => {
    expect((await adminDal.listCustomers(conn.db, u.ADMIN)).map((c) => c.email).sort()).toEqual(["a@pelda.hu", "b@pelda.hu"]);
    expect((await adminDal.getCustomerDietsForAdmin(conn.db, u.ADMIN, u.B.customerId!)).map((d) => d.title)).toEqual(["Béla"]);
    expect((await raw(ctxOf(u.ADMIN), sql`select count(*)::int as n from orders`))[0].n).toBe(2);
  });

  it("reassigns a trainer only with a reason, and keeps the history", async () => {
    expect(await adminDal.assignTrainer(conn.db, u.ADMIN, u.B.customerId!, u.T2.trainerId, " ")).toMatchObject({ ok: false });
    expect(await adminDal.assignTrainer(conn.db, u.ADMIN, u.B.customerId!, u.T2.trainerId, "Az ügyfél kérésére")).toEqual({ ok: true });
    expect((await trainerDal.listMyCustomers(conn.db, u.T2)).map((c) => c.email)).toEqual(["b@pelda.hu"]);
    const history = await raw(
      ctxOf(u.ADMIN),
      sql`select source, reason from customer_trainer_history where customer_id = ${u.B.customerId}`,
    );
    expect(history).toEqual([{ source: "admin", reason: "Az ügyfél kérésére" }]);
    expect((await raw(ctxOf(u.B), sql`select count(*)::int as n from customer_trainer_history`))[0].n).toBe(1);
  });

  it("disabling an account ends its sessions", async () => {
    const { token } = await createSession(conn.db, u.B.userId);
    await adminDal.setUserActive(conn.db, u.ADMIN, u.B.userId, false);
    expect(await resolveSession(conn.db, token)).toBeNull();
    expect(await authenticate(conn.db, "b@pelda.hu", PASSWORD, new Date(Date.now() + 60 * 60_000))).toEqual({
      ok: false,
      reason: "hibas",
    });
    await adminDal.setUserActive(conn.db, u.ADMIN, u.B.userId, true);
  });
});

describe("customer self-service", () => {
  it("updates own name, phone and delivery settings, validated on the server", async () => {
    expect(await customerDal.updateMyProfile(conn.db, u.A, { lastName: "Teszt", firstName: "Anna", phone: "nem szám" })).toMatchObject({
      ok: false,
    });
    expect(
      await customerDal.updateMyProfile(conn.db, u.A, { lastName: "Teszt", firstName: "Annamária", phone: "+36 30 999 8888" }),
    ).toEqual({ ok: true });
    expect((await customerDal.getMyAccount(conn.db, u.A)).firstName).toBe("Annamária");
    const prefs = (await customerDal.getMyDeliveryProfile(conn.db, u.A))!;
    expect(await customerDal.saveMyDeliveryProfile(conn.db, u.A, { ...prefs, timeSlotId: "nincs-ilyen" })).toMatchObject({ ok: false });
    expect(
      await customerDal.saveMyDeliveryProfile(conn.db, u.A, { ...prefs, address: { ...prefs.address, street: "Új utca 2." } }),
    ).toEqual({ ok: true });
    expect((await customerDal.getMyDeliveryProfile(conn.db, u.A))?.address.street).toBe("Új utca 2.");
    expect(
      (await raw(ctxOf(u.ADMIN), sql`select street from delivery_profiles where customer_id = ${u.B.customerId}`))[0].street,
    ).toBe("Béla utca 1.");
  });
});
