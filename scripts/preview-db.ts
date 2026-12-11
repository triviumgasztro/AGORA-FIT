/*
 * Vercel Preview only: prepares the SEPARATE Preview database before `next build`.
 *
 *   VERCEL_ENV=preview      set by Vercel on Preview deployments (never on Production). Anywhere
 *                           else – Production, local builds – this script does nothing.
 *   DATABASE_URL            the Preview database; the app reads it. When it is set, the tables and
 *                           migrations and the reference data (ingredients, first pricing version,
 *                           discounts) are created or brought up to date – real registration and
 *                           login then work without any demo data. Without it the app runs in
 *                           preview mode (no real accounts). DATABASE_URL_UNPOOLED, if the Neon
 *                           integration sets it, is used for the migration.
 *   AGORA_DEMO_SEED=1       set by hand on the Preview environment only: also load the demo data
 *                           (src/server/db/demo.ts) once, next to any real test accounts, which it
 *                           never changes. Needs DEMO_PASSWORD (at least 10 characters), the
 *                           password of every demo account. The two demo trainers are checked on
 *                           every such build and their password set to DEMO_PASSWORD when it no
 *                           longer matches (src/server/db/demo-trainers.ts); a missing one is
 *                           only reported.
 */
import { Client } from "pg";
import { connect, migrate } from "../src/server/db/connect";
import { seedReference } from "../src/server/db/seed";
import { ensureDemoKitchen, ensureDemoMiCatalog, seedPreviewDemo } from "../src/server/db/demo";
import { describeDemoTrainer, repairDemoTrainers } from "../src/server/db/demo-trainers";
import { MIN_PASSWORD_LENGTH } from "../src/lib/auth-rules";
import { todayIso } from "../src/lib/ordering/calendar";

const LOCK = 727_001; // advisory lock: two Preview builds at once must not set up the database together
const log = (msg: string) => console.log(`[preview-db] ${msg}`);
const isPostgres = (u?: string) => Boolean(u && /^postgres(ql)?:\/\//.test(u));

async function main() {
  const env = process.env;
  if (env.VERCEL_ENV !== "preview") {
    log("Kihagyva: csak Vercel Preview-ban fut.");
    return;
  }
  const demo = env.AGORA_DEMO_SEED === "1";

  if (!env.DATABASE_URL) {
    // Without it the app runs in preview mode, where the login form opens the sample customer for any
    // e-mail and password: a demo Preview must not go live like that.
    if (demo) throw new Error("AGORA_DEMO_SEED=1, de a Preview környezetben nincs DATABASE_URL – az alkalmazás Előnézet módban futna, valódi belépés nélkül.");
    log("Nincs Preview-adatbázis (DATABASE_URL): az alkalmazás Előnézet módban fut, valódi regisztráció és belépés nélkül.");
    return;
  }
  if (!isPostgres(env.DATABASE_URL)) throw new Error("A Preview DATABASE_URL nem PostgreSQL-cím (postgres:// vagy postgresql://).");
  const password = env.DEMO_PASSWORD ?? "";
  if (demo && password.length < MIN_PASSWORD_LENGTH) throw new Error(`AGORA_DEMO_SEED=1 mellett a DEMO_PASSWORD legalább ${MIN_PASSWORD_LENGTH} karakter legyen.`);

  // Schema changes and the lock need a direct (not pooled) connection when there is one.
  const url = [env.DATABASE_URL_UNPOOLED, env.POSTGRES_URL_NON_POOLING].find(isPostgres) ?? env.DATABASE_URL;
  const lock = new Client({ connectionString: url });
  await lock.connect();
  try {
    await lock.query("select pg_advisory_lock($1)", [LOCK]);
    const conn = connect(url);
    try {
      await migrate(conn);
      log("A táblák és a migrációk naprakészek.");
      await seedReference(conn.db); // only adds what is missing
      log("Alapadatok rendben (alapanyagok, árazás, kedvezmények).");
      if (demo) {
        const result = await seedPreviewDemo(conn.db, password, todayIso(new Date()));
        log(result.created ? "Demóadatok betöltve." : "A demóadatok már megvannak.");
        if (await ensureDemoKitchen(conn.db, password)) log("Demó konyhai fiók hozzáadva.");
        const added = await ensureDemoMiCatalog(conn.db);
        if (added) log(`MI-kínálat: ${added} jóváhagyott demóétel hozzáadva (egyszeri bővítés).`);
        // The demo trainers must sign in with the current DEMO_PASSWORD (never printed).
        for (const r of await repairDemoTrainers(conn.db, password)) log(`Demó edző – ${describeDemoTrainer(r)}`);
      } else {
        log("Demóadatok nélkül: az AGORA_DEMO_SEED nincs 1-re állítva.");
      }
    } finally {
      await conn.close();
    }
    // What the Preview database holds now, readable in the build log.
    const s = (
      await lock.query(`select
        (select count(*) from users where role = 'admin')::int as admin,
        (select count(*) from users where role = 'edzo')::int as edzo,
        (select count(*) from users where role = 'ugyfel')::int as vendeg,
        (select count(*) from users where role = 'konyha')::int as konyha,
        (select count(*) from ingredients)::int as alapanyag,
        (select count(*) from recipes)::int as recept,
        (select count(*) from recipes where status = 'jovahagyva')::int as jovahagyott,
        (select count(*) from diets)::int as etrend,
        (select count(*) from orders)::int as rendeles`)
    ).rows[0];
    log(
      `Tartalom: ${s.admin} admin, ${s.edzo} edző, ${s.vendeg} vendég, ${s.konyha} konyhai fiók, ${s.alapanyag} alapanyag, ` +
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
