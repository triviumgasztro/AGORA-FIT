import "server-only";
import { connect, type Connection, type Database } from "./connect";

/**
 * The app's database, or null in preview mode (no DATABASE_URL): then the
 * screens keep showing the sample data and nothing is stored.
 */
const globalForDb = globalThis as unknown as { agoraDb?: Connection };

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

export function getDb(): Database | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  // One pool per server process (also across hot reloads in development).
  globalForDb.agoraDb ??= connect(url);
  return globalForDb.agoraDb.db;
}
