import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Database, Schema } from "./connect";

/**
 * Who a database operation runs for. Every operation runs in a transaction that
 * switches to a narrow database role and sets the context the row-level
 * security policies read (drizzle/0001_jogosultsagok.sql):
 *   ugyfel / edzo  → role agora_app: only their own, or their assigned customers' rows
 *   admin / system → role agora_staff: everything ("system" = login, registration, scripts)
 *   konyha         → role agora_kitchen: no table at all, only the kitchen's read functions (drizzle/0007)
 */
export type DbContext =
  | { role: "system" }
  | { role: "admin"; userId: number }
  | { role: "ugyfel"; userId: number; customerId: number }
  | { role: "edzo"; userId: number; trainerId: number }
  | { role: "konyha"; userId: number };

export type Tx = Parameters<Parameters<NodePgDatabase<Schema>["transaction"]>[0]>[0];

export async function withContext<T>(db: Database, ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const staff = ctx.role === "admin" || ctx.role === "system";
  const userId = "userId" in ctx ? String(ctx.userId) : "";
  const customerId = ctx.role === "ugyfel" ? String(ctx.customerId) : "";
  const trainerId = ctx.role === "edzo" ? String(ctx.trainerId) : "";
  return (db as NodePgDatabase<Schema>).transaction(async (tx) => {
    await tx.execute(sql`select
      set_config('app.role', ${ctx.role}, true),
      set_config('app.user_id', ${userId}, true),
      set_config('app.customer_id', ${customerId}, true),
      set_config('app.trainer_id', ${trainerId}, true)`);
    // Fixed identifiers, never user input.
    await tx.execute(sql.raw(staff ? "set local role agora_staff" : ctx.role === "konyha" ? "set local role agora_kitchen" : "set local role agora_app"));
    return fn(tx);
  });
}

export const asSystem = <T>(db: Database, fn: (tx: Tx) => Promise<T>) => withContext(db, { role: "system" }, fn);
