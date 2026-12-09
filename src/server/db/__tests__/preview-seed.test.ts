import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { connect, migrate, type Connection } from "../connect";
import { asSystem } from "../context";
import { seedReference } from "../seed";
import { DEMO_ADMIN_EMAIL, DEMO_EMAILS, DemoSeedRefused, ensureDemoKitchen, seedPreviewDemo } from "../demo";
import { createAdmin } from "../admin";
import { authenticate, createSession, registerCustomer, resolveSession } from "@/server/auth/core";
import * as t from "../schema";

/*
 * The Preview database as scripts/preview-db.ts sets it up: tables and reference data always, the demo
 * data only on request – next to real test accounts, which it must never change.
 */
let conn: Connection;
const PASSWORD = "valodi-jelszo-123";
const DEMO_PASSWORD = "demo-jelszo-123";

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db); // what the Preview gets without AGORA_DEMO_SEED
}, 60_000);

afterAll(async () => {
  await conn?.close();
});

const register = (email: string, firstName: string) =>
  registerCustomer(conn.db, {
    lastName: "Teszt",
    firstName,
    email,
    phone: "+36 30 123 4567",
    password: PASSWORD,
    passwordConfirm: PASSWORD,
    trainerCode: "",
    acceptTerms: true,
    acceptHealthData: true,
  });

const count = async (query: ReturnType<typeof sql>) =>
  Number(((await asSystem(conn.db, (tx) => tx.execute(query))).rows[0] as { n: number | string }).n);

/** Everything stored about these accounts: the user rows, their customer rows, diets and orders. */
const snapshot = (userIds: number[]) =>
  asSystem(conn.db, async (tx) => {
    const users = await tx.select().from(t.users).where(inArray(t.users.id, userIds)).orderBy(t.users.id);
    const customers = await tx.select().from(t.customers).where(inArray(t.customers.userId, userIds)).orderBy(t.customers.id);
    const ids = customers.map((c) => c.id);
    const diets = await tx.select({ id: t.diets.id }).from(t.diets).where(inArray(t.diets.customerId, ids));
    const orders = await tx.select({ id: t.orders.id }).from(t.orders).where(inArray(t.orders.customerId, ids));
    return { users, customers, diets, orders };
  });

describe("Preview database without demo data", () => {
  let real: number;
  let taken: number;

  it("has the tables and reference data, and no accounts", async () => {
    expect(await count(sql`select count(*) as n from users`)).toBe(0);
    expect(await count(sql`select count(*) as n from ingredients`)).toBeGreaterThan(0);
    expect(await count(sql`select count(*) as n from restaurants`)).toBe(1);
  });

  it("registers a real customer and signs them in on the server", async () => {
    const r = await register("valodi.teszt@example.com", "Valódi");
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    real = r.userId;
    expect((await register("VALODI.teszt@example.com", "Másik")).ok).toBe(false); // the same address, once

    const login = await authenticate(conn.db, "valodi.teszt@example.com", PASSWORD);
    if (!login.ok) throw new Error("a belépés nem sikerült");
    expect(login.userId).toBe(real);
    expect((await authenticate(conn.db, "valodi.teszt@example.com", "rossz-jelszo-123")).ok).toBe(false);
    const user = await resolveSession(conn.db, (await createSession(conn.db, real)).token);
    expect(user?.role).toBe("ugyfel");
  }, 30_000);

  it("does not let a real account register with a demo address", async () => {
    const r = await register("Nagy.Reka@example.hu", "Réka");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.email).toMatch(/demó/);
  }, 30_000);

  it("refuses the demo while an older account holds a demo address – nothing changes", async () => {
    // An account from before the addresses were reserved (e.g. registered on an earlier Preview build).
    const [row] = await asSystem(conn.db, (tx) =>
      tx.insert(t.users).values({ email: "nagy.reka@example.hu", passwordHash: "x", role: "ugyfel", lastName: "Teszt", firstName: "Réka" }).returning({ id: t.users.id }),
    );
    taken = row.id;
    const before = await snapshot([real, taken]);
    const ingredientsBefore = await asSystem(conn.db, (tx) => tx.select().from(t.ingredients).orderBy(t.ingredients.id));

    await expect(seedPreviewDemo(conn.db, DEMO_PASSWORD, "2026-12-08")).rejects.toThrow(DemoSeedRefused);
    await expect(seedPreviewDemo(conn.db, DEMO_PASSWORD, "2026-12-08")).rejects.toThrow(/nagy\.reka@example\.hu/);

    expect(await count(sql`select count(*) as n from users`)).toBe(2);
    expect(await snapshot([real, taken])).toEqual(before);
    expect(await asSystem(conn.db, (tx) => tx.select().from(t.ingredients).orderBy(t.ingredients.id))).toEqual(ingredientsBefore);
  }, 60_000);

  it("loads the demo next to the real accounts without changing them", async () => {
    // The tester moves to another address; then the demo may load.
    await asSystem(conn.db, (tx) => tx.update(t.users).set({ email: "reka.valodi@example.com" }).where(eq(t.users.id, taken)));
    const before = await snapshot([real, taken]);
    expect(before.diets).toHaveLength(0);
    expect(before.orders).toHaveLength(0);

    expect(await seedPreviewDemo(conn.db, DEMO_PASSWORD, "2026-12-08")).toEqual({ created: true });
    expect(await seedPreviewDemo(conn.db, DEMO_PASSWORD, "2026-12-08")).toEqual({ created: false });

    expect(await snapshot([real, taken])).toEqual(before);
    const emails = (await asSystem(conn.db, (tx) => tx.select({ email: t.users.email }).from(t.users))).map((r) => r.email).sort();
    expect(emails).toEqual([...DEMO_EMAILS, "reka.valodi@example.com", "valodi.teszt@example.com"].sort());
    expect(await count(sql`select count(*) as n from orders`)).toBe(4);

    // Both kinds sign in, each with their own password.
    expect((await authenticate(conn.db, "valodi.teszt@example.com", PASSWORD)).ok).toBe(true);
    expect((await authenticate(conn.db, "valodi.teszt@example.com", DEMO_PASSWORD)).ok).toBe(false);
    expect((await authenticate(conn.db, DEMO_ADMIN_EMAIL, DEMO_PASSWORD)).ok).toBe(true);
  }, 60_000);

  it("adds the demo kitchen account to a demo database loaded before it, once", async () => {
    await asSystem(conn.db, (tx) => tx.delete(t.users).where(eq(t.users.email, "konyha@example.hu")));
    expect(await ensureDemoKitchen(conn.db, DEMO_PASSWORD)).toBe(true);
    expect(await ensureDemoKitchen(conn.db, DEMO_PASSWORD)).toBe(false);
    expect((await authenticate(conn.db, "konyha@example.hu", DEMO_PASSWORD)).ok).toBe(true);
  }, 60_000);
});

describe("Preview demo data next to a real admin", () => {
  // Its own, always in-memory database: here a real admin exists before the demo.
  let own: Connection;
  beforeAll(async () => {
    own = connect("pglite:memory");
    await migrate(own);
  }, 60_000);
  afterAll(async () => {
    await own?.close();
  });

  it("refuses: that is not a Preview test database – nothing changes", async () => {
    await createAdmin(own.db, { email: "valodi.admin@example.com", lastName: "Valódi", firstName: "Admin", password: PASSWORD });
    await expect(seedPreviewDemo(own.db, DEMO_PASSWORD, "2026-12-08")).rejects.toThrow(/valódi admin/);
    const users = await asSystem(own.db, (tx) => tx.select({ email: t.users.email }).from(t.users));
    expect(users.map((u) => u.email)).toEqual(["valodi.admin@example.com"]);
  }, 60_000);
});
