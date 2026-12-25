import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { connect, migrate } from "../connect";
import { asSystem } from "../context";
import { seedReference } from "../seed";
import { seedPreviewDemo } from "../demo";

/*
 * The demo data is seeded relative to the day of the build. Seeded on a Friday, Saturday or Sunday, two of Eszter's
 * orders covered the same days and meals (found 2026-12-25 through a weekend-only test failure): data the database
 * refuses for real orders. Every day of the week is seeded here, each on its own database, and a day well after the sample diet's fixed dates.
 */
const WEEK = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-02-15"];

describe("Preview demo data on every day of the week", () => {
  it.each(WEEK)("seeded on %s: at most one live line per guest, day and meal", async (day) => {
    const conn = connect("pglite:memory");
    try {
      await migrate(conn);
      await seedReference(conn.db);
      expect(await seedPreviewDemo(conn.db, "demo-jelszo-123", day)).toEqual({ created: true });
      const rows = (
        await asSystem(conn.db, (tx) =>
          tx.execute(sql`select o.customer_id, oi.date::text as date, oi.slot::text as slot, count(*)::int as n
            from order_items oi join orders o on o.id = oi.order_id
            where oi.status <> 'lemondva' and o.status <> 'lemondva'
            group by 1, 2, 3 having count(*) > 1`),
        )
      ).rows;
      expect(rows).toEqual([]);
      const orders = (await asSystem(conn.db, (tx) => tx.execute(sql`select count(*)::int as n from orders`))).rows[0] as { n: number };
      expect(orders.n).toBe(4);
      // Every guest with an order has an approved diet in force on the seed day and on every ordered day.
      const uncovered = (
        await asSystem(conn.db, (tx) =>
          tx.execute(sql`select o.number, oi.date::text as date from order_items oi join orders o on o.id = oi.order_id
            where o.diet_id is not null and not exists (select 1 from diets d where d.id = o.diet_id and d.status = 'jovahagyva'
              and oi.date between d.valid_from and d.valid_to)`),
        )
      ).rows;
      expect(uncovered).toEqual([]);
      const inForce = (
        await asSystem(conn.db, (tx) =>
          tx.execute(sql`select count(distinct customer_id)::int as n from diets where status = 'jovahagyva' and ${day}::date between valid_from and valid_to`),
        )
      ).rows[0] as { n: number };
      expect(inForce.n).toBe(2);
    } finally {
      await conn.close();
    }
  }, 120_000);
});
