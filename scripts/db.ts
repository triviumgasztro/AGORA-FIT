/*
 * Database commands (they read DATABASE_URL, also from .env.local):
 *   npm run db:migrate                  create / update the tables
 *   npm run db:seed                     reference data: ingredients, first pricing version, discounts
 *   npm run db:seed -- --demo           + demo trainer and customer (development only)
 *   npm run db:create-admin -- <e-mail> <Vezetéknév> <Keresztnév>
 *                                       first admin; the password is read from ADMIN_PASSWORD or asked for
 */
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { connect, migrate } from "../src/server/db/connect";
import { seedDemo, seedReference } from "../src/server/db/seed";
import { createAdmin } from "../src/server/db/admin";

// Local settings, if any (variables already set in the environment win).
try {
  process.loadEnvFile(".env.local");
} catch {
  /* no .env.local – fine */
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("Nincs DATABASE_URL beállítva (pl. .env.local: DATABASE_URL=pglite:./.data/dev).");
    process.exit(1);
  }
  const conn = connect(url);
  try {
    switch (command) {
      case "migrate":
        await migrate(conn);
        console.log("A séma naprakész.");
        break;
      case "seed": {
        await seedReference(conn.db);
        console.log("Alapadatok betöltve (alapanyagok, árazás, kedvezmények).");
        if (args.includes("--demo")) {
          if (conn.kind === "postgres" && !args.includes("--force")) {
            throw new Error("Demófiókot csak helyi (pglite) adatbázisba töltök. Éles adatbázishoz: --force.");
          }
          const password = process.env.DEMO_PASSWORD || randomBytes(9).toString("base64url");
          const result = await seedDemo(conn.db, password);
          if (result.created) {
            console.log(`Demófiókok: ${result.customerEmail} (ügyfél), ${result.trainerEmail} (edző)`);
            if (!process.env.DEMO_PASSWORD) console.log(`Jelszó mindkettőhöz: ${password}`);
          } else console.log("A demófiókok már léteznek.");
        }
        break;
      }
      case "create-admin": {
        const [email, lastName, firstName] = args;
        if (!email || !lastName || !firstName) throw new Error("Használat: db:create-admin -- <e-mail> <Vezetéknév> <Keresztnév>");
        let password = process.env.ADMIN_PASSWORD ?? "";
        if (!password && !process.stdin.isTTY) throw new Error("Add meg a jelszót az ADMIN_PASSWORD változóban.");
        if (!password) {
          const rl = createInterface({ input: process.stdin, output: process.stdout });
          password = await rl.question("Jelszó (legalább 10 karakter): ");
          rl.close();
        }
        const admin = await createAdmin(conn.db, { email, lastName, firstName, password });
        console.log(`Admin létrehozva: ${admin.email}`);
        break;
      }
      default:
        throw new Error(`Ismeretlen parancs: ${command ?? "(nincs)"}. Lehetséges: migrate, seed, create-admin.`);
    }
  } finally {
    await conn.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
