"use server";

import { DISCOUNTS } from "@/data/ordering";
import type { DeliveryFrequency, DiscountId, FulfilmentMode, MealSlot, OrderType, PackagingId } from "@/lib/types";
import { quoteOrder } from "@/lib/pricing";
import { validateOrder } from "@/lib/ordering/validate";

export interface OrderCheckRequest {
  orderType: OrderType;
  dates: string[];
  slots: MealSlot[];
  mode: FulfilmentMode;
  frequency: DeliveryFrequency;
  packaging: PackagingId;
  discount: DiscountId;
  trainerCode: string;
  timeSlotId: string;
  excluded?: string[];
}

export interface OrderCheckResult {
  ok: boolean;
  errors: string[];
  total: number | null;
  checkedAt: string;
}

const SLOTS: MealSlot[] = ["reggeli", "tizorai", "ebed", "uzsonna", "vacsora"];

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
    (r.orderType === "napi" || r.orderType === "heti") &&
    Array.isArray(r.dates) &&
    r.dates.length <= 7 &&
    r.dates.every((d) => typeof d === "string") &&
    Array.isArray(r.slots) &&
    r.slots.every((s) => SLOTS.includes(s)) &&
    (r.mode === "kiszallitas" || r.mode === "szemelyes_atvetel") &&
    ["naponta", "ketnaponta", "hetente_ketszer"].includes(r.frequency as string) &&
    ["komposztalhato", "visszavalthato"].includes(r.packaging as string) &&
    DISCOUNTS.some((d) => d.id === r.discount) &&
    typeof r.trainerCode === "string" &&
    typeof r.timeSlotId === "string" &&
    (r.excluded === undefined ||
      (Array.isArray(r.excluded) && r.excluded.length <= 35 && r.excluded.every((k) => typeof k === "string" && /^\d{4}-\d{2}-\d{2}\|[a-z]+$/.test(k))));
  if (!shapeOk) return { ok: false, errors: ["Hibás rendelési adatok."], total: null, checkedAt };

  const input = { ...request, slots: [...new Set(request.slots)], dates: [...new Set(request.dates)] };
  const errors = Object.values(validateOrder(input, Date.now())).filter((e): e is string => !!e);
  return { ok: errors.length === 0, errors, total: errors.length === 0 ? quoteOrder(input).total : null, checkedAt };
}
