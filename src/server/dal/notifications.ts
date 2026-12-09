import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import * as t from "@/server/db/schema";
import type { AuthUser } from "@/server/auth/core";
import { assertRole } from "./access";
import { adminRead, ok, type Result } from "./admin-common";
import { deliverPending } from "@/server/notifications/deliver";
import { EVENT_LABEL, NOTIFICATION_EVENTS, renderNotification, type NotificationEvent } from "@/server/notifications/templates";
import { isPreviewMode } from "@/server/notifications/transport";

/*
 * Package 6: the admin's notification log – every message the platform would have sent, with its
 * text. In Preview mode nothing leaves the system; this is where the messages can be read.
 */

export const NOTIFICATION_STATUSES = ["varakozik", "elfogva", "elkuldve", "hiba"] as const;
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
