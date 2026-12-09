import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { asSystem } from "@/server/db/context";
import * as t from "@/server/db/schema";
import { renderNotification, type NotificationEvent } from "./templates";
import { activeTransport, type Transport } from "./transport";

/** One-time secrets in a payload: removed once a real provider has taken the message. */
const SECRET_KEYS: Partial<Record<NotificationEvent, string[]>> = { jelszo_visszaallitas: ["link"] };

/**
 * Delivers waiting notifications from the outbox with the active transport (Preview: kept, not sent).
 * Each row is locked while handled, so two deliveries at once never send one message twice.
 */
export async function deliverPending(
  db: Database,
  opts: { limit?: number; transport?: Transport; env?: Record<string, string | undefined> } = {},
): Promise<{ processed: number; failed: number; error?: string }> {
  const choice = opts.transport ? { ok: true as const, transport: opts.transport } : activeTransport(opts.env);
  return asSystem(db, async (tx) => {
    const rows = await tx
      .select()
      .from(t.notifications)
      .where(eq(t.notifications.status, "varakozik"))
      .orderBy(asc(t.notifications.id))
      .limit(opts.limit ?? 25)
      .for("update", { skipLocked: true });
    if (rows.length === 0) return { processed: 0, failed: 0 };
    if (!choice.ok) {
      await tx
        .update(t.notifications)
        .set({ error: choice.error, attempts: sql`${t.notifications.attempts} + 1` })
        .where(inArray(t.notifications.id, rows.map((r) => r.id)));
      return { processed: 0, failed: rows.length, error: choice.error };
    }
    const transport = choice.transport;
    let failed = 0;
    for (const n of rows) {
      const message = renderNotification(n.event, n.payload);
      try {
        await transport.send({ to: n.email, ...message });
        let payload = n.payload;
        if (transport.delivers) {
          payload = { ...n.payload };
          for (const k of SECRET_KEYS[n.event] ?? []) delete payload[k];
        }
        await tx
          .update(t.notifications)
          .set({ status: transport.delivers ? "elkuldve" : "elfogva", transport: transport.name, processedAt: new Date(), error: "", payload, attempts: n.attempts + 1 })
          .where(and(eq(t.notifications.id, n.id), eq(t.notifications.status, "varakozik")));
      } catch (e) {
        failed++;
        await tx
          .update(t.notifications)
          .set({ status: "hiba", transport: transport.name, error: (e instanceof Error ? e.message : String(e)).slice(0, 500), attempts: n.attempts + 1 })
          .where(eq(t.notifications.id, n.id));
      }
    }
    return { processed: rows.length - failed, failed };
  });
}
