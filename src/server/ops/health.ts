import { sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import journal from "../../../drizzle/meta/_journal.json";
import { checkEnv } from "@/server/ops/env-check";

/*
 * Health check for an uptime monitor (H10, 2026-12-26): is the database reachable, is every migration of this build
 * applied, are the settings sound. Answers in status words only – no version, count, host, error text or variable
 * name – because the endpoint is public. The details are in `npm run ops:check`, run by the operator.
 */

type Env = Record<string, string | undefined>;
export type Health = {
  allapot: "ok" | "hiba";
  adatbazis: "ok" | "nem_elerheto" | "nincs_beallitva";
  migraciok: "naprakesz" | "elmaradt" | "ismeretlen";
  beallitasok: "ok" | "hiba";
};

/** The newest migration this build carries (drizzle's own bookkeeping: each applied migration's `when`). */
export const LATEST_MIGRATION_AT = Math.max(...journal.entries.map((e) => e.when));
export const MIGRATION_TAGS = journal.entries.map((e) => ({ tag: e.tag, when: e.when }));

const withTimeout = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("időtúllépés")), ms))]);

/** The newest applied migration's time, or null when drizzle's bookkeeping table is not there. */
export async function lastAppliedMigration(db: Database): Promise<number | null> {
  const exists = await db.execute(sql`select to_regclass('drizzle.__drizzle_migrations') is not null as ok`);
  if (!exists.rows[0]?.ok) return null;
  const r = await db.execute(sql`select max(created_at) as at from drizzle.__drizzle_migrations`);
  const at = r.rows[0]?.at;
  return at == null ? null : Number(at);
}

export async function healthCheck(db: Database | null, env: Env = process.env, timeoutMs = 3000): Promise<{ status: number; body: Health }> {
  const beallitasok = checkEnv(env).some((i) => i.level === "hiba") ? "hiba" : "ok";
  if (!db) return { status: 503, body: { allapot: "hiba", adatbazis: "nincs_beallitva", migraciok: "ismeretlen", beallitasok } };
  let applied: number | null;
  try {
    applied = await withTimeout(lastAppliedMigration(db), timeoutMs);
  } catch {
    return { status: 503, body: { allapot: "hiba", adatbazis: "nem_elerheto", migraciok: "ismeretlen", beallitasok } };
  }
  const migraciok = applied !== null && applied >= LATEST_MIGRATION_AT ? "naprakesz" : "elmaradt";
  const ok = migraciok === "naprakesz" && beallitasok === "ok";
  return { status: ok ? 200 : 503, body: { allapot: ok ? "ok" : "hiba", adatbazis: "ok", migraciok, beallitasok } };
}
