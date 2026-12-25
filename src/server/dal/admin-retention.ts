import { sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import type { AuthUser } from "@/server/auth/core";
import { adminRead, adminWrite, fail, ok, type Result } from "./admin-common";

/*
 * Retention (0022, 0029): the configurable rule of each data category – period, what would happen to older rows
 * (deletion or anonymisation), the basis of the decision – recorded as a draft and approved separately, plus a logged
 * dry run of what a rule would affect. Nothing is deleted: there is no deleting job at all. One may only be built
 * after the legal periods are decided, as a separate, approved and tested change (docs/adatmegorzes.md).
 */

export const RETENTION_KINDS = [
  "audit_log",
  "order_status_history",
  "notifications",
  "sessions",
  "password_resets",
  "ai_generations",
  "diet_uploads",
  "orders",
  "ai_profiles",
  "inactive_accounts",
] as const;
export type RetentionKind = (typeof RETENTION_KINDS)[number];

export const RETENTION_LABEL: Record<RetentionKind, string> = {
  audit_log: "Műveleti napló",
  order_status_history: "Rendelések állapottörténete",
  notifications: "Értesítések",
  sessions: "Bejelentkezések (munkamenetek)",
  password_resets: "Jelszó-visszaállítási kérések",
  ai_generations: "MI-étrendgenerálások",
  diet_uploads: "Feltöltött étrendfájlok",
  orders: "Rendelések (számviteli adatok)",
  ai_profiles: "MI-profilok (testméretek, célok)",
  inactive_accounts: "Inaktív vendégfiókok",
};

/** What the period is counted from (what the dry run uses). */
export const RETENTION_BASIS: Record<RetentionKind, string> = {
  audit_log: "a bejegyzés ideje",
  order_status_history: "az állapotváltás ideje",
  notifications: "az értesítés ideje",
  sessions: "a bejelentkezés ideje",
  password_resets: "a kérés ideje",
  ai_generations: "a generálás ideje",
  diet_uploads: "a beküldés ideje",
  orders: "a rendelés leadása (a számviteli kezdőnapot a döntésnél pontosítani kell)",
  ai_profiles: "a profil utolsó módosítása",
  inactive_accounts: "az utolsó belépés (ennek hiányában a regisztráció)",
};

export const RETENTION_ACTIONS = ["torles", "anonimizalas"] as const;
export type RetentionAction = (typeof RETENTION_ACTIONS)[number];
export const RETENTION_ACTION_LABEL: Record<RetentionAction, string> = { torles: "törlés", anonimizalas: "anonimizálás" };

export type RetentionStatus = "nincs_dontes" | "tervezet" | "jovahagyva";
export const RETENTION_STATUS_LABEL: Record<RetentionStatus, string> = {
  nincs_dontes: "nincs döntés – minden megmarad",
  tervezet: "tervezet",
  jovahagyva: "jóváhagyva",
};

export interface RetentionRow {
  kind: RetentionKind;
  months: number | null;
  action: RetentionAction | null;
  status: RetentionStatus;
  note: string;
  decidedBy: string | null;
  decidedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  total: number;
  /** Rows older than the recorded period; null = no period. */
  older: number | null;
  oldest: string | null;
}

export interface DryRunInfo {
  at: string;
  by: string | null;
  rows: { kind: string; months: number | null; older: number | null; status: string }[];
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v === null || v === undefined ? null : String(v));

export function getRetention(db: Database, user: AuthUser): Promise<RetentionRow[]> {
  return adminRead(db, user, async (tx) => {
    const rows = (
      await tx.execute(sql`select r.kind, r.months, p.action, p.status, p.note,
          u.last_name || ' ' || u.first_name as "decidedBy", p.decided_at as "decidedAt",
          a.last_name || ' ' || a.first_name as "approvedBy", p.approved_at as "approvedAt",
          r.total, r.older, r.oldest
        from app_retention_report() r join retention_policies p on p.kind = r.kind
        left join users u on u.id = p.decided_by left join users a on a.id = p.approved_by`)
    ).rows as Record<string, unknown>[];
    const byKind = new Map(rows.map((r) => [r.kind as RetentionKind, r]));
    return RETENTION_KINDS.filter((k) => byKind.has(k)).map((k) => {
      const r = byKind.get(k)!;
      return {
        kind: k,
        months: r.months === null ? null : Number(r.months),
        action: (r.action as RetentionAction | null) ?? null,
        status: r.status as RetentionStatus,
        note: String(r.note ?? ""),
        decidedBy: (r.decidedBy as string | null) ?? null,
        decidedAt: iso(r.decidedAt),
        approvedBy: (r.approvedBy as string | null) ?? null,
        approvedAt: iso(r.approvedAt),
        total: Number(r.total),
        older: r.older === null ? null : Number(r.older),
        oldest: iso(r.oldest),
      };
    });
  });
}

/**
 * Records the rule as a draft: the period (months, or null = no decision), what would happen to older rows (may still
 * be open), and the basis of the decision. Any change voids an earlier approval. Logged; deletes nothing.
 */
export function setRetention(
  db: Database,
  user: AuthUser,
  kind: string,
  months: number | null,
  note: string,
  action: string | null = null,
): Promise<Result<undefined>> {
  if (!(RETENTION_KINDS as readonly string[]).includes(kind)) return Promise.resolve(fail("Ismeretlen adatkör."));
  if (months !== null && (!Number.isSafeInteger(months) || months < 1 || months > 240))
    return Promise.resolve(fail("A megőrzési idő 1 és 240 hónap között lehet."));
  if (action !== null && !(RETENTION_ACTIONS as readonly string[]).includes(action)) return Promise.resolve(fail("Ismeretlen művelet."));
  if (months === null && action !== null) return Promise.resolve(fail("Művelet csak megőrzési idővel együtt adható meg."));
  if (!note.trim()) return Promise.resolve(fail("Add meg a döntés alapját (pl. adatkezelési tájékoztató, jogi vélemény)."));
  return adminWrite(db, user, async (tx) => {
    await tx.execute(sql`select app_retention_set_rule(${kind}, ${months}, ${action}, ${note.trim().slice(0, 450)})`);
    return ok(undefined);
  });
}

/** Approves a complete draft (period, action, basis). An approved rule still deletes nothing. Logged. */
export function approveRetention(db: Database, user: AuthUser, kind: string): Promise<Result<undefined>> {
  if (!(RETENTION_KINDS as readonly string[]).includes(kind)) return Promise.resolve(fail("Ismeretlen adatkör."));
  return adminWrite(db, user, async (tx) => {
    await tx.execute(sql`select app_retention_approve(${kind})`);
    return ok(undefined);
  });
}

/** Counts what every rule would affect now and logs the count. Changes no data. */
export function retentionDryRun(db: Database, user: AuthUser): Promise<Result<DryRunInfo["rows"]>> {
  return adminWrite(db, user, async (tx) => {
    const r = (await tx.execute(sql`select app_retention_dry_run() as v`)).rows[0] as { v: DryRunInfo["rows"] | null };
    return ok(r.v ?? []);
  });
}

/** The latest dry run (from the log), if any. */
export function lastRetentionDryRun(db: Database, user: AuthUser): Promise<DryRunInfo | null> {
  return adminRead(db, user, async (tx) => {
    const r = (
      await tx.execute(sql`select l.created_at as at, u.last_name || ' ' || u.first_name as by, l.details -> 'rows' as rows
        from audit_log l left join users u on u.id = l.user_id
        where l.action = 'megorzes_probafuttatas' order by l.id desc limit 1`)
    ).rows[0] as { at: unknown; by: string | null; rows: DryRunInfo["rows"] | null } | undefined;
    return r ? { at: iso(r.at)!, by: r.by, rows: r.rows ?? [] } : null;
  });
}
