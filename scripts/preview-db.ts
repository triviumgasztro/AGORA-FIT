/*
 * Vercel Preview only: prepares the SEPARATE Preview database before `next build` – the schema, and
 * once the demo data (src/server/db/demo.ts). It runs only when all of these hold:
 *   VERCEL_ENV=preview          set by Vercel on Preview deployments (never on Production)
 *   AGORA_DEMO_SEED=1           set by hand on the Preview environment only
 *   DATABASE_URL                the Preview database, required: the app reads it (DATABASE_URL_UNPOOLED,
 *                               if the Neon integration sets it, is used for the migration)
 *   DEMO_PASSWORD               the password of every demo account, at least 10 characters
 * Anywhere else – local builds, Production – it does nothing. A database that already holds other
 * accounts is never touched: the build stops instead.
 */
import { Client } from "pg";
import { connect, migrate } from "../src/server/db/connect";
import { DEMO_ADMIN_EMAIL, seedPreviewDemo } from "../src/server/db/demo";
import { MIN_PASSWORD_LENGTH } from "../src/lib/auth-rules";
import { todayIso } from "../src/lib/ordering/calendar";

const LOCK = 727_001; // advisory lock: two Preview builds at once must not set up the database together

async function main() {
  const env = process.env;
  if (env.VERCEL_ENV !== "preview" || env.AGORA_DEMO_SEED !== "1") {
    console.log("[preview-db] Kihagyva: csak Vercel Preview-ban, AGORA_DEMO_SEED=1 mellett fut.");
    return;
  }
  // The app reads only DATABASE_URL: without it the deployment would run in preview mode, where the
  // login form opens the sample customer for any e-mail and password. Stop the build instead.
  const isPostgres = (u?: string) => Boolean(u && /^postgres(ql)?:\/\//.test(u));
  if (!isPostgres(env.DATABASE_URL)) {
    throw new Error(
      "AGORA_DEMO_SEED=1, de a Preview környezetben nincs PostgreSQL DATABASE_URL – az alkalmazás Előnézet módban futna, valódi belépés nélkül.",
    );
  }
  // Schema changes and the lock need a direct (not pooled) connection when there is one.
  const url = [env.DATABASE_URL_UNPOOLED, env.POSTGRES_URL_NON_POOLING].find(isPostgres) ?? env.DATABASE_URL!;
  const password = env.DEMO_PASSWORD ?? "";
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`A DEMO_PASSWORD legalább ${MIN_PASSWORD_LENGTH} karakter legyen.`);

  const lock = new Client({ connectionString: url });
  await lock.connect();
  try {
    await lock.query("select pg_advisory_lock($1)", [LOCK]);
    // Only an empty database or this demo database: never one that holds other people's accounts.
    const { rows } = await lock.query("select to_regclass('public.users') is not null as has_users");
    if (rows[0].has_users) {
      const r = await lock.query("select count(*)::int as total, count(*) filter (where email = $1)::int as demo from users", [DEMO_ADMIN_EMAIL]);
      if (r.rows[0].total > 0 && r.rows[0].demo === 0) {
        throw new Error("Ez az adatbázis már más fiókokat tartalmaz, nem a demó-adatbázis. A beállítás leállt, semmi nem változott.");
      }
    }
    const conn = connect(url);
    try {
      await migrate(conn);
      console.log("[preview-db] A séma naprakész.");
      const result = await seedPreviewDemo(conn.db, password, todayIso(new Date()));
      console.log(result.created ? "[preview-db] Demóadatok betöltve." : "[preview-db] A demóadatok már megvannak.");
    } finally {
      await conn.close();
    }
    // What the Preview database holds now, readable in the build log.
    const s = (
      await lock.query(`select
        (select count(*) from users where role = 'admin')::int as admin,
        (select count(*) from users where role = 'edzo')::int as edzo,
        (select count(*) from users where role = 'ugyfel')::int as vendeg,
        (select count(*) from ingredients)::int as alapanyag,
        (select count(*) from recipes)::int as recept,
        (select count(*) from recipes where status = 'jovahagyva')::int as jovahagyott,
        (select count(*) from diets)::int as etrend,
        (select count(*) from orders)::int as rendeles`)
    ).rows[0];
    console.log(
      `[preview-db] Tartalom: ${s.admin} admin, ${s.edzo} edző, ${s.vendeg} vendég, ${s.alapanyag} alapanyag, ` +
        `${s.recept} recept (${s.jovahagyott} jóváhagyott), ${s.etrend} étrend, ${s.rendeles} rendelés.`,
    );
  } finally {
    await lock.query("select pg_advisory_unlock($1)", [LOCK]).catch(() => {});
    await lock.end();
  }
}

main().catch((e: unknown) => {
  console.error("[preview-db] Hiba:", e instanceof Error ? e.message : e);
  process.exit(1);
});
