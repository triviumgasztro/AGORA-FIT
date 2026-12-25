import { sql } from "drizzle-orm";
import { NodePgSession, NodePgTransaction, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { DatabaseError, Pool, type PoolClient } from "pg";
import type { Database, Schema } from "./connect";

/**
 * Who a database operation runs for. Every operation runs in a transaction that
 * switches to a narrow database role and sets the context the row-level
 * security policies read (drizzle/0001_jogosultsagok.sql):
 *   ugyfel         → role agora_app: only their own rows
 *   edzo           → role agora_trainer (0024): only the assigned customers' rows, and without the payment state,
 *                    the delivery addresses and the guest's own questionnaire tables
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

const DB_ROLE = { system: "agora_staff", admin: "agora_staff", ugyfel: "agora_app", edzo: "agora_trainer", konyha: "agora_kitchen" } as const;

/** The context as SQL literals: the role comes from the fixed list above, the ids must be whole numbers. */
function contextSettings(ctx: DbContext) {
  const id = (v: number | undefined) => {
    if (v === undefined) return "";
    if (!Number.isSafeInteger(v) || v <= 0) throw new Error("Érvénytelen azonosító az adatbázis-kontextusban.");
    return String(v);
  };
  return {
    role: ctx.role,
    userId: id("userId" in ctx ? ctx.userId : undefined),
    customerId: id(ctx.role === "ugyfel" ? ctx.customerId : undefined),
    trainerId: id(ctx.role === "edzo" ? ctx.trainerId : undefined),
    dbRole: DB_ROLE[ctx.role],
  };
}

/**
 * The opening of every transaction – begin, the security context, the narrow role – as one statement batch:
 * one database round trip instead of three. Everything in it is a fixed identifier or a checked number.
 */
export function transactionPrologue(ctx: DbContext): string {
  const s = contextSettings(ctx);
  if (!(s.role in DB_ROLE)) throw new Error("Ismeretlen adatbázis-szerepkör.");
  return [
    "begin",
    `select set_config('app.role', '${s.role}', true), set_config('app.user_id', '${s.userId}', true), ` +
      `set_config('app.customer_id', '${s.customerId}', true), set_config('app.trainer_id', '${s.trainerId}', true)`,
    `set local role ${s.dbRole}`,
  ].join("; ");
}

type SessionInternals = { client: Pool | PoolClient; dialect: never; schema: never; options: never };
// As drizzle itself tells them apart: a pool hands out connections, a single client is used as it is.
const isPool = (c: Pool | PoolClient): c is Pool => c instanceof Pool || Object.getPrototypeOf(c).constructor.name.includes("Pool");

export async function withContext<T>(db: Database, ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const session0: unknown = (db as unknown as { session: unknown }).session;
  if (!(session0 instanceof NodePgSession)) return withContextPortable(db, ctx, fn);
  const base = session0 as unknown as SessionInternals;

  // PostgreSQL over the network: open the transaction in one round trip (see transactionPrologue).
  const prologue = transactionPrologue(ctx);
  const pooled = isPool(base.client);
  const client = pooled ? await openTransaction(base.client as Pool, prologue) : (base.client as PoolClient);
  if (!pooled) await client.query(prologue);
  let broken: Error | undefined;
  try {
    const session = new NodePgSession(client, base.dialect, base.schema, base.options);
    const tx = new NodePgTransaction(base.dialect, session, base.schema) as unknown as Tx;
    try {
      const result = await fn(tx);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback").catch((e: Error) => (broken = e));
      throw error;
    }
  } finally {
    // A connection whose rollback failed is not trusted again: the pool drops it.
    if (pooled) client.release(broken);
  }
}

/**
 * A pooled connection with the transaction opened. A kept connection may have been closed by the server in the
 * meantime (idle timeout, the database suspended): then the very first statement fails before anything ran,
 * so it is safe to drop that connection and open the transaction once more on a new one.
 */
async function openTransaction(pool: Pool, prologue: string): Promise<PoolClient> {
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query(prologue);
      return client;
    } catch (error) {
      const lostConnection = !(error instanceof DatabaseError);
      client.release(lostConnection ? (error as Error) : undefined);
      if (!lostConnection || attempt >= 2) throw error;
    }
  }
}

/** The same with drizzle's own transaction (the embedded PGlite of tests and local development). */
function withContextPortable<T>(db: Database, ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const s = contextSettings(ctx);
  return (db as NodePgDatabase<Schema>).transaction(async (tx) => {
    await tx.execute(sql`select
      set_config('app.role', ${s.role}, true),
      set_config('app.user_id', ${s.userId}, true),
      set_config('app.customer_id', ${s.customerId}, true),
      set_config('app.trainer_id', ${s.trainerId}, true)`);
    // Fixed identifiers, never user input.
    await tx.execute(sql.raw(`set local role ${s.dbRole}`));
    return fn(tx);
  });
}

export const asSystem = <T>(db: Database, fn: (tx: Tx) => Promise<T>) => withContext(db, { role: "system" }, fn);
