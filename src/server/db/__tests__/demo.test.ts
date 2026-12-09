import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { connect, migrate, type Connection } from "../connect";
import { asSystem } from "../context";
import { seedPreviewDemo } from "../demo";
import { authenticate, createSession, resolveSession } from "@/server/auth/core";

vi.mock("server-only", () => ({}));
const { landingOf } = await import("@/server/auth/session");

// The Preview database's demo data (scripts/preview-db.ts) must keep loading under every database rule.
let conn: Connection;

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
}, 60_000);

afterAll(async () => {
  await conn?.close();
});

const count = async (query: ReturnType<typeof sql>) =>
  Number(((await asSystem(conn.db, (tx) => tx.execute(query))).rows[0] as { n: number | string }).n);

describe("Preview demo data", () => {
  it("loads once, whole, and passes every database rule", async () => {
    expect(await seedPreviewDemo(conn.db, "demo-jelszo-123", "2026-12-08")).toEqual({ created: true });
    expect(await seedPreviewDemo(conn.db, "demo-jelszo-123", "2026-12-08")).toEqual({ created: false });

    expect(await count(sql`select count(*) as n from users`)).toBe(9);
    expect(await count(sql`select count(*) as n from users where role = 'konyha'`)).toBe(1);
    expect(await count(sql`select count(*) as n from users where role = 'admin'`)).toBe(3);
    expect(await count(sql`select count(*) as n from users where role = 'edzo'`)).toBe(2);
    expect(await count(sql`select count(*) as n from users where role = 'ugyfel'`)).toBe(3);
    expect(await count(sql`select count(*) as n from recipes where status = 'jovahagyva'`)).toBe(12);
    expect(await count(sql`select count(*) as n from ingredients where allergens is null`)).toBe(0);
    expect(await count(sql`select count(*) as n from orders`)).toBe(4);
    expect(await count(sql`select count(*) as n from order_items where status <> 'aktiv'`)).toBe(0);
    expect(await count(sql`select count(*) as n from severe_allergy_assessments where approved_by is not null and revoked_at is null`)).toBe(1);
    expect(await count(sql`select count(*) as n from risk_notices where active`)).toBe(1);
  }, 60_000);

  it("signs every role in with its real role from the session, onto its own start page", async () => {
    const cases = [
      ["admin@example.hu", "admin", "/admin"],
      ["admin2@example.hu", "admin", "/admin"],
      ["admin3@example.hu", "admin", "/admin"],
      ["molnar.kata@example.hu", "edzo", "/edzo"],
      ["szabo.daniel@example.hu", "edzo", "/edzo"],
      ["kovacs.eszter@example.hu", "ugyfel", "/vezerlopult"],
      ["nagy.reka@example.hu", "ugyfel", "/vezerlopult"],
    ] as const;
    for (const [email, role, home] of cases) {
      const r = await authenticate(conn.db, email, "demo-jelszo-123");
      if (!r.ok) throw new Error(`${email}: a belépés nem sikerült`);
      const { token } = await createSession(conn.db, r.userId);
      const user = await resolveSession(conn.db, token);
      expect(user?.role, email).toBe(role);
      expect(user && landingOf(user), email).toBe(home);
    }
  }, 30_000);
});
