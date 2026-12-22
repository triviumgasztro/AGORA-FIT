import { sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import type { Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import type { AuthUser } from "@/server/auth/core";
import { adminRead, adminWrite, fail, ok, type Result } from "./admin-common";
import { allergenWords } from "@/lib/admin-labels";

/*
 * Held order lines (0018, 0019): lines the kitchen must not make – an allergy clash found after the order was
 * placed, or a recipe withdrawn since. The admin sees why, whose, which meal and since when, and decides: release
 * (with a reason) or cancel the line. The database decides whether a release is allowed (trg_order_items_guard):
 * an allergy clash is released only once it is gone, a withdrawn recipe's line only with the recipe approved again,
 * a past day's line never. There is no override. Every hold and every decision is kept (order_item_holds) and
 * logged (audit_log). The reason of an allergy hold names the guest's allergy: showing it is logged as a view of
 * health data, like the order's own page.
 *
 * Money: payments are recorded by hand per order (no payment integration). Cancelling one line does not change the
 * order's payment state; a partial refund is not handled by the system – a business decision (docs/indulas-elotti-audit.md).
 */

export type HoldKind = "allergia" | "recept";
export type HoldState = "nyitott" | "lezart" | "mind";

export interface HoldFilter {
  state: HoldState;
  kind: HoldKind | null;
  /** Guest name or e-mail, order number, meal name. */
  q: string | null;
}

export function parseHoldFilter(p: Record<string, string | string[] | undefined>): HoldFilter {
  const one = (k: string) => {
    const v = p[k];
    return typeof v === "string" ? v.trim().slice(0, 200) : "";
  };
  const state = one("allapot");
  const kind = one("tipus");
  return {
    state: state === "lezart" || state === "mind" ? state : "nyitott",
    kind: kind === "allergia" || kind === "recept" ? kind : null,
    q: one("q") || null,
  };
}

export interface HeldItem {
  holdId: number;
  itemId: number;
  orderId: number;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  customerId: number;
  guestName: string;
  guestEmail: string;
  date: string;
  slot: string;
  mealName: string;
  itemStatus: string;
  kind: HoldKind;
  reason: string;
  heldAt: string;
  /** Who held it: a person's name, or the system (automatic re-check). */
  heldBy: string;
  resolution: "feloldva" | "lemondva" | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  /** Open holds: why it cannot be released now; null = it can (with a reason). */
  releaseProblem: string | null;
  /** The order's other lines still to be made. */
  activeLeft: number;
}

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v === null || v === undefined ? null : String(v));

async function logHealthViews(tx: Tx, user: AuthUser, customerIds: number[]) {
  for (const customerId of new Set(customerIds)) {
    await tx.insert(t.auditLog).values({
      userId: user.userId,
      role: user.role,
      action: "megtekintes",
      entity: "customer_allergies",
      entityId: customerId,
      details: { where: "visszatartott_tetelek" },
    });
  }
}

/** Held lines, open ones first (by day), then the decided ones (newest first); at most 200. */
export function listHeldItems(db: Database, user: AuthUser, filter: HoldFilter) {
  return adminRead(db, user, async (tx) => {
    const pattern = filter.q ? like(filter.q) : null;
    const where = sql.join(
      [
        filter.state === "nyitott" ? sql`h.resolution is null` : filter.state === "lezart" ? sql`h.resolution is not null` : sql`true`,
        filter.kind ? sql`h.kind = ${filter.kind}` : sql`true`,
        pattern
          ? sql`(o.number ilike ${pattern} or oi.meal_name ilike ${pattern} or u.email ilike ${pattern}
                 or (u.last_name || ' ' || u.first_name) ilike ${pattern} or (u.first_name || ' ' || u.last_name) ilike ${pattern})`
          : sql`true`,
      ],
      sql` and `,
    );
    const res = await tx.execute(sql`
      select h.id as "holdId", oi.id as "itemId", o.id as "orderId", o.number as "orderNumber",
             o.status::text as "orderStatus", o.payment_status::text as "paymentStatus",
             c.id as "customerId", u.last_name || ' ' || u.first_name as "guestName", u.email as "guestEmail",
             oi.date::text as date, oi.slot::text as slot, oi.meal_name as "mealName", oi.status::text as "itemStatus",
             h.kind, h.reason, h.held_at as "heldAt",
             coalesce(hb.last_name || ' ' || hb.first_name, case when h.held_role in ('', 'system') then 'rendszer (automatikus ellenőrzés)' else h.held_role end) as "heldBy",
             h.resolution, h.resolution_note as "resolutionNote", h.resolved_at as "resolvedAt",
             rb.last_name || ' ' || rb.first_name as "resolvedBy",
             case when h.resolution is null then app_hold_release_problem(oi.id) end as "releaseProblem",
             (select count(*)::int from order_items x where x.order_id = o.id and x.status = 'aktiv') as "activeLeft"
      from order_item_holds h
      join order_items oi on oi.id = h.order_item_id
      join orders o on o.id = oi.order_id
      join customers c on c.id = o.customer_id
      join users u on u.id = c.user_id
      left join users hb on hb.id = h.held_by
      left join users rb on rb.id = h.resolved_by
      where ${where}
      order by (h.resolution is null) desc,
               case when h.resolution is null then oi.date end asc,
               coalesce(h.resolved_at, h.held_at) desc, h.id desc
      limit 200`);
    const rows = (res.rows as Record<string, unknown>[]).map(
      (r) =>
        ({
          ...r,
          reason: allergenWords(String(r.reason)),
          releaseProblem: r.releaseProblem ? allergenWords(String(r.releaseProblem)) : null,
          heldAt: iso(r.heldAt)!,
          resolvedAt: iso(r.resolvedAt),
          activeLeft: Number(r.activeLeft),
        }) as HeldItem,
    );
    const [counts] = (
      await tx.execute(sql`select count(*) filter (where resolution is null)::int as open, count(*) filter (where resolution is not null)::int as closed from order_item_holds`)
    ).rows as { open: number; closed: number }[];
    await logHealthViews(
      tx,
      user,
      rows.filter((r) => r.kind === "allergia").map((r) => r.customerId),
    );
    return { rows, counts: { open: Number(counts.open), closed: Number(counts.closed) } };
  });
}

const NOTE_MAX = 450;
const HELD = sql`status::text in ('allergia_utkozes', 'recept_visszavonva')`;

/**
 * Releases a held line: it goes back to the kitchen. Only with a reason, and only if the cause is gone – the
 * database checks it again (allergy clash, withdrawn recipe, past day); the admin cannot override it.
 */
export function releaseHeldItem(db: Database, user: AuthUser, itemId: number, note: string): Promise<Result<undefined>> {
  if (!note.trim()) return Promise.resolve(fail("Add meg a feloldás indokát (pl. kivel és mit egyeztettél)."));
  return adminWrite(db, user, async (tx) => {
    const [{ problem }] = (await tx.execute(sql`select app_hold_release_problem(${itemId}) as problem`)).rows as { problem: string | null }[];
    if (problem) return fail(`Nem oldható fel: ${allergenWords(problem)}`);
    await tx.execute(sql`select set_config('app.status_note', ${note.trim().slice(0, NOTE_MAX)}, true)`);
    const res = await tx.execute(sql`update order_items set status = 'aktiv' where id = ${itemId} and ${HELD} returning id`);
    return res.rows.length ? ok(undefined) : fail("A tétel nincs visszatartva.");
  });
}

/**
 * Cancels a held line (the kitchen will not make it). The reason is required. The order's payment state does not
 * change: `paid` tells the screen to say that a partial refund is not handled by the system.
 */
export function cancelHeldItem(db: Database, user: AuthUser, itemId: number, note: string): Promise<Result<{ paid: boolean; activeLeft: number }>> {
  if (!note.trim()) return Promise.resolve(fail("Add meg a lemondás okát."));
  return adminWrite(db, user, async (tx) => {
    await tx.execute(sql`select set_config('app.status_note', ${note.trim().slice(0, NOTE_MAX)}, true)`);
    const res = await tx.execute(sql`update order_items set status = 'lemondva' where id = ${itemId} and ${HELD} returning order_id`);
    const [row] = res.rows as { order_id: number }[];
    if (!row) return fail("A tétel nincs visszatartva.");
    const [o] = (
      await tx.execute(sql`select o.payment_status::text as payment,
        (select count(*)::int from order_items x where x.order_id = o.id and x.status = 'aktiv') as active
        from orders o where o.id = ${row.order_id}`)
    ).rows as { payment: string; active: number }[];
    return ok({ paid: o.payment === "fizetve", activeLeft: Number(o.active) });
  });
}

/* ------------------------------------------------------------------------------------------- swap (0022) */

export interface SwapCandidate {
  recipeId: number;
  name: string;
  /** The menu's list price for this dish now; the guest keeps paying the price fixed at ordering. */
  listPrice: number | null;
  /** Why it cannot be chosen for this guest (the database's allergen verdict); null = it can. */
  problem: string | null;
}

/** Approved dishes of the active menu for the same meal, each with the database's allergen verdict for this guest. */
export function listSwapCandidates(db: Database, user: AuthUser, itemId: number): Promise<SwapCandidate[]> {
  return adminRead(db, user, async (tx) => {
    const res = await tx.execute(sql`select recipe_id as "recipeId", name, list_price as "listPrice", problem
      from app_swap_candidates(${itemId}) order by (problem is null) desc, name`);
    return (res.rows as Record<string, unknown>[]).map((r) => ({
      recipeId: Number(r.recipeId),
      name: String(r.name),
      listPrice: r.listPrice === null ? null : Number(r.listPrice),
      problem: r.problem ? allergenWords(String(r.problem)) : null,
    }));
  });
}

/**
 * Swaps an ordered (or held) line for another approved menu dish: the old line is cancelled, the new one is checked
 * for allergens by the database and keeps the price fixed at ordering. Two days ahead, with a reason; the guest is
 * notified. The list-price difference is recorded, not charged: settling it is a business decision.
 */
export function swapOrderItem(
  db: Database,
  user: AuthUser,
  itemId: number,
  recipeId: number,
  note: string,
): Promise<Result<{ newItemId: number; difference: number | null }>> {
  if (!note.trim()) return Promise.resolve(fail("Add meg a csere okát (pl. kivel és mit egyeztettél)."));
  return withReadableAllergens(adminWrite(db, user, async (tx) => {
    const [row] = (await tx.execute(sql`select app_admin_swap_item(${itemId}, ${recipeId}, ${note.trim().slice(0, NOTE_MAX)}) as id`)).rows as {
      id: number;
    }[];
    const [swap] = (await tx.execute(sql`select difference from order_item_swaps where new_item_id = ${row.id}`)).rows as {
      difference: number | null;
    }[];
    return ok({ newItemId: Number(row.id), difference: swap?.difference ?? null });
  }));
}

const withReadableAllergens = async <T>(p: Promise<Result<T>>): Promise<Result<T>> => {
  const r = await p;
  return r.ok ? r : fail(allergenWords(r.error));
};
