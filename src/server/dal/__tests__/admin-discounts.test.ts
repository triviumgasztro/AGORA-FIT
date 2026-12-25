import { forcedToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext, type DbContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import * as D from "@/server/dal/admin-discounts";
import { todayIso } from "@/lib/ordering/calendar";
import { pinDatabaseToday } from "./test-clock";

/*
 * 0027: the admin's discount rules. Every change needs a basis and is logged by the database (old and new values);
 * a rule is never deleted and its identity does not change; a used coupon keeps its code. Decision D8 – no stacking
 * at launch – is kept: switching it on is refused by the database too, so nothing combines. Placed orders keep their
 * prices and discount lines (0023). The values used here are TEST DATA, not business rules.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = forcedToday ?? todayIso(Date.now());
const u = {} as Record<"admin" | "eszter" | "trainer" | "kitchen", AuthUser>;
const BASIS = "tesztadat – nem üzleti döntés";

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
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
const ruleId = async (key: string) => Number((await sys(sql`select id from discount_rules where key = ${key}`))[0].id);
const input = (over: Partial<D.DiscountRuleInput> = {}): D.DiscountRuleInput => ({
  label: "Teszt kedvezmény",
  amount: 10,
  active: true,
  validFrom: null,
  validTo: null,
  priority: 50,
  maxUses: null,
  maxUsesPerCustomer: null,
  minBasket: null,
  minDaysPerWeek: null,
  minMealsPerDay: null,
  combinableWith: [],
  ...over,
});
const placed = async () =>
  (
    await sys(sql`select o.number, o.total, o.discount_total, d.rule_key, d.value::float8 as value, d.amount, d.base,
                         (select string_agg(i.unit_price::text, ',' order by i.id) from order_items i where i.order_id = o.id) as prices
                  from orders o left join order_discounts d on d.order_id = o.id order by o.id`)
  ).map((r) => JSON.stringify(r));

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.admin = await login("admin@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
  u.kitchen = await login("konyha@example.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("overview", () => {
  it("lists every rule with its use; stacking is off (D8), so no two rules combine", async () => {
    const { rules, settings } = await D.listDiscountRules(conn.db, u.admin);
    expect(settings.stackingEnabled).toBe(false);
    expect(rules.map((r) => r.key).sort()).toEqual(["edzoi_ajanlas", "elore_fizetett", "kupon-edzo-1-szabo10"]);
    const coupon = rules.find((r) => r.key === "kupon-edzo-1-szabo10")!;
    expect(coupon).toMatchObject({ type: "kupon", code: "SZABO10", trainer: expect.any(String), usedOn: 1 });
    for (const a of rules) for (const b of rules) expect(D.combinesNow(settings.stackingEnabled, { ...a, combinableWith: D.DISCOUNT_TYPES }, { ...b, combinableWith: D.DISCOUNT_TYPES })).toBe(false);
    expect(D.combinesNow(true, { type: "kupon", combinableWith: ["napi"] }, { type: "napi", combinableWith: ["kupon"] })).toBe(true);
    expect(D.combinesNow(true, { type: "kupon", combinableWith: ["napi"] }, { type: "napi", combinableWith: [] })).toBe(false);
  });

  it("only an admin may read or change the rules", async () => {
    for (const who of [u.eszter, u.trainer, u.kitchen]) {
      await expect(D.listDiscountRules(conn.db, who)).rejects.toThrow();
      await expect(D.updateDiscountRule(conn.db, who, 1, input(), BASIS)).rejects.toThrow();
      await expect(D.createDiscountRule(conn.db, who, "kupon", "szazalek", "PROBA-1", input(), BASIS)).rejects.toThrow();
    }
  });
});

describe("changing a rule", () => {
  it("needs a basis and valid values", async () => {
    const id = await ruleId("elore_fizetett");
    expect(await D.updateDiscountRule(conn.db, u.admin, id, input(), "  ")).toMatchObject({ ok: false });
    expect(await D.updateDiscountRule(conn.db, u.admin, id, input({ amount: 0 }), BASIS)).toMatchObject({ ok: false });
    expect(await D.updateDiscountRule(conn.db, u.admin, id, input({ amount: 101 }), BASIS)).toMatchObject({ ok: false });
    expect(await D.updateDiscountRule(conn.db, u.admin, id, input({ validFrom: "2027-02-01", validTo: "2027-01-01" }), BASIS)).toMatchObject({ ok: false });
    expect(await D.updateDiscountRule(conn.db, u.admin, id, input({ minDaysPerWeek: 8 }), BASIS)).toMatchObject({ ok: false });
    expect(await D.updateDiscountRule(conn.db, u.admin, id, input({ combinableWith: ["ismeretlen"] }), BASIS)).toMatchObject({ ok: false });
    expect(await D.updateDiscountRule(conn.db, u.admin, 999_999, input(), BASIS)).toMatchObject({ ok: false });
  });

  it("is logged by the database with old and new values and the basis; placed orders keep their prices and discounts", async () => {
    const before = await placed();
    const id = await ruleId("kupon-edzo-1-szabo10");
    const [cur] = await sys(sql`select max_uses, max_uses_per_customer from discount_rules where id = ${id}`);
    // As the edit form sends it: the unchanged fields keep their current values.
    const r = await D.updateDiscountRule(
      conn.db,
      u.admin,
      id,
      input({
        label: "Szabó Dániel vendégeinek – 15%",
        amount: 15,
        priority: 50,
        combinableWith: ["napi"],
        maxUses: cur.max_uses as number | null,
        maxUsesPerCustomer: cur.max_uses_per_customer as number | null,
      }),
      BASIS,
    );
    expect(r).toEqual({ ok: true, value: undefined });
    const [row] = await sys(sql`select value::float8 as v, label, combinable_with as c from discount_rules where id = ${id}`);
    expect(row).toMatchObject({ v: 0.15, label: "Szabó Dániel vendégeinek – 15%", c: ["napi"] });

    const [log] = await sys(sql`select role, action, details, user_id from audit_log where entity = 'discount_rules' and entity_id = ${id} order by id desc limit 1`);
    expect(log).toMatchObject({ role: "admin", action: "kedvezmeny_modositas", user_id: u.admin.userId });
    const details = log.details as { changes: Record<string, { old: unknown; new: unknown }>; note: string };
    expect(details.note).toBe(BASIS);
    expect(details.changes.value).toEqual({ old: 0.1, new: 0.15 });
    expect(details.changes.combinable_with).toEqual({ old: [], new: ["napi"] });
    expect(Object.keys(details.changes).sort()).toEqual(["combinable_with", "label", "value"]);

    // AF-2026-0412 was placed with the 10% coupon: its line, amount and prices are unchanged.
    expect(await placed()).toEqual(before);
    expect(before.some((x) => x.includes('"rule_key":"kupon-edzo-1-szabo10"') && x.includes('"amount":3405'))).toBe(true);
    const log2 = await D.discountRuleLog(conn.db, u.admin);
    expect(log2[0]).toMatchObject({ action: "kedvezmeny_modositas", details: { note: BASIS } });
  });

  it("a trainer's coupon keeps the trainer-coupon cap", async () => {
    const id = await ruleId("kupon-edzo-1-szabo10");
    expect(await D.updateDiscountRule(conn.db, u.admin, id, input({ amount: 30 }), BASIS)).toMatchObject({ ok: false, error: expect.stringContaining("25%") });
  });

  it("a placed order's discount lines and prices cannot be rewritten, even directly", async () => {
    const before = await placed();
    await expect(raw(contextOf(u.admin), sql`update order_discounts set amount = 1`)).rejects.toThrow();
    await expect(raw(contextOf(u.admin), sql`update order_items set unit_price = unit_price + 1`)).rejects.toThrow();
    await expect(raw(contextOf(u.admin), sql`delete from order_discounts`)).rejects.toThrow();
    expect(await placed()).toEqual(before);
  });
});

describe("protections in the database", () => {
  it("a rule is never deleted and its identity does not change", async () => {
    const id = await ruleId("elore_fizetett");
    await expect(raw(contextOf(u.admin), sql`delete from discount_rules where id = ${id}`)).rejects.toThrow(/nem törölhető/);
    await expect(raw(contextOf(u.admin), sql`update discount_rules set type = 'kupon' where id = ${id}`)).rejects.toThrow(/azonosító/);
    await expect(raw(contextOf(u.admin), sql`update discount_rules set key = 'masik' where id = ${id}`)).rejects.toThrow(/azonosító/);
    await expect(raw(contextOf(u.admin), sql`update discount_rules set trainer_id = 2 where id = ${id}`)).rejects.toThrow(/azonosító/);
  });

  it("a used coupon keeps its code", async () => {
    const id = await ruleId("kupon-edzo-1-szabo10");
    await expect(raw(contextOf(u.admin), sql`update discount_rules set code = 'MASIK10' where id = ${id}`)).rejects.toThrow(/felhasznált kupon/);
  });

  it("D8: stacking cannot be switched on by the admin, not even directly", async () => {
    await expect(raw(contextOf(u.admin), sql`update discount_settings set stacking_enabled = true where id = 1`)).rejects.toThrow(/D8/);
    expect((await sys(sql`select stacking_enabled as s from discount_settings`))[0].s).toBe(false);
  });

  it("no guest, trainer or kitchen account can write a rule directly", async () => {
    for (const who of [u.eszter, u.trainer, u.kitchen]) {
      await expect(raw(contextOf(who), sql`update discount_rules set value = 0.9`)).rejects.toThrow();
      await expect(
        raw(contextOf(who), sql`insert into discount_rules (key, type, label, kind, value) values ('x', 'kupon', 'x', 'szazalek', 0.5)`),
      ).rejects.toThrow();
      await expect(raw(contextOf(who), sql`update discount_settings set stacking_enabled = true`)).rejects.toThrow();
    }
    expect((await sys(sql`select max(value)::float8 as m from discount_rules`))[0].m).toBeLessThanOrEqual(0.15);
  });
});

describe("new rules", () => {
  it("a general coupon: valid code, no clash with a referral code, basis required; created switched off; logged", async () => {
    expect(await D.createDiscountRule(conn.db, u.admin, "kupon", "szazalek", "ab", input(), BASIS)).toMatchObject({ ok: false });
    expect(await D.createDiscountRule(conn.db, u.admin, "kupon", "szazalek", "SZABO-D-24", input(), BASIS)).toMatchObject({ ok: false, error: expect.stringContaining("ajánlói") });
    expect(await D.createDiscountRule(conn.db, u.admin, "kupon", "szazalek", "SZABO10", input(), BASIS)).toMatchObject({ ok: false, error: expect.stringContaining("foglalt") });
    expect(await D.createDiscountRule(conn.db, u.admin, "kupon", "szazalek", "PROBA-10", input(), "")).toMatchObject({ ok: false });
    const r = await D.createDiscountRule(conn.db, u.admin, "kupon", "szazalek", "proba-10", input({ active: false, maxUses: 20, maxUsesPerCustomer: 1 }), BASIS);
    expect(r.ok).toBe(true);
    const id = r.ok ? r.value : 0;
    const [row] = await sys(sql`select key, code, active, value::float8 as v, trainer_id, scope::text as scope, max_uses, created_by from discount_rules where id = ${id}`);
    expect(row).toMatchObject({ key: "kupon-proba-10", code: "PROBA-10", active: false, v: 0.1, trainer_id: null, scope: "etel", max_uses: 20, created_by: u.admin.userId });
    const [log] = await sys(sql`select action, details from audit_log where entity = 'discount_rules' and entity_id = ${id}`);
    expect(log).toMatchObject({ action: "kedvezmeny_letrehozas", details: { note: BASIS, kind: "szazalek" } });
    // A new rule logs only the values it has (no empty validity dates).
    expect(Object.keys((log.details as { changes: object }).changes).sort()).toEqual(
      ["active", "code", "combinable_with", "conditions", "kind", "label", "max_uses", "max_uses_per_customer", "priority", "value"],
    );
  });

  it("a daily rule has no code; a fixed amount is whole forints", async () => {
    expect(await D.createDiscountRule(conn.db, u.admin, "napi", "fix", "KOD-1234", input({ amount: 500 }), BASIS)).toMatchObject({ ok: false });
    expect(await D.createDiscountRule(conn.db, u.admin, "napi", "fix", null, input({ amount: 500.5 }), BASIS)).toMatchObject({ ok: false });
    const r = await D.createDiscountRule(conn.db, u.admin, "napi", "fix", null, input({ amount: 500, active: false, minMealsPerDay: 3 }), BASIS);
    expect(r.ok).toBe(true);
    const [row] = await sys(sql`select type::text as type, kind::text as kind, value::float8 as v, code, conditions from discount_rules where id = ${r.ok ? r.value : 0}`);
    expect(row).toMatchObject({ type: "napi", kind: "fix", v: 500, code: null, conditions: { minMealsPerDay: 3 } });
    // @ts-expect-error – only a coupon or a daily rule can be made here
    expect(await D.createDiscountRule(conn.db, u.admin, "edzoi_ajanlas", "szazalek", null, input(), BASIS)).toMatchObject({ ok: false });
  });

  it("every change so far is in the log (the demo's two base rules by the system, its trainer coupon by the admin)", async () => {
    const rows = await sys(sql`select role, action, count(*) as n from audit_log where entity = 'discount_rules' group by role, action order by role, action`);
    expect(rows.map((r) => `${String(r.role)}:${String(r.action)}:${Number(r.n)}`)).toEqual([
      "admin:kedvezmeny_letrehozas:3",
      "admin:kedvezmeny_modositas:1",
      "system:kedvezmeny_letrehozas:2",
    ]);
  });
});
