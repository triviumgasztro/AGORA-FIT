import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { connect, migrate, type Connection } from "../connect";
import { asSystem } from "../context";
import { seedPreviewDemo } from "../demo";
import { authenticate } from "@/server/auth/core";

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

    expect(await count(sql`select count(*) as n from users`)).toBe(7);
    expect(await count(sql`select count(*) as n from recipes where status = 'jovahagyva'`)).toBe(12);
    expect(await count(sql`select count(*) as n from ingredients where allergens is null`)).toBe(0);
    expect(await count(sql`select count(*) as n from orders`)).toBe(4);
    expect(await count(sql`select count(*) as n from order_items where status <> 'aktiv'`)).toBe(0);
    expect(await count(sql`select count(*) as n from severe_allergy_assessments where approved_by is not null and revoked_at is null`)).toBe(1);
    expect(await count(sql`select count(*) as n from risk_notices where active`)).toBe(1);
  }, 60_000);

  it("lets every role sign in with the demo password", async () => {
    for (const email of ["admin@example.hu", "szabo.daniel@example.hu", "kovacs.eszter@example.hu", "nagy.reka@example.hu"]) {
      const r = await authenticate(conn.db, email, "demo-jelszo-123");
      expect(r.ok, email).toBe(true);
    }
  }, 30_000);
});
