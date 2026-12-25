import { forcedToday, pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import { todayIso } from "@/lib/ordering/calendar";
import {
  approveRetention,
  getRetention,
  lastRetentionDryRun,
  RETENTION_KINDS,
  retentionDryRun,
  setRetention,
} from "@/server/dal/admin-retention";

/*
 * 2026-12-25 G7 (0029): configurable retention rules – period, action (deletion or anonymisation), basis; a draft
 * approved separately; a logged dry run. Proven here: nothing is deleted or changed by any of it (not even with
 * approved rules and data past the period), any change voids the approval, only the admin may do any of it, and nobody
 * may write the table directly.
 */

const PW = "demo-jelszo-123";
let conn: Connection;
const u = {} as Record<"admin" | "admin2" | "bence" | "trainer" | "kitchen", AuthUser>;

const today = forcedToday ?? todayIso(Date.now());
async function login(email: string): Promise<AuthUser> {
  const r = await authenticate(conn.db, email, PW);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const as = (user: AuthUser, q: SQL) => withContext(conn.db, contextOf(user), (tx) => tx.execute(q));
const owner = async (q: SQL) => (await conn.db.execute(q)).rows as Record<string, unknown>[];
/** Row counts of every table a rule could touch. */
const COUNTED = ["audit_log", "order_status_history", "notifications", "sessions", "password_resets", "ai_generations", "diet_uploads", "orders", "ai_profiles", "users", "customers"];
async function counts() {
  const out: Record<string, number> = {};
  for (const t of COUNTED) out[t] = Number((await owner(sql.raw(`select count(*) as n from ${t}`)))[0].n);
  return out;
}

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PW, today);
  u.admin = await login("admin@example.hu");
  u.bence = await login("toth.bence@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
  u.kitchen = await login("konyha@example.hu");
  const other = (await owner(sql`select email from users where role = 'admin' and email <> 'admin@example.hu' and active order by id limit 1`))[0];
  u.admin2 = await login(String(other.email));
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("retention rules (0029)", () => {
  it("lists every category, none decided; the new categories count their own data", async () => {
    const rows = await getRetention(conn.db, u.admin);
    expect(rows.map((r) => r.kind)).toEqual([...RETENTION_KINDS]);
    expect(rows.every((r) => r.status === "nincs_dontes" && r.months === null && r.action === null && r.older === null)).toBe(true);
    const by = Object.fromEntries(rows.map((r) => [r.kind, r]));
    expect(by.orders.total).toBe(Number((await owner(sql`select count(*) as n from orders`))[0].n));
    expect(by.inactive_accounts.total).toBe(Number((await owner(sql`select count(*) as n from users where role = 'ugyfel'`))[0].n));
    expect(by.ai_profiles.total).toBe(Number((await owner(sql`select count(*) as n from ai_profiles`))[0].n));
    expect(by.diet_uploads.total).toBe(0);
  });

  it("validates the rule; a draft may leave the action open but cannot be approved like that", async () => {
    expect(await setRetention(conn.db, u.admin, "orders", 12, "")).toMatchObject({ ok: false });
    expect(await setRetention(conn.db, u.admin, "orders", 0, "x")).toMatchObject({ ok: false });
    expect(await setRetention(conn.db, u.admin, "orders", 241, "x")).toMatchObject({ ok: false });
    expect(await setRetention(conn.db, u.admin, "orders", 12, "x", "kidobas")).toMatchObject({ ok: false, error: "Ismeretlen művelet." });
    expect(await setRetention(conn.db, u.admin, "orders", null, "x", "torles")).toMatchObject({ ok: false });
    expect(await setRetention(conn.db, u.admin, "nincs_ilyen", 12, "x")).toMatchObject({ ok: false, error: "Ismeretlen adatkör." });
    // Directly, the database says the same.
    await expect(as(u.admin, sql`select app_retention_set_rule('orders', 12, 'kidobas', 'x')`)).rejects.toThrow();
    await expect(as(u.admin, sql`select app_retention_set_rule('orders', null, 'torles', 'x')`)).rejects.toThrow();

    expect(await approveRetention(conn.db, u.admin, "orders")).toMatchObject({ ok: false, error: expect.stringMatching(/Csak rögzített/) });
    expect(await setRetention(conn.db, u.admin, "orders", 96, "TESZT: számviteli szabály szerint (nem valós döntés)")).toEqual({ ok: true, value: undefined });
    expect((await getRetention(conn.db, u.admin)).find((r) => r.kind === "orders")).toMatchObject({ status: "tervezet", months: 96, action: null });
    expect(await approveRetention(conn.db, u.admin, "orders")).toMatchObject({ ok: false, error: expect.stringMatching(/mi történjen/) });
    // Back to "no decision": the period and the action go, the basis is kept for the record.
    expect(await setRetention(conn.db, u.admin, "orders", null, "TESZT: visszavonva")).toMatchObject({ ok: true });
    expect((await getRetention(conn.db, u.admin)).find((r) => r.kind === "orders")).toMatchObject({ status: "nincs_dontes", months: null, action: null });
  });

  it("approves a complete draft; any later change voids the approval; everything is logged", async () => {
    expect(await setRetention(conn.db, u.admin, "sessions", 6, "TESZT: adatkezelési tájékoztató 4.2 pont (nem valós)", "torles")).toMatchObject({ ok: true });
    expect(await approveRetention(conn.db, u.admin2, "sessions")).toEqual({ ok: true, value: undefined });
    let row = (await getRetention(conn.db, u.admin)).find((r) => r.kind === "sessions")!;
    expect(row).toMatchObject({ status: "jovahagyva", months: 6, action: "torles" });
    expect(row.approvedAt).not.toBeNull();
    expect(row.approvedBy).not.toBe(row.decidedBy);
    expect(await approveRetention(conn.db, u.admin, "sessions")).toMatchObject({ ok: false });

    expect(await setRetention(conn.db, u.admin, "sessions", 3, "TESZT: módosítva", "torles")).toMatchObject({ ok: true });
    row = (await getRetention(conn.db, u.admin)).find((r) => r.kind === "sessions")!;
    expect(row).toMatchObject({ status: "tervezet", months: 3, approvedAt: null, approvedBy: null });

    const log = await owner(sql`select action, details from audit_log where entity = 'retention_policies' and details ->> 'kind' = 'sessions' order by id`);
    expect(log.map((l) => l.action)).toEqual(["megorzes_beallitas", "megorzes_jovahagyas", "megorzes_beallitas"]);
    expect(log[2].details).toMatchObject({ old: 6, new: 3, wasApproved: true, action: "torles" });
  });

  it("the dry run counts what an approved rule would hit, logs it, and deletes or changes nothing", async () => {
    // Make some data older than any period: move a few timestamps back (as the owner, test-only).
    await owner(sql`update sessions set created_at = created_at - interval '5 years' where id in (select id from sessions order by id limit 2)`);
    await owner(sql`update order_status_history set changed_at = changed_at - interval '5 years' where id in (select id from order_status_history order by id limit 3)`);
    expect(await setRetention(conn.db, u.admin, "sessions", 1, "TESZT (nem valós)", "torles")).toMatchObject({ ok: true });
    expect(await approveRetention(conn.db, u.admin, "sessions")).toMatchObject({ ok: true });
    expect(await setRetention(conn.db, u.admin, "order_status_history", 1, "TESZT (nem valós)", "anonimizalas")).toMatchObject({ ok: true });
    expect(await approveRetention(conn.db, u.admin, "order_status_history")).toMatchObject({ ok: true });
    expect(await setRetention(conn.db, u.admin, "inactive_accounts", 1, "TESZT (nem valós)", "anonimizalas")).toMatchObject({ ok: true });

    const before = await counts();
    const policies = await owner(sql`select * from retention_policies order by kind`);
    const r = await retentionDryRun(conn.db, u.admin);
    expect(r.ok).toBe(true);
    const rows = r.ok ? r.value : [];
    expect(rows.find((x) => x.kind === "sessions")!.older).toBeGreaterThanOrEqual(2);
    expect(rows.find((x) => x.kind === "order_status_history")!.older).toBeGreaterThanOrEqual(3);
    expect(rows.find((x) => x.kind === "audit_log")!.older).toBeNull();

    // Nothing deleted, nothing changed; only one log row more.
    const after = await counts();
    expect({ ...after, audit_log: after.audit_log - 1 }).toEqual(before);
    expect(await owner(sql`select * from retention_policies order by kind`)).toEqual(policies);
    const last = await lastRetentionDryRun(conn.db, u.admin);
    expect(last).not.toBeNull();
    expect(last!.rows.find((x) => x.kind === "sessions")!.older).toBeGreaterThanOrEqual(2);
    expect((await owner(sql`select details ->> 'deleted' as d from audit_log where action = 'megorzes_probafuttatas' order by id desc limit 1`))[0].d).toBe("0");

    // There is no deleting function among the retention ones.
    const fns = await owner(sql`select proname from pg_proc where proname like 'app_retention%' order by 1`);
    expect(fns.map((f) => f.proname)).toEqual(["app_retention_approve", "app_retention_dry_run", "app_retention_report", "app_retention_set", "app_retention_set_rule"]);
  });

  it("only the admin: the guest, the trainer and the kitchen can do none of it, not even directly; nobody writes the table", async () => {
    for (const who of [u.bence, u.trainer, u.kitchen]) {
      await expect(getRetention(conn.db, who)).rejects.toThrow();
      for (const q of [
        sql`select app_retention_set_rule('orders', 12, 'torles', 'x')`,
        sql`select app_retention_approve('sessions')`,
        sql`select app_retention_dry_run()`,
        sql`select * from app_retention_report()`,
        sql`select * from retention_policies`,
      ])
        await expect(as(who, q)).rejects.toThrow();
    }
    for (const q of [
      sql`update retention_policies set status = 'jovahagyva'`,
      sql`insert into retention_policies (kind) values ('orders')`,
      sql`delete from retention_policies`,
    ])
      await expect(as(u.admin, q)).rejects.toThrow();
    // The database keeps an approved rule complete, even for the owner.
    await expect(owner(sql`update retention_policies set status = 'jovahagyva', approved_at = now() where kind = 'audit_log'`)).rejects.toThrow();
  });
});
