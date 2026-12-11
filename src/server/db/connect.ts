import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import path from "node:path";
import * as schema from "./schema";

/*
 * One environment variable chooses the database (docs/adatbazis-admin-terv.md):
 *   DATABASE_URL=postgres://…        a hosted PostgreSQL (e.g. Neon, EU region)
 *   DATABASE_URL=pglite:./.data/dev  an embedded Postgres in a local folder (development)
 *   DATABASE_URL=pglite:memory       an in-memory Postgres (tests)
 *   (unset)                          preview mode: the sample data, nothing is stored
 */

export type Schema = typeof schema;
export type Database = NodePgDatabase<Schema> | PgliteDatabase<Schema>;

export interface Connection {
  db: Database;
  kind: "postgres" | "pglite";
  close: () => Promise<void>;
}

export const MIGRATIONS_FOLDER = path.join(process.cwd(), "drizzle");

export function connect(url: string): Connection {
  if (url.startsWith("pglite:")) {
    const target = url.slice("pglite:".length);
    const client = target === "memory" || target === "" ? new PGlite() : new PGlite(target);
    return { db: drizzlePglite(client, { schema }), kind: "pglite", close: () => client.close() };
  }
  const pool = new Pool({
    connectionString: url,
    max: 5,
    // Keep a warm connection between a user's clicks: opening one costs several network round trips
    // (TCP, TLS, authentication). The database (or Neon's pooler) may still close it: see the handler below.
    idleTimeoutMillis: 30_000,
    keepAlive: true,
    // Do not let a request hang if the database cannot be reached; it fails with a message instead.
    connectionTimeoutMillis: 10_000,
  });
  // An idle connection closed by the server (e.g. Neon suspending the database after inactivity) is reported
  // here. Without a listener the process would crash; the pool simply drops the connection and opens a new one.
  pool.on("error", (err) => console.warn(`[db] Tétlen kapcsolat megszakadt, a készlet újat nyit: ${err.message}`));
  return { db: drizzlePg(pool, { schema }), kind: "postgres", close: () => pool.end() };
}

/** Applies every migration in ./drizzle that has not run yet. */
export async function migrate(conn: Connection, migrationsFolder = MIGRATIONS_FOLDER): Promise<void> {
  if (conn.kind === "pglite") await migratePglite(conn.db as PgliteDatabase<Schema>, { migrationsFolder });
  else await migratePg(conn.db as NodePgDatabase<Schema>, { migrationsFolder });
}
