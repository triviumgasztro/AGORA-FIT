import { sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import type { AuthUser } from "@/server/auth/core";
import { adminRead, adminWrite, fail, ok, type Result } from "./admin-common";

/*
 * Refunds (0022) are prepared and recorded here; no money moves through the platform. An admin records the amount
 * (for a cancelled line, at most its price; in all, at most the order's total), then marks it done – with how it was
 * paid back (transfer, cash…) – or discards it with a reason. The order's payment state stays manual.
 */

export type RefundStatus = "elokeszitve" | "teljesitve" | "elvetve";

export interface Refund {
  id: number;
  orderItemId: number | null;
  itemLabel: string | null;
  amount: number;
  reason: string;
  status: RefundStatus;
  method: string;
  createdBy: string | null;
  createdAt: string;
  closedBy: string | null;
  closedAt: string | null;
  closeNote: string | null;
}

export interface OrderRefunds {
  refunds: Refund[];
  /** Total of refunds that are not discarded. */
  committed: number;
  /** What can still be refunded: the order's total minus `committed`. */
  remaining: number;
  /** Cancelled lines with no live refund yet: candidates, with their price. */
  cancelledLines: { itemId: number; label: string; price: number }[];
  /** Refunds can be recorded only for a paid order. */
  canPrepare: boolean;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v === null || v === undefined ? null : String(v));
const TEXT_MAX = 450;

export function getOrderRefunds(db: Database, user: AuthUser, orderId: number): Promise<OrderRefunds> {
  return adminRead(db, user, async (tx) => {
    const rows = (
      await tx.execute(sql`select r.id, r.order_item_id as "orderItemId",
          case when oi.id is not null then to_char(oi.date, 'YYYY-MM-DD') || ' ' || oi.slot::text || ' – ' || oi.meal_name end as "itemLabel",
          r.amount, r.reason, r.status, r.method, cb.last_name || ' ' || cb.first_name as "createdBy", r.created_at as "createdAt",
          xb.last_name || ' ' || xb.first_name as "closedBy", r.closed_at as "closedAt", r.close_note as "closeNote"
        from refunds r left join order_items oi on oi.id = r.order_item_id
        left join users cb on cb.id = r.created_by left join users xb on xb.id = r.closed_by
        where r.order_id = ${orderId} order by r.id`)
    ).rows as Record<string, unknown>[];
    const refunds = rows.map(
      (r) =>
        ({
          ...r,
          id: Number(r.id),
          orderItemId: r.orderItemId === null ? null : Number(r.orderItemId),
          amount: Number(r.amount),
          createdAt: iso(r.createdAt)!,
          closedAt: iso(r.closedAt),
        }) as Refund,
    );
    // The order and its refundable lines in one round trip (performance, 2026-12-22).
    const [o] = (
      await tx.execute(sql`select o.total, o.payment_status::text as payment, o.status::text as status,
          coalesce((select json_agg(json_build_object('itemId', oi.id,
                      'label', to_char(oi.date, 'YYYY-MM-DD') || ' ' || oi.slot::text || ' – ' || oi.meal_name,
                      'price', oi.unit_price * oi.quantity) order by oi.date, oi.slot, oi.id)
                    from order_items oi
                    where oi.order_id = o.id and (oi.status = 'lemondva' or o.status = 'lemondva')
                      and not exists (select 1 from refunds r where r.order_item_id = oi.id and r.status <> 'elvetve')
                      and not exists (select 1 from order_item_swaps s where s.old_item_id = oi.id)), '[]'::json) as lines
        from orders o where o.id = ${orderId}`)
    ).rows as { total: number; payment: string; status: string; lines: unknown }[];
    const committed = refunds.filter((r) => r.status !== "elvetve").reduce((s, r) => s + r.amount, 0);
    const rawLines = (o ? (typeof o.lines === "string" ? JSON.parse(o.lines) : o.lines) : []) as { itemId: number; label: string; price: number }[];
    const cancelledLines = rawLines.map((l) => ({ itemId: Number(l.itemId), label: l.label, price: Number(l.price) }));
    return {
      refunds,
      committed,
      remaining: Math.max(0, Number(o?.total ?? 0) - committed),
      cancelledLines,
      canPrepare: o ? ["fizetve", "visszateritesre_var"].includes(o.payment) : false,
    };
  });
}

/** Records a refund to make by hand: for a cancelled line (itemId) or the order. No money moves. */
export function prepareRefund(
  db: Database,
  user: AuthUser,
  orderId: number,
  itemId: number | null,
  amount: number,
  reason: string,
): Promise<Result<number>> {
  if (!Number.isSafeInteger(amount) || amount <= 0) return Promise.resolve(fail("Az összeg legyen pozitív egész forint."));
  if (!reason.trim()) return Promise.resolve(fail("Add meg a visszatérítés okát."));
  return adminWrite(db, user, async (tx) => {
    const [r] = (await tx.execute(sql`select app_refund_prepare(${orderId}, ${itemId}, ${amount}, ${reason.trim().slice(0, TEXT_MAX)}) as id`))
      .rows as { id: number }[];
    return ok(Number(r.id));
  });
}

/** Marks a prepared refund done (with how it was paid back) or discards it (with a reason). */
export function closeRefund(
  db: Database,
  user: AuthUser,
  refundId: number,
  done: boolean,
  method: string,
  note: string,
): Promise<Result<undefined>> {
  if (done && !method.trim()) return Promise.resolve(fail("Add meg, hogyan történt a visszatérítés (pl. átutalás, készpénz)."));
  if (!done && !note.trim()) return Promise.resolve(fail("Add meg az elvetés okát."));
  return adminWrite(db, user, async (tx) => {
    await tx.execute(
      sql`select app_refund_close(${refundId}, ${done}, ${method.trim().slice(0, 120)}, ${note.trim().slice(0, TEXT_MAX) || null})`,
    );
    return ok(undefined);
  });
}
