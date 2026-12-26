/*
 * Operations check, read-only (H10, 2026-12-26):
 *   npm run ops:check     the environment's settings (names only, never values), the database's reachability and
 *                         which migrations are applied or still pending. Changes nothing; exit code 1 on any "hiba".
 * It reads DATABASE_URL and the rest from the environment (and from .env.local, if present).
 */
import { connect } from "../src/server/db/connect";
import { checkEnv, deploymentOf } from "../src/server/ops/env-check";
import { lastAppliedMigration, MIGRATION_TAGS } from "../src/server/ops/health";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* no .env.local – fine */
}

async function main() {
  if (process.argv[2] !== "check") {
    console.error("Használat: npm run ops:check");
    process.exit(2);
  }
  let failed = false;
  console.log(`Környezet: ${deploymentOf(process.env)}`);
  const issues = checkEnv(process.env);
  if (issues.length === 0) console.log("Beállítások: rendben.");
  for (const i of issues) {
    console.log(`  ${i.level === "hiba" ? "HIBA" : "figyelmeztetés"} – ${i.name}: ${i.message}`);
    if (i.level === "hiba") failed = true;
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("Adatbázis: nincs beállítva.");
    process.exit(failed ? 1 : 0);
  }
  const conn = connect(url);
  try {
    const applied = await lastAppliedMigration(conn.db);
    const pending = MIGRATION_TAGS.filter((m) => applied === null || m.when > applied);
    console.log("Adatbázis: elérhető.");
    if (pending.length === 0) console.log(`Migrációk: naprakész (${MIGRATION_TAGS.length} db).`);
    else {
      failed = true;
      console.log(`Migrációk: ${pending.length} alkalmazandó – npm run db:migrate (előtte mentés!):`);
      for (const m of pending) console.log(`  ${m.tag}`);
    }
  } catch (e) {
    failed = true;
    // The driver's message may name the host or the user; print only its kind.
    console.log(`Adatbázis: nem érhető el (${e instanceof Error ? e.name : "hiba"}).`);
  } finally {
    await conn.close();
  }
  process.exit(failed ? 1 : 0);
}

main();
