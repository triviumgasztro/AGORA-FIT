import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { connect, migrate, type Connection } from "../connect";
import { asSystem } from "../context";
import { seedPreviewDemo } from "../demo";
import { describeDemoTrainer, repairDemoTrainers } from "../demo-trainers";
import { createSession, resolveSession, signIn } from "@/server/auth/core";

// The Preview build's repair of the two demo trainers (scripts/preview-db.ts).
let conn: Connection;
const OLD = "regi-demo-jelszo-1";
const NEW = "uj-demo-jelszo-2026";
const sys = async (q: ReturnType<typeof sql>) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedPreviewDemo(conn.db, OLD, "2026-12-08");
}, 60_000);

afterAll(async () => {
  await conn?.close();
});

describe("demo trainers on the Preview", () => {
  it("sets the password to the current DEMO_PASSWORD, clears a lock and proves the sign-in; the password is never in the report", async () => {
    // Szabó Dániel was locked out after failed attempts and still has a session from before.
    await sys(sql`update users set locked_until = now() + interval '10 minutes', failed_logins = 0 where email = 'szabo.daniel@example.hu'`);
    const [szabo] = await sys(sql`select id from users where email = 'szabo.daniel@example.hu'`);
    const old = await createSession(conn.db, Number(szabo.id));
    expect(await signIn(conn.db, "molnar.kata@example.hu", NEW)).toEqual({ ok: false, reason: "hibas" });

    const report = await repairDemoTrainers(conn.db, NEW);
    expect(report).toEqual([
      expect.objectContaining({ email: "szabo.daniel@example.hu", exists: true, role: "edzo", active: true, trainerProfile: "aktiv", passwordMatched: false, wasLocked: true, reset: true, login: "sikeres" }),
      expect.objectContaining({ email: "molnar.kata@example.hu", exists: true, role: "edzo", active: true, trainerProfile: "aktiv", passwordMatched: false, wasLocked: false, reset: true, login: "sikeres" }),
    ]);
    expect(await resolveSession(conn.db, old.token)).toBeNull(); // signed out everywhere after the change
    expect((await signIn(conn.db, "szabo.daniel@example.hu", OLD)).ok).toBe(false);
    const lines = report.map(describeDemoTrainer).join("\n");
    expect(lines).not.toContain(NEW);
    expect(lines).not.toMatch(/scrypt|\$/);
    // The check's own sign-ins leave no session behind and no failed attempt.
    expect(await sys(sql`select count(*)::int as n from sessions`)).toEqual([{ n: 0 }]);

    // Run again (every Preview build): nothing to change.
    const again = await repairDemoTrainers(conn.db, NEW);
    expect(again.map((r) => r.exists && [r.reset, r.login])).toEqual([[false, "sikeres"], [false, "sikeres"]]);
  });

  it("reports a missing or inactive account and creates or changes nothing", async () => {
    await sys(sql`update users set email = 'atnevezett.kata@example.hu' where email = 'molnar.kata@example.hu'`);
    await sys(sql`update users set active = false where email = 'szabo.daniel@example.hu'`);
    const [before] = await sys(sql`select password_hash, failed_logins from users where email = 'szabo.daniel@example.hu'`);
    const users = await sys(sql`select count(*)::int as n from users`);

    const report = await repairDemoTrainers(conn.db, "harmadik-jelszo-99");
    expect(report[1]).toEqual({ email: "molnar.kata@example.hu", exists: false });
    expect(describeDemoTrainer(report[1])).toBe("molnar.kata@example.hu: NINCS ilyen fiók – nem hoztam létre.");
    expect(report[0]).toMatchObject({ active: false, passwordMatched: false, reset: true, login: "nem_probaltam" });
    expect(describeDemoTrainer(report[0])).toContain("a fiók inaktív (nem módosítottam)");
    expect(await sys(sql`select count(*)::int as n from users`)).toEqual(users);
    const [after] = await sys(sql`select active, failed_logins from users where email = 'szabo.daniel@example.hu'`);
    expect(after).toEqual({ active: false, failed_logins: before.failed_logins });
  });
});
