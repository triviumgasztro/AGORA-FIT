import { vi } from "vitest";
import { sql } from "drizzle-orm";
import type { Connection } from "@/server/db/connect";

/*
 * Date-dependence check (2026-12-25): TEST_TODAY=YYYY-MM-DD runs a test file as on that day – the JavaScript clock
 * (Date only, timers stay real) and the database's app_today() together. Without the variable nothing changes.
 * Import this module before anything that reads the date at load time.
 */
export const forcedToday = process.env.TEST_TODAY;
if (forcedToday) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(forcedToday)) throw new Error("TEST_TODAY: YYYY-MM-DD");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${forcedToday}T10:00:00+01:00`));
}

/** After the migrations: the database's "today" follows TEST_TODAY too (test databases only). */
export async function pinDatabaseToday(conn: Connection) {
  if (!forcedToday) return;
  await conn.db.execute(sql.raw(`create or replace function app_today() returns date language sql stable as $$ select '${forcedToday}'::date $$`));
}
