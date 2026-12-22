import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { withContext } from "@/server/db/context";
import { contextOf } from "@/server/auth/core";
import type { Database } from "@/server/db/connect";
import * as t from "@/server/db/schema";
import type { AuthUser } from "@/server/auth/core";
import { assertRole } from "./access";
import { adminRead, ok, type Result } from "./admin-common";
import { deliverPending } from "@/server/notifications/deliver";
import { audienceOf, EVENT_LABEL, NOTIFICATION_EVENTS, renderNotification, type NotificationEvent } from "@/server/notifications/templates";
import { isPreviewMode } from "@/server/notifications/transport";

/*
 * Package 6: the admin's notification log – every message the platform would have sent, with its
 * text. In Preview mode nothing leaves the system; this is where the messages can be read.
 */

export const NOTIFICATION_STATUSES = ["varakozik", "elfogva", "elkuldve", "hiba", "belso"] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export interface NotificationFilter {
  event: NotificationEvent | null;
  status: NotificationStatus | null;
  q: string;
}

export function parseNotificationFilter(p: Record<string, string | string[] | undefined>): NotificationFilter {
  const one = (k: string) => (Array.isArray(p[k]) ? p[k]![0] : (p[k] as string | undefined)) ?? "";
  const event = one("esemeny") as NotificationEvent;
  const status = one("allapot") as NotificationStatus;
  return {
    event: NOTIFICATION_EVENTS.includes(event) ? event : null,
    status: (NOTIFICATION_STATUSES as readonly string[]).includes(status) ? status : null,
    q: one("q").trim().slice(0, 100),
  };
}

export interface NotificationRow {
  id: number;
  event: NotificationEvent;
  eventLabel: string;
  email: string;
  subject: string;
  text: string;
  status: NotificationStatus;
  transport: string;
  error: string;
  createdAt: Date;
  processedAt: Date | null;
}

export async function listNotifications(db: Database, user: AuthUser, f: NotificationFilter) {
  return adminRead(db, user, async (tx) => {
    const where: SQL[] = [];
    if (f.event) where.push(eq(t.notifications.event, f.event));
    if (f.status) where.push(eq(t.notifications.status, f.status));
    if (f.q) where.push(sql`${t.notifications.email} ilike ${`%${f.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`}`);
    const rows = await tx
      .select()
      .from(t.notifications)
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(t.notifications.id))
      .limit(200);
    const counts = await tx.select({ status: t.notifications.status, n: sql<number>`count(*)::int` }).from(t.notifications).groupBy(t.notifications.status);
    const list: NotificationRow[] = rows.map((n) => ({
      id: n.id,
      event: n.event,
      eventLabel: EVENT_LABEL[n.event],
      email: n.email,
      ...renderNotification(n.event, n.payload),
      status: n.status,
      transport: n.transport,
      error: n.error,
      createdAt: n.createdAt,
      processedAt: n.processedAt,
    }));
    return {
      rows: list,
      counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) as Partial<Record<NotificationStatus, number>>,
      preview: isPreviewMode(),
    };
  });
}

/** The admin starts delivery of the waiting messages by hand (normally it runs after each action). */
export async function deliverNow(db: Database, user: AuthUser): Promise<Result<{ processed: number; failed: number }>> {
  assertRole(user, "admin");
  const r = await deliverPending(db, { limit: 100 });
  if (r.error) return { ok: false, error: r.error };
  return ok({ processed: r.processed, failed: r.failed });
}

/* ------------------------------------------------------------ the in-app inbox (0022): every role, own messages only */

export interface InboxItem {
  id: number;
  event: NotificationEvent;
  eventLabel: string;
  subject: string;
  text: string;
  createdAt: Date;
  read: boolean;
}

const INBOX_LIMIT = 100;
/** Every role has an inbox; the database decides whose rows are returned (always the caller's own). */
const ALL_ROLES = ["ugyfel", "edzo", "konyha", "admin"] as const;

/**
 * The signed-in user's own notifications, newest first, as the same text an e-mail would carry. The database
 * function returns only the caller's rows (and never a one-time password link), whatever the role.
 */
export async function listMyNotifications(db: Database, user: AuthUser): Promise<{ items: InboxItem[]; unread: number }> {
  assertRole(user, ...ALL_ROLES);
  return withContext(db, contextOf(user), async (tx) => {
    const rows = (await tx.execute(sql`select * from app_my_notifications(${INBOX_LIMIT})`)).rows as {
      id: number;
      event: NotificationEvent;
      payload: Record<string, unknown>;
      created_at: string | Date;
      read_at: string | Date | null;
    }[];
    const items = rows
      .filter((r) => NOTIFICATION_EVENTS.includes(r.event))
      .map((r) => ({
        id: r.id,
        event: r.event,
        eventLabel: EVENT_LABEL[r.event],
        ...renderNotification(r.event, { ...r.payload, audience: audienceOf(r.payload) }),
        createdAt: new Date(r.created_at),
        read: r.read_at !== null,
      }));
    return { items, unread: items.filter((i) => !i.read).length };
  });
}

/** Unread count for a badge (no message text is read). */
export async function unreadNotificationCount(db: Database, user: AuthUser): Promise<number> {
  assertRole(user, ...ALL_ROLES);
  return withContext(db, contextOf(user), async (tx) => {
    const r = (await tx.execute(sql`select app_my_unread_notifications() as n`)).rows[0] as { n: number } | undefined;
    return Number(r?.n ?? 0);
  });
}

/** Marks the user's own notifications read: the given ones, or all of them. */
export async function markNotificationsRead(db: Database, user: AuthUser, ids: number[] | null): Promise<Result<number>> {
  assertRole(user, ...ALL_ROLES);
  const clean = ids === null ? null : ids.filter((i) => Number.isSafeInteger(i) && i > 0).slice(0, 200);
  if (clean !== null && clean.length === 0) return ok(0);
  return withContext(db, contextOf(user), async (tx) => {
    const arr = clean === null ? sql`null::integer[]` : sql.raw(`ARRAY[${clean.join(",")}]::integer[]`);
    const r = (await tx.execute(sql`select app_mark_notifications_read(${arr}) as n`)).rows[0] as { n: number } | undefined;
    return ok(Number(r?.n ?? 0));
  });
}
