import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext, type DbContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, registerCustomer, resolveSession, type AuthUser } from "@/server/auth/core";
import * as trainer from "@/server/dal/trainer";
import { getMyOrderDetail } from "@/server/dal/orders";
import { todayIso } from "@/lib/ordering/calendar";

/*
 * Package 5: what a trainer may not see or do. The guest's delivery address stays the guest's (and
 * the admin's): not in any trainer screen, and not readable in the trainer's database role either
 * (migration 0008). A trainer's coupon is only for that trainer's guests, and the invitation code
 * links a new guest to the trainer. Run on the demo data.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = todayIso(Date.now());
const u = {} as Record<"eszter" | "reka" | "szabo" | "molnar", AuthUser>;
let street = "";
let eszterOrder = 0;

async function login(email: string, password = PASSWORD) {
  const r = await authenticate(conn.db, email, password);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}

const raw = (ctx: DbContext, q: SQL) =>
  withContext(conn.db, ctx, async (tx) => (await tx.execute(q)).rows as Record<string, unknown>[]).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
  });
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.eszter = await login("kovacs.eszter@example.hu");
  u.reka = await login("nagy.reka@example.hu");
  u.szabo = await login("szabo.daniel@example.hu");
  u.molnar = await login("molnar.kata@example.hu");
  const [o] = await sys(sql`select id, address_snapshot from orders where number = 'AF-2026-0412'`);
  eszterOrder = o.id as number;
  street = (o.address_snapshot as { street: string }).street;
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("the delivery address", () => {
  it("is in the guest's delivery order (the test needs one)", () => {
    expect(street.length).toBeGreaterThan(3);
  });

  it("is not readable in the trainer's database role, though the trainer sees the guest's orders", async () => {
    const ctx = contextOf(u.szabo);
    expect(await raw(ctx, sql`select number from orders where id = ${eszterOrder}`)).toEqual([{ number: "AF-2026-0412" }]);
    await expect(raw(ctx, sql`select address_snapshot from orders where id = ${eszterOrder}`)).rejects.toThrow(/permission denied/);
    await expect(raw(ctx, sql`select * from orders where id = ${eszterOrder}`)).rejects.toThrow(/permission denied/);
    // 0024: the trainer's own database role may not even call the guest's address function, nor read the saved
    // delivery profiles (both used to return nothing; now the right itself is missing).
    await expect(raw(ctx, sql`select app_my_order_address(${eszterOrder}) as a`)).rejects.toThrow(/permission denied/);
    await expect(raw(ctx, sql`select street from delivery_profiles`)).rejects.toThrow(/permission denied/);
  });

  it("is given to the guest for their own order only", async () => {
    expect(await raw(contextOf(u.eszter), sql`select app_my_order_address(${eszterOrder}) ->> 'street' as s`)).toEqual([{ s: street }]);
    await expect(raw(contextOf(u.eszter), sql`select address_snapshot from orders`)).rejects.toThrow(/permission denied/);
    expect(await raw(contextOf(u.reka), sql`select app_my_order_address(${eszterOrder}) as a`)).toEqual([{ a: null }]);
    const detail = await getMyOrderDetail(conn.db, u.eszter, "AF-2026-0412");
    expect(detail?.address?.street).toBe(street);
  });

  it("appears in none of the trainer's screens", async () => {
    const [eszter] = await sys(sql`select c.id from customers c join users u on u.id = c.user_id where u.email = 'kovacs.eszter@example.hu'`);
    const cid = eszter.id as number;
    const seen = JSON.stringify([
      await trainer.listMyCustomers(conn.db, u.szabo),
      await trainer.getMyGuest(conn.db, u.szabo, cid),
      await trainer.getCustomerOrders(conn.db, u.szabo, cid),
      await trainer.listMyGuestOrders(conn.db, u.szabo),
      await trainer.trainerHome(conn.db, u.szabo, today),
    ]);
    expect(seen).toContain("AF-2026-0412");
    expect(seen).not.toContain(street);
    expect(seen).not.toMatch(/postalCode|postal_code|address/i);
    // Nor any payment data (state, method, refunds) – 2026-12-22: the guest's order list for the trainer had the state.
    expect(seen).not.toMatch(/payment|fizetesre_var|fizetve|visszaterit|refund/i);
  });
});

describe("the trainer's coupon", () => {
  it("cannot be redeemed in the database by a guest of another trainer or without one", async () => {
    const [rule] = await sys(sql`select id from discount_rules where code = 'SZABO10'`);
    const [reka] = await sys(sql`select c.id from customers c join users u on u.id = c.user_id where u.email = 'nagy.reka@example.hu'`);
    await expect(
      asSystem(conn.db, (tx) => tx.execute(sql`insert into discount_redemptions (rule_id, customer_id, order_id, code) values (${rule.id}, ${reka.id}, ${eszterOrder}, 'SZABO10')`)),
    ).rejects.toThrow();
    const [err] = await sys(sql`select 1 as x`); // the connection is still usable
    expect(err.x).toBe(1);
  });
});

describe("the invitation code", () => {
  it("links the new guest to the trainer (as typed from the link: any case, spaces), who then sees them", async () => {
    const r = await registerCustomer(conn.db, {
      lastName: "Meghívott",
      firstName: "Márk",
      email: "meghivott.mark@pelda.hu",
      phone: "+36 30 123 4567",
      password: "meghivott-jelszo-1",
      passwordConfirm: "meghivott-jelszo-1",
      trainerCode: "  molnar-k-25 ",
      acceptTerms: true,
      acceptHealthData: true,
    });
    expect(r.ok).toBe(true);
    const [row] = await sys(sql`
      select c.trainer_id, c.path, tr.user_id = ${u.molnar.userId} as is_molnar
      from customers c join users u on u.id = c.user_id join trainers tr on tr.id = c.trainer_id
      where u.email = 'meghivott.mark@pelda.hu'`);
    expect(row).toMatchObject({ path: "edzoi", is_molnar: true });
    const mine = await trainer.listMyCustomers(conn.db, u.molnar);
    expect(mine.map((c) => c.name)).toContain("Meghívott Márk");
    // and not the other trainer's
    expect((await trainer.listMyCustomers(conn.db, u.szabo)).map((c) => c.name)).not.toContain("Meghívott Márk");
  });

  it("refuses an unknown or switched-off code without creating the account", async () => {
    const input = (email: string, trainerCode: string) => ({
      lastName: "Próba",
      firstName: "Pál",
      email,
      phone: "+36 30 765 4321",
      password: "proba-jelszo-123",
      passwordConfirm: "proba-jelszo-123",
      trainerCode,
      acceptTerms: true,
      acceptHealthData: true,
    });
    const unknown = await registerCustomer(conn.db, input("proba1@pelda.hu", "NINCS-ILYEN-1"));
    expect(unknown).toMatchObject({ ok: false, errors: { trainerCode: "Ezt az ajánlói kódot nem ismerjük, vagy már nem érvényes." } });
    await sys(sql`update trainer_codes set active = false where code = 'MOLNAR-K-25'`);
    const off = await registerCustomer(conn.db, input("proba2@pelda.hu", "MOLNAR-K-25"));
    await sys(sql`update trainer_codes set active = true where code = 'MOLNAR-K-25'`);
    expect(off.ok).toBe(false);
    expect((await sys(sql`select count(*)::int as n from users where email in ('proba1@pelda.hu', 'proba2@pelda.hu')`))[0].n).toBe(0);
  });
});
