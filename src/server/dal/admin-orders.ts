import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import type { Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import { deleteUserSessions, temporaryPassword, type AuthUser } from "@/server/auth/core";
import { hashPassword } from "@/server/auth/password";
import { EMAIL_RE } from "@/lib/auth-rules";
import { DEMO_EMAIL_RESERVED, isDemoEmail } from "@/server/db/demo-accounts";
import { SLOT_ORDER } from "@/lib/ordering/live";
import { ALLERGEN_LABEL, SEVERITY_LABEL } from "@/lib/admin-labels";
import { todayIso } from "@/lib/ordering/calendar";
import type { DietPlan } from "@/lib/types";
import { adminRead, adminWrite, fail, ok, type Result } from "./admin-common";
import { getCustomerDietsForAdmin } from "./admin";
import { ingredientTraces, recipeRisks } from "./cross-contact";
import { UNASSESSED_WARNING } from "@/lib/allergen-warnings";

/*
 * Admin order handling (package 3): the order list with filters, one order with its lines, allergen
 * warnings and state history, and the allowed state changes. The database decides which change is
 * allowed (trigger orders_status_guard, migration 0006) and logs every change itself; the list of
 * next states here only shapes the buttons. Health data (allergies) is shown only on the order's
 * and the guest's own page, and every such view is written to the audit log.
 */

export type OrderStatus = (typeof t.orderStatusEnum.enumValues)[number];
export type PaymentStatus = (typeof t.paymentStatusEnum.enumValues)[number];
export const ORDER_STATUSES = t.orderStatusEnum.enumValues;

/** The next states the database accepts from a state (same table as the trigger). */
export const NEXT_STATUS: Record<OrderStatus, OrderStatus[]> = {
  leadva: ["visszaigazolva"],
  visszaigazolva: ["elokeszites"],
  elokeszites: ["elkeszult"],
  elkeszult: ["atadasra_var", "teljesitve"],
  atadasra_var: ["teljesitve"],
  teljesitve: [],
  lemondva: [],
};
export const canCancel = (s: OrderStatus) => s !== "teljesitve" && s !== "lemondva";

/** Payment changes the admin may record by hand (no money moves here: there is no payment integration). */
export const NEXT_PAYMENT: Record<PaymentStatus, PaymentStatus[]> = {
  fizetesre_var: ["fizetve"],
  fizetve: [],
  visszateritesre_var: ["visszateritve"],
  visszateritve: [],
};

export interface OrderFilter {
  /** Delivery days overlapping [from, to] (YYYY-MM-DD), or the day the order was placed. */
  from?: string | null;
  to?: string | null;
  dateBy?: "szallitas" | "leadas";
  status?: string | null;
  /** Guest name, e-mail, phone or order number. */
  q?: string | null;
  customerId?: number | null;
  limit?: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string | null | undefined) => (s && DATE_RE.test(s) ? s : null);
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function parseOrderFilter(p: Record<string, string | string[] | undefined>): OrderFilter {
  const one = (k: string) => {
    const v = p[k];
    return typeof v === "string" ? v.trim().slice(0, 200) : "";
  };
  const status = one("allapot");
  return {
    from: validDate(one("tol")),
    to: validDate(one("ig")),
    dateBy: one("datum") === "leadas" ? "leadas" : "szallitas",
    status: (ORDER_STATUSES as readonly string[]).includes(status) || status === "aktiv" ? status : null,
    q: one("q") || null,
  };
}

function filterWhere(f: OrderFilter): SQL | undefined {
  const parts: (SQL | undefined)[] = [];
  const from = validDate(f.from);
  const to = validDate(f.to);
  if (f.dateBy === "leadas") {
    if (from) parts.push(sql`(${t.orders.placedAt} at time zone 'Europe/Budapest')::date >= ${from}::date`);
    if (to) parts.push(sql`(${t.orders.placedAt} at time zone 'Europe/Budapest')::date <= ${to}::date`);
  } else {
    if (from) parts.push(gte(t.orders.lastDate, from));
    if (to) parts.push(lte(t.orders.firstDate, to));
  }
  if (f.status === "aktiv") parts.push(sql`${t.orders.status}::text not in ('teljesitve', 'lemondva')`);
  else if (f.status && (ORDER_STATUSES as readonly string[]).includes(f.status)) parts.push(eq(t.orders.status, f.status as OrderStatus));
  if (f.customerId) parts.push(eq(t.orders.customerId, f.customerId));
  const q = f.q?.trim();
  if (q) {
    const pattern = like(q);
    parts.push(
      or(
        ilike(t.orders.number, pattern),
        ilike(t.users.email, pattern),
        ilike(t.customers.phone, pattern),
        sql`(${t.users.lastName} || ' ' || ${t.users.firstName}) ilike ${pattern}`,
        sql`(${t.users.firstName} || ' ' || ${t.users.lastName}) ilike ${pattern}`,
      ),
    );
  }
  const defined = parts.filter((x): x is SQL => x !== undefined);
  return defined.length ? and(...defined) : undefined;
}

function selectOrders(tx: Tx, f: OrderFilter) {
  return tx
    .select({
      id: t.orders.id,
      number: t.orders.number,
      placedAt: t.orders.placedAt,
      status: t.orders.status,
      paymentStatus: t.orders.paymentStatus,
      mode: t.orders.mode,
      firstDate: t.orders.firstDate,
      lastDate: t.orders.lastDate,
      mealCount: t.orders.mealCount,
      total: t.orders.total,
      customerId: t.orders.customerId,
      lastName: t.users.lastName,
      firstName: t.users.firstName,
      email: t.users.email,
      trainer: t.trainers.displayName,
      // Held lines (allergy clash or withdrawn recipe, 0018): the kitchen does not make them; the admin decides.
      conflicts: sql<number>`(select count(*)::int from order_items oi where oi.order_id = ${t.orders.id} and oi.status::text in ('allergia_utkozes', 'recept_visszavonva'))`,
    })
    .from(t.orders)
    .innerJoin(t.customers, eq(t.customers.id, t.orders.customerId))
    .innerJoin(t.users, eq(t.users.id, t.customers.userId))
    .leftJoin(t.trainers, eq(t.trainers.id, t.orders.trainerId))
    .where(filterWhere(f))
    .orderBy(desc(t.orders.placedAt), desc(t.orders.id))
    .limit(Math.min(Math.max(f.limit ?? 200, 1), 500));
}

export function listOrders(db: Database, user: AuthUser, filter: OrderFilter = {}) {
  return adminRead(db, user, async (tx) => {
    const rows = await selectOrders(tx, filter);
    const counts = await tx
      .select({ status: t.orders.status, n: sql<number>`count(*)::int` })
      .from(t.orders)
      .groupBy(t.orders.status);
    return { rows, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) as Partial<Record<OrderStatus, number>> };
  });
}

export type AdminOrderRow = Awaited<ReturnType<typeof listOrders>>["rows"][number];

/* ------------------------------------------------------------ allergen warnings */

interface GuestHealth {
  allergies: { allergen: t.Allergen; severity: "intolerancia" | "allergia" | "sulyos" }[];
  dislikes: { ingredientId: number; name: string }[];
}

async function loadGuestHealth(tx: Tx, customerId: number): Promise<GuestHealth> {
  const allergies = await tx
    .select({ allergen: t.customerAllergies.allergen, severity: t.customerAllergies.severity })
    .from(t.customerAllergies)
    .where(eq(t.customerAllergies.customerId, customerId))
    .orderBy(asc(t.customerAllergies.allergen));
  const dislikes = await tx
    .select({ ingredientId: t.customerDislikes.ingredientId, name: t.ingredients.name })
    .from(t.customerDislikes)
    .innerJoin(t.ingredients, eq(t.ingredients.id, t.customerDislikes.ingredientId))
    .where(eq(t.customerDislikes.customerId, customerId))
    .orderBy(asc(t.ingredients.name));
  return { allergies, dislikes };
}

/** Writes that an admin looked at a guest's health data (who, whose, from where). */
async function logHealthView(tx: Tx, user: AuthUser, customerId: number, where: string) {
  await tx.insert(t.auditLog).values({
    userId: user.userId,
    role: user.role,
    action: "megtekintes",
    entity: "customer_allergies",
    entityId: customerId,
    details: { where },
  });
}

interface ItemForWarnings {
  recipeId: number | null;
  snapshot: t.OrderItemSnapshot[];
}

/**
 * Per item: which of the guest's allergens or avoided ingredients it holds, by its ingredients (the
 * stored portion's – what the kitchen produces – and, for a recipe, the recipe's current ones too) and
 * the recorded cross-contact risks: the recipe's and every ingredient's own, so a recipe-less meal is
 * covered as well. Missing allergen data is a warning of its own: it is not "free of" anything. A meal
 * without a recipe had no kitchen-process assessment: a guest with an allergy is told so. A severe allergy
 * needs a valid, approved assessment of the recipe today – it may have been revoked or expired since the order.
 */
async function itemWarnings(tx: Tx, items: ItemForWarnings[], health: GuestHealth): Promise<string[][]> {
  const recipeIds = [...new Set(items.map((i) => i.recipeId).filter((x): x is number => x !== null))];
  const recipeIngredients = recipeIds.length
    ? await tx
        .select({ recipeId: t.recipeItems.recipeId, ingredientId: t.recipeItems.ingredientId })
        .from(t.recipeItems)
        .where(inArray(t.recipeItems.recipeId, recipeIds))
    : [];
  const cross = recipeIds.length
    ? await tx
        .select({ recipeId: t.recipeCrossContact.recipeId, allergen: t.recipeCrossContact.allergen })
        .from(t.recipeCrossContact)
        .where(and(inArray(t.recipeCrossContact.recipeId, recipeIds), eq(t.recipeCrossContact.risk, "nyomokban")))
    : [];
  const ingredientIdsOf = (i: ItemForWarnings) => [
    ...new Set([
      ...i.snapshot.map((s) => s.ingredientId).filter((x): x is number => typeof x === "number"),
      ...(i.recipeId !== null ? recipeIngredients.filter((r) => r.recipeId === i.recipeId).map((r) => r.ingredientId) : []),
    ]),
  ];
  const allIds = [...new Set(items.flatMap(ingredientIdsOf))];
  const traces = await ingredientTraces(tx, allIds);
  const ingredients = allIds.length
    ? new Map(
        (await tx
          .select({ id: t.ingredients.id, name: t.ingredients.name, allergens: t.ingredients.allergens })
          .from(t.ingredients)
          .where(inArray(t.ingredients.id, allIds))).map((r) => [r.id, r]),
      )
    : new Map<number, { id: number; name: string; allergens: t.Allergen[] | null }>();
  const severity = new Map(health.allergies.map((a) => [a.allergen, a.severity]));
  const severe = health.allergies.filter((a) => a.severity === "sulyos").map((a) => a.allergen);
  const { severeOk } = await recipeRisks(tx, recipeIds, severe);
  const disliked = new Map(health.dislikes.map((d) => [d.ingredientId, d.name]));

  return items.map((item) => {
    const out: string[] = [];
    const ids = ingredientIdsOf(item);
    const unknownSnapshot = item.recipeId === null && item.snapshot.some((s) => typeof s.ingredientId !== "number");
    for (const id of ids) {
      const ing = ingredients.get(id);
      if (!ing) continue;
      if (ing.allergens === null) out.push(`Allergénadat hiányzik: ${ing.name}`);
      for (const a of ing.allergens ?? []) {
        const s = severity.get(a);
        if (s) out.push(`${ALLERGEN_LABEL[a]} (${SEVERITY_LABEL[s]}) – összetevő: ${ing.name}`);
      }
      const d = disliked.get(id);
      if (d) out.push(`Kerülendő alapanyag: ${d}`);
    }
    const contained = new Set(ids.flatMap((id) => ingredients.get(id)?.allergens ?? []));
    for (const c of cross.filter((x) => x.recipeId === item.recipeId)) {
      const s = severity.get(c.allergen);
      if (s) out.push(`${ALLERGEN_LABEL[c.allergen]} (${SEVERITY_LABEL[s]}) – nyomokban tartalmazhat`);
    }
    for (const id of ids) {
      for (const a of traces.get(id) ?? []) {
        const s = severity.get(a);
        if (s && !contained.has(a)) out.push(`${ALLERGEN_LABEL[a]} (${SEVERITY_LABEL[s]}) – nyomokban tartalmazhat: ${ingredients.get(id)?.name ?? "összetevő"}`);
      }
    }
    if (unknownSnapshot) out.push("Az adag egy összetevője nem azonosítható az alapanyagok között.");
    for (const a of severe) {
      if (item.recipeId === null) out.push(`${ALLERGEN_LABEL[a]} (súlyos) – összeállított, recept nélküli étel nem adható`);
      else if (!severeOk.get(item.recipeId)?.includes(a)) out.push(`${ALLERGEN_LABEL[a]} (súlyos) – nincs érvényes, jóváhagyott kockázatértékelés`);
    }
    if (item.recipeId === null && health.allergies.length > 0) out.push(UNASSESSED_WARNING);
    return [...new Set(out)];
  });
}

/* ------------------------------------------------------------ one order */

export function getOrderForAdmin(db: Database, user: AuthUser, id: number) {
  return adminRead(db, user, async (tx) => {
    const [o] = await tx
      .select({
        id: t.orders.id,
        number: t.orders.number,
        placedAt: t.orders.placedAt,
        confirmedAt: t.orders.confirmedAt,
        status: t.orders.status,
        paymentStatus: t.orders.paymentStatus,
        mode: t.orders.mode,
        address: t.orders.addressSnapshot,
        timeSlotLabel: t.orders.timeSlotLabel,
        frequency: t.orders.frequency,
        packaging: t.orders.packaging,
        firstDate: t.orders.firstDate,
        lastDate: t.orders.lastDate,
        mealCount: t.orders.mealCount,
        mealsSubtotal: t.orders.mealsSubtotal,
        packagingTotal: t.orders.packagingTotal,
        dropCount: t.orders.dropCount,
        deliveryTotal: t.orders.deliveryTotal,
        discountTotal: t.orders.discountTotal,
        total: t.orders.total,
        customerId: t.orders.customerId,
        dietId: t.orders.dietId,
        riskAcknowledgementId: t.orders.riskAcknowledgementId,
        lastName: t.users.lastName,
        firstName: t.users.firstName,
        email: t.users.email,
        phone: t.customers.phone,
        trainer: t.trainers.displayName,
      })
      .from(t.orders)
      .innerJoin(t.customers, eq(t.customers.id, t.orders.customerId))
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .leftJoin(t.trainers, eq(t.trainers.id, t.orders.trainerId))
      .where(eq(t.orders.id, id));
    if (!o) return null;

    const rawItems = await tx
      .select({
        id: t.orderItems.id,
        date: t.orderItems.date,
        slot: t.orderItems.slot,
        name: t.orderItems.mealName,
        unitPrice: t.orderItems.unitPrice,
        quantity: t.orderItems.quantity,
        source: t.orderItems.source,
        status: t.orderItems.status,
        recipeId: t.orderItems.recipeId,
        snapshot: t.orderItems.itemsSnapshot,
      })
      .from(t.orderItems)
      .where(eq(t.orderItems.orderId, o.id));
    rawItems.sort((a, b) => a.date.localeCompare(b.date) || SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));

    // 0022: swaps of this order's lines, and the first day a line can still be swapped (the 2-day deadline) –
    // one round trip for both.
    const [swapRow] = (
      await tx.execute(sql`select (app_today() + 2)::text as "swapFrom",
          coalesce((select json_agg(json_build_object('oldId', s.old_item_id, 'newId', s.new_item_id, 'note', s.note,
                      'listPrice', s.list_price, 'difference', s.difference) order by s.id)
                    from order_item_swaps s join order_items oi on oi.id = s.old_item_id where oi.order_id = ${o.id}), '[]'::json) as swaps,
          app_today()::text as "today", to_char(app_local_now(), 'YYYY-MM-DD"T"HH24:MI') as "localNow",
          coalesce((select json_agg(json_build_object('date', d.d, 'guestDeadline', to_char(app_cancel_deadline(d.d), 'YYYY-MM-DD"T"HH24:MI')) order by d.d)
                    from (select distinct oi.date as d from order_items oi where oi.order_id = ${o.id} and oi.status::text <> 'lemondva') d), '[]'::json) as "liveDays",
          coalesce((select json_agg(json_build_object('id', c.id, 'scope', c.scope, 'day', c.day, 'byRole', c.by_role,
                      'by', nullif(btrim(coalesce(u.last_name, '') || ' ' || coalesce(u.first_name, '')), ''), 'reason', c.reason,
                      'itemCount', c.item_count, 'itemValue', c.item_value, 'payment', c.payment_status,
                      'guestDeadline', to_char(c.guest_deadline, 'YYYY-MM-DD"T"HH24:MI'), 'at', c.created_at) order by c.id)
                    from order_cancellations c left join users u on u.id = c.by_user where c.order_id = ${o.id}), '[]'::json) as cancellations`)
    ).rows as { swapFrom: string; swaps: unknown; today: string; localNow: string; liveDays: unknown; cancellations: unknown }[];
    const swapFrom = swapRow.swapFrom;
    const swaps = (typeof swapRow.swaps === "string" ? JSON.parse(swapRow.swaps) : swapRow.swaps) as {
      oldId: number;
      newId: number;
      note: string;
      listPrice: number | null;
      difference: number | null;
    }[];
    const orderOpen = o.status !== "lemondva" && o.status !== "teljesitve";
    const json = <T,>(v: unknown) => (typeof v === "string" ? JSON.parse(v) : v) as T;
    // 0031: the days an admin can still cancel (today or later), each with the guest's own deadline for reference.
    const cancelDays = orderOpen
      ? json<{ date: string; guestDeadline: string | null }[]>(swapRow.liveDays)
          .filter((d) => d.date >= swapRow.today)
          .map((d) => ({ ...d, guestCanStill: d.guestDeadline !== null && swapRow.localNow < d.guestDeadline }))
      : [];
    const cancellations = json<OrderCancellation[]>(swapRow.cancellations);

    const health = await loadGuestHealth(tx, o.customerId);
    await logHealthView(tx, user, o.customerId, `rendeles:${o.number}`);
    const warnings = await itemWarnings(tx, rawItems, health);

    const ids = [...new Set(rawItems.flatMap((i) => i.snapshot.map((s) => s.ingredientId).filter((x): x is number => typeof x === "number")))];
    const names = ids.length
      ? new Map((await tx.select({ id: t.ingredients.id, name: t.ingredients.name }).from(t.ingredients).where(inArray(t.ingredients.id, ids))).map((r) => [r.id, r.name]))
      : new Map<number, string>();

    const discounts = await tx
      .select({ label: t.orderDiscounts.label, type: t.orderDiscounts.type, kind: t.orderDiscounts.kind, value: t.orderDiscounts.value, amount: t.orderDiscounts.amount, code: t.orderDiscounts.code })
      .from(t.orderDiscounts)
      .where(eq(t.orderDiscounts.orderId, o.id));

    const history = await tx
      .select({
        id: t.orderStatusHistory.id,
        fromStatus: t.orderStatusHistory.fromStatus,
        toStatus: t.orderStatusHistory.toStatus,
        fromPayment: t.orderStatusHistory.fromPayment,
        toPayment: t.orderStatusHistory.toPayment,
        note: t.orderStatusHistory.note,
        role: t.orderStatusHistory.role,
        changedAt: t.orderStatusHistory.changedAt,
        byLastName: t.users.lastName,
        byFirstName: t.users.firstName,
      })
      .from(t.orderStatusHistory)
      .leftJoin(t.users, eq(t.users.id, t.orderStatusHistory.changedBy))
      .where(eq(t.orderStatusHistory.orderId, o.id))
      .orderBy(asc(t.orderStatusHistory.changedAt), asc(t.orderStatusHistory.id));

    return {
      ...o,
      items: rawItems.map(({ snapshot, ...i }, n) => ({
        id: i.id,
        date: i.date,
        slot: i.slot,
        name: i.name,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
        source: i.source,
        status: i.status,
        portion: snapshot.map((s) => `${(s.ingredientId && names.get(s.ingredientId)) || s.ingredient} ${s.amount} ${s.unit}`).join(", "),
        warnings: warnings[n],
        /** 0022: can be swapped for another approved menu dish (the database checks again). */
        swappable: orderOpen && i.status !== "lemondva" && i.date >= swapFrom,
        swappedFor: swaps.find((x) => Number(x.oldId) === i.id) ?? null,
        swappedFrom: swaps.find((x) => Number(x.newId) === i.id) ?? null,
      })),
      discounts,
      history,
      health,
      next: NEXT_STATUS[o.status],
      nextPayment: NEXT_PAYMENT[o.paymentStatus].filter((p) => !(p === "fizetve" && o.status === "lemondva")),
      cancellable: canCancel(o.status),
      cancelDays,
      cancellations,
    };
  });
}

export type AdminOrderDetail = NonNullable<Awaited<ReturnType<typeof getOrderForAdmin>>>;

/* ------------------------------------------------------------ changes */

const NOTE_MAX = 500;

async function setNote(tx: Tx, note: string) {
  await tx.execute(sql`select set_config('app.status_note', ${note.trim().slice(0, NOTE_MAX)}, true)`);
}

/** One step forward (the database refuses anything else and logs the change with the note). */
export function setOrderStatus(db: Database, user: AuthUser, id: number, to: string, note = ""): Promise<Result<OrderStatus>> {
  if (!(ORDER_STATUSES as readonly string[]).includes(to)) return Promise.resolve(fail("Ismeretlen állapot."));
  if (to === "lemondva") return cancelOrder(db, user, id, note);
  return adminWrite(db, user, async (tx) => {
    await setNote(tx, note);
    const [r] = await tx.update(t.orders).set({ status: to as OrderStatus }).where(eq(t.orders.id, id)).returning({ status: t.orders.status });
    return r ? ok(r.status) : fail("Nincs ilyen rendelés.");
  });
}

/**
 * Cancels the order before it is fulfilled. The reason is required and kept in the history; the
 * lines are cancelled too (the kitchen does not make them), and a paid order waits for a refund.
 */
export function cancelOrder(db: Database, user: AuthUser, id: number, reason: string): Promise<Result<OrderStatus>> {
  if (!reason.trim()) return Promise.resolve(fail("Add meg a lemondás okát."));
  return adminWrite(db, user, async (tx) => {
    await setNote(tx, `Lemondás: ${reason}`);
    const [r] = await tx.update(t.orders).set({ status: "lemondva" }).where(eq(t.orders.id, id)).returning({ status: t.orders.status });
    return r ? ok(r.status) : fail("Nincs ilyen rendelés.");
  });
}

/* ------------------------------------------------------------ cancellations (0026, 0031) */

export interface GuestCancelSettings {
  enabled: boolean;
  minDaysBefore: number | null;
  /** 0031: the deadline's time of day ("12:00"); null = the end of the deadline day. */
  cutoffTime: string | null;
  allowConfirmed: boolean;
  allowPaid: boolean;
  /** 0031: single days may be cancelled by the guest. */
  allowPartial: boolean;
  basis: string;
  updatedAt: string;
  updatedBy: string | null;
}

/**
 * The rule for a guest cancelling their own order. 0031 sets the approved rule (the day before, 12:00) unless an
 * admin has already set one; the admin can change it at any time.
 */
export function getGuestCancelSettings(db: Database, user: AuthUser): Promise<GuestCancelSettings> {
  return adminRead(db, user, async (tx) => {
    const [s] = (
      await tx.execute(sql`
        select s.enabled, s.min_days_before as "minDaysBefore", to_char(s.cutoff_time, 'HH24:MI') as "cutoffTime",
               s.allow_confirmed as "allowConfirmed", s.allow_paid as "allowPaid", s.allow_partial as "allowPartial",
               s.basis, s.updated_at as "updatedAt", nullif(btrim(coalesce(u.last_name, '') || ' ' || coalesce(u.first_name, '')), '') as "updatedBy"
        from guest_cancellation_settings s left join users u on u.id = s.updated_by where s.id = 1`)
    ).rows as unknown as (Omit<GuestCancelSettings, "updatedAt"> & { updatedAt: Date | string })[];
    return s
      ? { ...s, minDaysBefore: s.minDaysBefore === null ? null : Number(s.minDaysBefore), updatedAt: new Date(s.updatedAt).toISOString() }
      : {
          enabled: false,
          minDaysBefore: null,
          cutoffTime: null,
          allowConfirmed: false,
          allowPaid: false,
          allowPartial: false,
          basis: "",
          updatedAt: new Date(0).toISOString(),
          updatedBy: null,
        };
  });
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Sets the rule. The database requires the deadline for switching it on and a basis for every change, and logs it.
 * cutoffTime "HH:MM" (local) or null; left out, it is null (the end of the deadline day), as is allowPartial false.
 */
export function setGuestCancelSettings(
  db: Database,
  user: AuthUser,
  v: {
    enabled: boolean;
    minDaysBefore: number | null;
    cutoffTime?: string | null;
    allowConfirmed: boolean;
    allowPaid: boolean;
    allowPartial?: boolean;
    basis: string;
  },
): Promise<Result<undefined>> {
  const cut = v.cutoffTime?.trim() || null;
  if (cut !== null && !TIME_RE.test(cut)) return Promise.resolve(fail("Az időpontot óó:pp alakban add meg (pl. 12:00)."));
  return adminWrite(db, user, async (tx) => {
    await tx.execute(
      sql`select app_guest_cancel_rule_set(${v.enabled}, ${v.minDaysBefore}, ${cut}::time, ${v.allowConfirmed}, ${v.allowPaid}, ${v.allowPartial ?? false}, ${v.basis.trim().slice(0, 450)})`,
    );
    return ok(undefined);
  });
}

/** One cancellation (0031): a whole order or one day, by the guest or an admin. */
export interface OrderCancellation {
  id: number;
  scope: "rendeles" | "nap";
  day: string | null;
  byRole: string;
  by: string | null;
  reason: string;
  itemCount: number;
  itemValue: number;
  /** The payment state when it was cancelled ("fizetve": a manual refund is due). */
  payment: string;
  guestDeadline: string | null;
  at: string;
}

/**
 * An admin cancels one day of an order (0031): at any time on or before that day, also after the guest's deadline,
 * with a reason. Prices stay; the guest (and for a confirmed order the kitchen) is told; logged.
 */
export function cancelOrderDay(db: Database, user: AuthUser, id: number, day: string, reason: string): Promise<Result<{ orderCancelled: boolean }>> {
  if (!reason.trim()) return Promise.resolve(fail("Add meg a lemondás okát."));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return Promise.resolve(fail("Válassz napot."));
  return adminWrite(db, user, async (tx) => {
    const [r] = (await tx.execute(sql`select app_admin_cancel_day(${id}, ${day}::date, ${reason.trim().slice(0, 500)}) as r`)).rows as {
      r: { orderCancelled: boolean };
    }[];
    return ok({ orderCancelled: r.r.orderCancelled });
  });
}

export interface CancellationRow extends OrderCancellation {
  orderId: number;
  orderNumber: string;
  guest: string;
  orderStatus: string;
  paymentStatus: string;
  /** Refunds recorded for the order (not discarded): prepared and completed, in forints. */
  refundPrepared: number;
  refundDone: number;
}

/**
 * Every cancellation, newest first (0031), with what the manual refund needs: the payment state at the time and
 * what has been recorded since. Filter: by whom (vendeg/admin) and only those with a refund still to handle.
 */
export function listCancellations(
  db: Database,
  user: AuthUser,
  f: { by?: "vendeg" | "admin" | null; refundDue?: boolean; limit?: number } = {},
): Promise<CancellationRow[]> {
  return adminRead(db, user, async (tx) => {
    const rows = (
      await tx.execute(sql`
        select c.id, c.scope, c.day::text as day, c.by_role as "byRole",
               nullif(btrim(coalesce(u.last_name, '') || ' ' || coalesce(u.first_name, '')), '') as by,
               c.reason, c.item_count as "itemCount", c.item_value as "itemValue", c.payment_status as payment,
               to_char(c.guest_deadline, 'YYYY-MM-DD"T"HH24:MI') as "guestDeadline", c.created_at as at,
               o.id as "orderId", o.number as "orderNumber", o.status::text as "orderStatus", o.payment_status::text as "paymentStatus",
               gu.last_name || ' ' || gu.first_name as guest,
               coalesce((select sum(r.amount) from refunds r where r.order_id = o.id and r.status = 'elokeszitve'), 0)::int as "refundPrepared",
               coalesce((select sum(r.amount) from refunds r where r.order_id = o.id and r.status = 'teljesitve'), 0)::int as "refundDone"
        from order_cancellations c
        join orders o on o.id = c.order_id
        join customers cu on cu.id = o.customer_id
        join users gu on gu.id = cu.user_id
        left join users u on u.id = c.by_user
        where (${f.by ?? null}::text is null or (${f.by ?? null} = 'vendeg' and c.by_role = 'ugyfel') or (${f.by ?? null} = 'admin' and c.by_role <> 'ugyfel'))
          and (not ${f.refundDue ?? false} or (c.payment_status = 'fizetve'
               and not exists (select 1 from refunds r where r.order_id = o.id and r.status = 'teljesitve')))
        order by c.created_at desc, c.id desc
        limit ${Math.min(Math.max(f.limit ?? 200, 1), 500)}`)
    ).rows as unknown as (Omit<CancellationRow, "at"> & { at: Date | string })[];
    return rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() }));
  });
}

/** Records a payment state by hand: received (e.g. cash on pick-up) or refunded. Nothing is charged or paid out here. */
export function setPaymentStatus(db: Database, user: AuthUser, id: number, to: string, note = ""): Promise<Result<PaymentStatus>> {
  if (!(t.paymentStatusEnum.enumValues as readonly string[]).includes(to)) return Promise.resolve(fail("Ismeretlen fizetési állapot."));
  return adminWrite(db, user, async (tx) => {
    await setNote(tx, note);
    const [r] = await tx
      .update(t.orders)
      .set({ paymentStatus: to as PaymentStatus })
      .where(eq(t.orders.id, id))
      .returning({ paymentStatus: t.orders.paymentStatus });
    return r ? ok(r.paymentStatus) : fail("Nincs ilyen rendelés.");
  });
}

/* ------------------------------------------------------------ guests */

export function searchGuests(db: Database, user: AuthUser, q: string | null) {
  return adminRead(db, user, (tx) => {
    const query = q?.trim().slice(0, 200);
    const pattern = query ? like(query) : null;
    return tx
      .select({
        customerId: t.customers.id,
        userId: t.users.id,
        lastName: t.users.lastName,
        firstName: t.users.firstName,
        email: t.users.email,
        phone: t.customers.phone,
        active: t.users.active,
        path: t.customers.path,
        trainerId: t.customers.trainerId,
        trainer: t.trainers.displayName,
        requestedTrainerName: t.customers.requestedTrainerName,
        createdAt: t.customers.createdAt,
        orders: sql<number>`(select count(*)::int from orders o where o.customer_id = ${t.customers.id})`,
      })
      .from(t.customers)
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .leftJoin(t.trainers, eq(t.trainers.id, t.customers.trainerId))
      .where(
        pattern
          ? or(
              ilike(t.users.email, pattern),
              ilike(t.customers.phone, pattern),
              sql`(${t.users.lastName} || ' ' || ${t.users.firstName}) ilike ${pattern}`,
              sql`(${t.users.firstName} || ' ' || ${t.users.lastName}) ilike ${pattern}`,
            )
          : undefined,
      )
      .orderBy(asc(t.users.lastName), asc(t.users.firstName));
  });
}

export function getGuestForAdmin(db: Database, user: AuthUser, customerId: number) {
  return adminRead(db, user, async (tx) => {
    const [g] = await tx
      .select({
        customerId: t.customers.id,
        userId: t.users.id,
        lastName: t.users.lastName,
        firstName: t.users.firstName,
        email: t.users.email,
        phone: t.customers.phone,
        active: t.users.active,
        lastLoginAt: t.users.lastLoginAt,
        path: t.customers.path,
        trainerId: t.customers.trainerId,
        trainer: t.trainers.displayName,
        trainerLinkedAt: t.customers.trainerLinkedAt,
        requestedTrainerName: t.customers.requestedTrainerName,
        createdAt: t.customers.createdAt,
        acceptedTermsAt: t.customers.acceptedTermsAt,
        healthDataConsentAt: t.customers.healthDataConsentAt,
      })
      .from(t.customers)
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .leftJoin(t.trainers, eq(t.trainers.id, t.customers.trainerId))
      .where(and(eq(t.customers.id, customerId), eq(t.users.role, "ugyfel")));
    if (!g) return null;
    const [delivery] = await tx.select().from(t.deliveryProfiles).where(eq(t.deliveryProfiles.customerId, customerId));
    const trainerHistory = await tx
      .select({
        changedAt: t.customerTrainerHistory.changedAt,
        source: t.customerTrainerHistory.source,
        reason: t.customerTrainerHistory.reason,
        fromTrainerId: t.customerTrainerHistory.fromTrainerId,
        toTrainerId: t.customerTrainerHistory.toTrainerId,
      })
      .from(t.customerTrainerHistory)
      .where(eq(t.customerTrainerHistory.customerId, customerId))
      .orderBy(desc(t.customerTrainerHistory.changedAt));
    const health = await loadGuestHealth(tx, customerId);
    await logHealthView(tx, user, customerId, "vendeg");
    const orders = await selectOrders(tx, { customerId, limit: 100 });
    return { ...g, delivery: delivery ?? null, trainerHistory, health, orders };
  });
}

/** The guest's diet valid today (approved), and the ones still to come. */
export async function guestDiets(db: Database, user: AuthUser, customerId: number, now: Date | number = Date.now()) {
  const diets: DietPlan[] = await getCustomerDietsForAdmin(db, user, customerId);
  const today = todayIso(now);
  const active = diets.find((d) => d.status === "jovahagyva" && d.validFrom <= today && today <= d.validTo) ?? null;
  return { active, upcoming: diets.filter((d) => d !== active && d.validTo >= today) };
}

export type AdminGuestDetail = NonNullable<Awaited<ReturnType<typeof getGuestForAdmin>>>;

/** Suspends or re-enables a guest's account (only guests: staff accounts are not changed here). */
export async function setGuestActive(db: Database, user: AuthUser, customerId: number, active: boolean): Promise<Result<number>> {
  const result = await adminWrite(db, user, async (tx) => {
    const [g] = await tx
      .select({ userId: t.users.id })
      .from(t.customers)
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .where(and(eq(t.customers.id, customerId), eq(t.users.role, "ugyfel")));
    if (!g) return fail("Nincs ilyen vendég.");
    await tx.update(t.users).set({ active }).where(eq(t.users.id, g.userId));
    await tx.insert(t.auditLog).values({
      userId: user.userId,
      role: user.role,
      action: active ? "aktivalas" : "felfuggesztes",
      entity: "customers",
      entityId: customerId,
      details: {},
    });
    return ok(g.userId);
  });
  if (result.ok && !active) await deleteUserSessions(db, result.value);
  return result.ok ? ok(customerId) : result;
}

/* ------------------------------------------------------------ staff accounts (read only) */

/**
 * The admin and kitchen accounts, read only. Admin rights are not changed from the screens: creating,
 * disabling or demoting an admin account is a decision for the owner (see the report).
 */
export function listStaffAccounts(db: Database, user: AuthUser) {
  return adminRead(db, user, (tx) =>
    tx
      .select({
        id: t.users.id,
        role: t.users.role,
        lastName: t.users.lastName,
        firstName: t.users.firstName,
        email: t.users.email,
        active: t.users.active,
        mustChangePassword: t.users.mustChangePassword,
        lastLoginAt: t.users.lastLoginAt,
        createdAt: t.users.createdAt,
      })
      .from(t.users)
      .where(inArray(t.users.role, ["admin", "konyha"]))
      .orderBy(asc(t.users.role), asc(t.users.createdAt), asc(t.users.id)),
  );
}

/* ------------------------------------------------------------ kitchen accounts */

/**
 * A kitchen account with a temporary password, shown ONCE (it must be changed at first sign-in, D10).
 * Only the kitchen role: admin accounts are not created or changed from the screens.
 */
export async function createKitchenAccount(
  db: Database,
  user: AuthUser,
  input: { email: string; lastName: string; firstName: string },
): Promise<Result<{ userId: number; temporaryPassword: string }>> {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return fail("Adj meg egy érvényes e-mail-címet.");
  if (isDemoEmail(email)) return fail(DEMO_EMAIL_RESERVED);
  if (!input.lastName.trim() || !input.firstName.trim()) return fail("Add meg a vezeték- és keresztnevet.");
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  return adminWrite(db, user, async (tx) => {
    const [u] = await tx
      .insert(t.users)
      .values({ email, passwordHash, role: "konyha", lastName: input.lastName.trim(), firstName: input.firstName.trim(), mustChangePassword: true })
      .returning({ id: t.users.id });
    await tx.insert(t.auditLog).values({ userId: user.userId, role: user.role, action: "letrehozas", entity: "users", entityId: u.id, details: { role: "konyha" } });
    return ok({ userId: u.id, temporaryPassword: password });
  });
}

async function kitchenUser(tx: Tx, id: number) {
  const [u] = await tx.select({ id: t.users.id }).from(t.users).where(and(eq(t.users.id, id), eq(t.users.role, "konyha")));
  return u ?? null;
}

/** Disables or re-enables a kitchen account (disabling signs it out everywhere). Never an admin account. */
export async function setKitchenAccountActive(db: Database, user: AuthUser, id: number, active: boolean): Promise<Result<number>> {
  const result = await adminWrite(db, user, async (tx) => {
    if (!(await kitchenUser(tx, id))) return fail("Nincs ilyen konyhai fiók.");
    await tx.update(t.users).set({ active }).where(eq(t.users.id, id));
    await tx.insert(t.auditLog).values({ userId: user.userId, role: user.role, action: active ? "aktivalas" : "letiltas", entity: "users", entityId: id, details: { role: "konyha" } });
    return ok(id);
  });
  if (result.ok && !active) await deleteUserSessions(db, id);
  return result;
}

/** A new temporary password for a kitchen account (shown once); it is signed out and must change it. */
export async function resetKitchenPassword(db: Database, user: AuthUser, id: number): Promise<Result<{ temporaryPassword: string }>> {
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  const result = await adminWrite(db, user, async (tx) => {
    if (!(await kitchenUser(tx, id))) return fail("Nincs ilyen konyhai fiók.");
    await tx.update(t.users).set({ passwordHash, mustChangePassword: true, failedLogins: 0, lockedUntil: null }).where(eq(t.users.id, id));
    await tx.insert(t.auditLog).values({ userId: user.userId, role: user.role, action: "jelszo_visszaallitas", entity: "users", entityId: id, details: { role: "konyha" } });
    return ok(id);
  });
  if (!result.ok) return result;
  await deleteUserSessions(db, id);
  return ok({ temporaryPassword: password });
}
