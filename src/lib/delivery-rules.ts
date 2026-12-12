import { DELIVERY_FREQUENCIES, DELIVERY_TIME_SLOTS, PACKAGING_OPTIONS, PICKUP_TIME_SLOTS } from "@/data/ordering";
import type { DeliveryPreferences } from "@/lib/types";

/** The town a new address starts with (both fields stay editable: any other town can be typed). */
export const DEFAULT_TOWN = { postalCode: "2800", city: "Tatabánya" } as const;

export type DeliveryErrors = Partial<Record<"postalCode" | "city" | "street" | "timeSlot" | "form", string>>;

/** Shared by the form and the server; the server also rejects values the form never offers. */
export function validateDeliveryPreferences(value: DeliveryPreferences): DeliveryErrors {
  const errors: DeliveryErrors = {};
  const known =
    (value.mode === "kiszallitas" || value.mode === "szemelyes_atvetel") &&
    DELIVERY_FREQUENCIES.some((f) => f.id === value.frequency) &&
    PACKAGING_OPTIONS.some((p) => p.id === value.packaging);
  if (!known) errors.form = "Érvénytelen beállítás.";
  const slots = value.mode === "kiszallitas" ? DELIVERY_TIME_SLOTS : PICKUP_TIME_SLOTS;
  if (value.timeSlotId && !slots.some((s) => s.id === value.timeSlotId)) errors.timeSlot = "Válassz egy idősávot.";
  if (value.mode !== "kiszallitas") return errors;
  if (!/^\d{4}$/.test(value.address.postalCode)) errors.postalCode = "4 számjegy.";
  if (!value.address.city.trim()) errors.city = "Add meg a települést.";
  if (!value.address.street.trim()) errors.street = "Add meg a pontos címet.";
  return errors;
}
