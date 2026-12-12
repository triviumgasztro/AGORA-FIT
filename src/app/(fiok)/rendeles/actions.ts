"use server";

import { DISCOUNTS } from "@/data/ordering";
import type { DeliveryFrequency, DiscountId, FulfilmentMode, MealSlot, PackagingId } from "@/lib/types";
import { quoteOrder, type OrderItem } from "@/lib/pricing";
import { validateOrder } from "@/lib/ordering/validate";
import { todayIso } from "@/lib/ordering/calendar";
import { revalidatePath } from "next/cache";
import { liveCustomer } from "@/server/auth/session";
import { getOnboarding, QUESTIONNAIRE_FIRST } from "@/server/dal/onboarding";
import { scheduleDelivery } from "@/server/notifications/schedule";
import { placeMyOrder, quoteMyOrder, type PlaceResult, type QuoteResult } from "@/server/dal/orders";

export interface OrderCheckRequest {
  items: OrderItem[];
  mode: FulfilmentMode;
  frequency: DeliveryFrequency;
  packaging: PackagingId;
  discount: DiscountId;
  trainerCode: string;
  timeSlotId: string;
}

export interface OrderCheckResult {
  ok: boolean;
  errors: string[];
  total: number | null;
  checkedAt: string;
}

const SLOTS: MealSlot[] = ["reggeli", "tizorai", "ebed", "uzsonna", "vacsora"];
/** 4 weeks × 7 days × 5 meals. */
const MAX_ITEMS = 140;

/**
 * Re-checks the order on the server with the server's own clock (deadline,
 * minimum value, discount) and recalculates the price. It does NOT record the
 * order and takes no payment: that comes with the database and payment
 * integration (see docs/integracios-terv.md).
 */
export async function checkOrder(request: OrderCheckRequest): Promise<OrderCheckResult> {
  const checkedAt = new Date().toISOString();

  // Inputs from the client are untrusted: check their shape first.
  const r = request as Partial<OrderCheckRequest> | null;
  const shapeOk =
    !!r &&
    Array.isArray(r.items) &&
    r.items.length <= MAX_ITEMS &&
    r.items.every(
      (i) => !!i && typeof i.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(i.date) && SLOTS.includes(i.slot),
    ) &&
    (r.mode === "kiszallitas" || r.mode === "szemelyes_atvetel") &&
    ["naponta", "ketnaponta", "hetente_ketszer"].includes(r.frequency as string) &&
    ["komposztalhato", "visszavalthato"].includes(r.packaging as string) &&
    DISCOUNTS.some((d) => d.id === r.discount) &&
    typeof r.trainerCode === "string" &&
    typeof r.timeSlotId === "string";
  if (!shapeOk) return { ok: false, errors: ["Hibás rendelési adatok."], total: null, checkedAt };

  const now = Date.now();
  const input = { ...request, items: request.items.map(({ date, slot }) => ({ date, slot })) };
  const errors = Object.values(validateOrder(input, now)).filter((e): e is string => !!e);
  return {
    ok: errors.length === 0,
    errors,
    total: errors.length === 0 ? quoteOrder(input, todayIso(now)).total : null,
    checkedAt,
  };
}

/* ------------------------------------------------------------------ stage 4d: the real order */

const NO_DB = "Az adatbázis nincs beállítva – az előnézetben nem lehet rendelést leadni.";

/**
 * The binding price of the signed-in guest's basket: every rule is checked on the server with the
 * database's prices and the server's clock. Nothing is recorded. The guest comes from the session
 * cookie, never from the request.
 */
export async function quoteMyOrderAction(request: unknown): Promise<QuoteResult> {
  const live = await liveCustomer();
  if (!live) return { ok: false, errors: [NO_DB], quote: null, discountNote: null, checkedAt: new Date().toISOString() };
  return quoteMyOrder(live.db, live.user, request);
}

/** Records the order (the database checks it once more and assigns the number). */
export async function placeMyOrderAction(request: unknown): Promise<PlaceResult> {
  const live = await liveCustomer();
  if (!live) return { ok: false, errors: [NO_DB], quote: null };
  // Own (MI) diet chosen: the questionnaire comes first (the order screen itself redirects there too).
  if ((await getOnboarding(live.db, live.user)).needsQuestionnaire) return { ok: false, errors: [QUESTIONNAIRE_FIRST], quote: null };
  const result = await placeMyOrder(live.db, live.user, request);
  if (result.ok) {
    scheduleDelivery(live.db);
    revalidatePath("/rendeleseim");
    revalidatePath("/rendeles");
    revalidatePath("/vezerlopult");
  }
  return result;
}
