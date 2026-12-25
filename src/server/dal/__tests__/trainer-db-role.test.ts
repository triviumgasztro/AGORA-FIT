import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import * as trainer from "@/server/dal/trainer";
import { todayIso } from "@/lib/ordering/calendar";

/*
 * The trainer's own database role (0024, agora_trainer) – proven by direct SQL, not through the screens:
 *  - no payment state (orders.payment_status), no delivery address, no prepaid-discount row, none of the guest's own
 *    questionnaire tables and functions, none of the staff tables;
 *  - the missing right belongs to the ROLE: even with a forged guest context the column stays closed;
 *  - the trainer still sees what the trainer screens need (the assigned guests' orders and meals);
 *  - the guest keeps the own payment state (the guest's role, agora_app, is unchanged);
 *  - the trainer's role never has more than the guest's, and every row-level rule of the guest's role covers it too.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = todayIso(Date.now());
const u = {} as Record<"trainer" | "eszter" | "admin", AuthUser>;
let eszterCustomer = 0;
let prepaidOrder = 0;

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const as = (who: AuthUser, q: SQL) =>
  withContext(conn.db, contextOf(who), async (tx) => (await tx.execute(q)).rows as Record<string, unknown>[]).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
  });
/** A transaction in the given database role with a hand-made context (as if the application had been tricked). */
const forged = (dbRole: string, settings: Record<string, string>, q: SQL) =>
  conn.db
    .transaction(async (tx) => {
      for (const [k, v] of Object.entries(settings)) await tx.execute(sql`select set_config(${k}, ${v}, true)`);
      await tx.execute(sql.raw(`set local role ${dbRole}`));
      return (await tx.execute(q)).rows as Record<string, unknown>[];
    })
    .catch((e: unknown) => {
      throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
    });

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.trainer = await login("szabo.daniel@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.admin = await login("admin@example.hu");
  eszterCustomer = u.eszter.customerId!;
  // A prepaid-discount row on one of Eszter's orders (the system context only, as a migration would).
  const [o] = await sys(sql`select id from orders where number = 'AF-2026-0419'`);
  prepaidOrder = Number(o.id);
  await sys(sql`insert into order_discounts (order_id, rule_key, type, label, kind, value, base, amount)
    values (${prepaidOrder}, 'elore_fizetett', 'elore_fizetett_heti', 'Előre fizetett heti rendelés', 'szazalek', 10, 1000, 100)`);
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("the trainer's database role", () => {
  it("runs as agora_trainer, not as the guest's role", async () => {
    expect(await as(u.trainer, sql`select current_user::text as r`)).toEqual([{ r: "agora_trainer" }]);
    expect(await as(u.eszter, sql`select current_user::text as r`)).toEqual([{ r: "agora_app" }]);
  });

  it("cannot read the payment state, in any form of query", async () => {
    await expect(as(u.trainer, sql`select payment_status from orders`)).rejects.toThrow(/permission denied/);
    await expect(as(u.trainer, sql`select * from orders`)).rejects.toThrow(/permission denied/);
    await expect(as(u.trainer, sql`select o.number from orders o where o.payment_status = 'fizetve'`)).rejects.toThrow(/permission denied/);
    await expect(as(u.trainer, sql`select row_to_json(o) from orders o`)).rejects.toThrow(/permission denied/);
    await expect(as(u.trainer, sql`select count(*) from orders group by payment_status`)).rejects.toThrow(/permission denied/);
  });

  it("cannot read it even with a forged guest context: the right is missing from the role itself", async () => {
    const guest = { "app.role": "ugyfel", "app.user_id": String(u.eszter.userId), "app.customer_id": String(eszterCustomer) };
    await expect(forged("agora_trainer", guest, sql`select payment_status from orders`)).rejects.toThrow(/permission denied/);
    await expect(forged("agora_trainer", guest, sql`select street from delivery_profiles`)).rejects.toThrow(/permission denied/);
    // The same forged context in the guest's role does see it: the difference is the role.
    expect((await forged("agora_app", guest, sql`select payment_status::text as p from orders`)).length).toBeGreaterThan(0);
  });

  it("sees no prepaid-discount row (payment method), but the guest and the admin do", async () => {
    const trainerSees = await as(u.trainer, sql`select rule_key from order_discounts where order_id = ${prepaidOrder}`);
    expect(trainerSees).toEqual([]);
    expect(await as(u.eszter, sql`select rule_key from order_discounts where order_id = ${prepaidOrder}`)).toEqual([{ rule_key: "elore_fizetett" }]);
    expect(await as(u.admin, sql`select rule_key from order_discounts where order_id = ${prepaidOrder}`)).toEqual([{ rule_key: "elore_fizetett" }]);
    // The trainer's own coupon on another order stays visible.
    const coupon = await as(u.trainer, sql`select d.rule_key from order_discounts d join orders o on o.id = d.order_id where o.number = 'AF-2026-0412'`);
    expect(coupon.length).toBe(1);
  });

  it("has no right to addresses, the guest's questionnaire, the guest's own functions or the staff tables", async () => {
    for (const q of [
      sql`select * from delivery_profiles`,
      sql`select * from ai_profiles`,
      sql`select * from ai_generations`,
      sql`select * from risk_acknowledgements`,
      sql`select address_snapshot from orders`,
      sql`select app_my_order_address(1)`,
      sql`select app_set_my_path('onallo')`,
      sql`select * from refunds`,
      sql`select * from order_item_swaps`,
      sql`select * from audit_log`,
      sql`select * from retention_policies`,
    ]) {
      await expect(as(u.trainer, q)).rejects.toThrow(/permission denied/);
    }
  });

  it("still sees what the trainer's screens need, for the assigned guests only", async () => {
    const orders = await as(u.trainer, sql`select number, status::text as status, total from orders where customer_id = ${eszterCustomer} order by number`);
    expect(orders.map((o) => o.number)).toEqual(["AF-2026-0398", "AF-2026-0412", "AF-2026-0419"]);
    // Only the trainer's own guests: the same as the system sees for them.
    const all = await as(u.trainer, sql`select number from orders order by number`);
    const assigned = await sys(sql`select o.number from orders o join customers c on c.id = o.customer_id join trainers t on t.id = c.trainer_id
      join users tu on tu.id = t.user_id where tu.email = 'szabo.daniel@example.hu' order by o.number`);
    expect(all).toEqual(assigned);
    expect((await as(u.trainer, sql`select count(*)::int as n from order_items`))[0].n).toBeGreaterThan(0);
    const screen = await trainer.getCustomerOrders(conn.db, u.trainer, eszterCustomer);
    expect(screen.map((o) => o.id).sort()).toEqual(["AF-2026-0398", "AF-2026-0412", "AF-2026-0419"]);
    expect(JSON.stringify(screen)).not.toMatch(/payment|fizetve|fizetesre_var|elore_fizetett/);
  });

  it("leaves the guest's own payment state readable to the guest", async () => {
    const mine = await as(u.eszter, sql`select number, payment_status::text as p from orders order by number`);
    expect(mine.map((o) => o.number)).toEqual(["AF-2026-0398", "AF-2026-0412", "AF-2026-0419"]);
    expect(mine.every((o) => typeof o.p === "string")).toBe(true);
  });
});

describe("the trainer's role stays narrower than the guest's (guards for later migrations)", () => {
  it("never has a table, column or function right the guest's role lacks", async () => {
    const extraColumns = await sys(sql`
      select table_name, column_name, privilege_type from information_schema.column_privileges where grantee = 'agora_trainer'
      except
      select table_name, column_name, privilege_type from information_schema.column_privileges where grantee = 'agora_app'`);
    expect(extraColumns).toEqual([]);
    const extraTables = await sys(sql`
      select table_name, privilege_type from information_schema.table_privileges where grantee = 'agora_trainer'
      except
      select table_name, privilege_type from information_schema.table_privileges where grantee = 'agora_app'`);
    expect(extraTables).toEqual([]);
    const extraFunctions = await sys(sql`
      select p.oid::regprocedure::text as fn from pg_proc p cross join lateral aclexplode(p.proacl) a
      where a.grantee = 'agora_trainer'::regrole
      except
      select p.oid::regprocedure::text from pg_proc p cross join lateral aclexplode(p.proacl) a where a.grantee = 'agora_app'::regrole`);
    expect(extraFunctions).toEqual([]);
  });

  it("is covered by every row-level rule that covers the guest's role", async () => {
    const missing = await sys(sql`select tablename, policyname from pg_policies
      where 'agora_app' = any(roles) and not ('agora_trainer' = any(roles))`);
    expect(missing).toEqual([]);
  });

  it("lacks exactly the closed rights", async () => {
    const [r] = await sys(sql`select
      has_column_privilege('agora_trainer', 'orders', 'payment_status', 'SELECT') as payment,
      has_column_privilege('agora_app', 'orders', 'payment_status', 'SELECT') as guest_payment,
      has_table_privilege('agora_trainer', 'delivery_profiles', 'SELECT') as addresses,
      has_table_privilege('agora_trainer', 'ai_profiles', 'SELECT') as questionnaire,
      has_function_privilege('agora_trainer', 'app_my_order_address(integer)', 'EXECUTE') as address_fn,
      has_column_privilege('agora_trainer', 'orders', 'total', 'SELECT') as total`);
    expect(r).toEqual({ payment: false, guest_payment: true, addresses: false, questionnaire: false, address_fn: false, total: true });
  });
});
