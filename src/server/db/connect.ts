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
  const pool = new Pool({ connectionString: url, max: 5 });
  return { db: drizzlePg(pool, { schema }), kind: "postgres", close: () => pool.end() };
}

/** Applies every migration in ./drizzle that has not run yet. */
export async function migrate(conn: Connection, migrationsFolder = MIGRATIONS_FOLDER): Promise<void> {
  if (conn.kind === "pglite") await migratePglite(conn.db as PgliteDatabase<Schema>, { migrationsFolder });
  else await migratePg(conn.db as NodePgDatabase<Schema>, { migrationsFolder });
}
