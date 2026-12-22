import { sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import type { AuthUser } from "@/server/auth/core";
import { adminRead, adminWrite, fail, ok, type Result } from "./admin-common";

/*
 * Retention (0022): where the decided period of each log is recorded, and what such a decision would affect.
 * Nothing is deleted: removing old rows needs a legal decision and a separately approved, tested job.
 */

export const RETENTION_KINDS = ["audit_log", "order_status_history", "notifications", "sessions", "password_resets", "ai_generations"] as const;
export type RetentionKind = (typeof RETENTION_KINDS)[number];

export const RETENTION_LABEL: Record<RetentionKind, string> = {
  audit_log: "Műveleti napló",
  order_status_history: "Rendelések állapottörténete",
  notifications: "Értesítések",
  sessions: "Bejelentkezések (munkamenetek)",
  password_resets: "Jelszó-visszaállítási kérések",
  ai_generations: "MI-étrendgenerálások",
};

export interface RetentionRow {
  kind: RetentionKind;
  months: number | null;
  note: string;
  decidedBy: string | null;
  decidedAt: string | null;
  total: number;
  /** Rows older than the decided period; null = no decision. */
  older: number | null;
  oldest: string | null;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v === null || v === undefined ? null : String(v));

export function getRetention(db: Database, user: AuthUser): Promise<RetentionRow[]> {
  return adminRead(db, user, async (tx) => {
    const rows = (
      await tx.execute(sql`select r.kind, r.months, p.note, u.last_name || ' ' || u.first_name as "decidedBy", p.decided_at as "decidedAt",
          r.total, r.older, r.oldest
        from app_retention_report() r join retention_policies p on p.kind = r.kind left join users u on u.id = p.decided_by`)
    ).rows as Record<string, unknown>[];
    const byKind = new Map(rows.map((r) => [r.kind as RetentionKind, r]));
    return RETENTION_KINDS.filter((k) => byKind.has(k)).map((k) => {
      const r = byKind.get(k)!;
      return {
        kind: k,
        months: r.months === null ? null : Number(r.months),
        note: String(r.note ?? ""),
        decidedBy: (r.decidedBy as string | null) ?? null,
        decidedAt: iso(r.decidedAt),
        total: Number(r.total),
        older: r.older === null ? null : Number(r.older),
        oldest: iso(r.oldest),
      };
    });
  });
}

/** Records the decided period (months, or null = undecided) with its basis; logged. Deletes nothing. */
export function setRetention(db: Database, user: AuthUser, kind: string, months: number | null, note: string): Promise<Result<undefined>> {
  if (!(RETENTION_KINDS as readonly string[]).includes(kind)) return Promise.resolve(fail("Ismeretlen adatkör."));
  if (months !== null && (!Number.isSafeInteger(months) || months < 1 || months > 240))
    return Promise.resolve(fail("A megőrzési idő 1 és 240 hónap között lehet."));
  if (!note.trim()) return Promise.resolve(fail("Add meg a döntés alapját (pl. adatkezelési tájékoztató, jogi vélemény)."));
  return adminWrite(db, user, async (tx) => {
    await tx.execute(sql`select app_retention_set(${kind}, ${months}, ${note.trim().slice(0, 450)})`);
    return ok(undefined);
  });
}
