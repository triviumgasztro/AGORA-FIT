import { sql } from "drizzle-orm";
import type { Connection } from "@/server/db/connect";

/*
 * Date-dependence check (2026-12-25): TEST_TODAY=YYYY-MM-DD runs a test file as on that day – the JavaScript clock
 * (Date only, shifted but running; timers stay real) and the database's app_today() together. Without the variable nothing changes.
 * Import this module before anything that reads the date at load time.
 */
export const forcedToday = process.env.TEST_TODAY;
if (forcedToday) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(forcedToday)) throw new Error("TEST_TODAY: YYYY-MM-DD");
  /*
   * The clock starts at 10:00 on that day and moves on in real time (2026-12-26). It used to be frozen
   * (vi.useFakeTimers): PGlite reads the JavaScript clock, so every now() in the database was the same instant and
   * "the recipe changed after the order" could never be true under TEST_TODAY. Only Date is shifted; timers stay real.
   */
  const Real = Date;
  const offset = new Real(`${forcedToday}T10:00:00+01:00`).getTime() - Real.now();
  class Shifted extends Real {
    constructor(...args: [] | [string | number | Date] | [number, number, number?, number?, number?, number?, number?]) {
      if (args.length === 0) super(Real.now() + offset);
      else if (args.length === 1) super(args[0]);
      else super(...args);
    }
    static now() {
      return Real.now() + offset;
    }
  }
  globalThis.Date = Shifted as DateConstructor;
}

/** After the migrations: the database's "today" follows TEST_TODAY too (test databases only). */
export async function pinDatabaseToday(conn: Connection) {
  if (!forcedToday) return;
  await conn.db.execute(sql.raw(`create or replace function app_today() returns date language sql stable as $$ select '${forcedToday}'::date $$`));
}
