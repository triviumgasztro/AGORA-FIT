"use client";

import { Store, Truck } from "lucide-react";
import type { ReactNode } from "react";
import { ChoiceCard } from "@/components/ui/ChoiceCard";
import { TextArea, TextField } from "@/components/ui/Field";
import {
  DELIVERY_FEE_PER_DROP,
  DELIVERY_FREQUENCIES,
  DELIVERY_TIME_SLOTS,
  PACKAGING_OPTIONS,
  PICKUP_TIME_SLOTS,
  RESTAURANT,
} from "@/data/ordering";
import type { DeliveryPreferences } from "@/lib/types";
import { formatFt } from "@/lib/format";
import { TimeSlotPicker } from "./TimeSlotPicker";

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="contents">
        <span className="block text-[17px] font-semibold text-ink">{title}</span>
      </legend>
      {description && <p className="-mt-3 type-small text-muted">{description}</p>}
      {children}
    </fieldset>
  );
}

/**
 * Controlled form for fulfilment mode, address, time slot, frequency and
 * packaging. Used in the order flow and on the delivery settings page.
 */
export function DeliveryPreferencesForm({
  value,
  onChange,
  errors = {},
  showFrequency = true,
}: {
  value: DeliveryPreferences;
  onChange: (next: DeliveryPreferences) => void;
  errors?: Partial<Record<"postalCode" | "city" | "street" | "timeSlot", string>>;
  /** Frequency only matters for multi-day (weekly) orders. */
  showFrequency?: boolean;
}) {
  const set = <K extends keyof DeliveryPreferences>(key: K, v: DeliveryPreferences[K]) =>
    onChange({ ...value, [key]: v });
  const setAddress = (key: keyof DeliveryPreferences["address"], v: string) =>
    onChange({ ...value, address: { ...value.address, [key]: v } });

  const isDelivery = value.mode === "kiszallitas";
  const slots = isDelivery ? DELIVERY_TIME_SLOTS : PICKUP_TIME_SLOTS;

  return (
    <div className="flex flex-col gap-10">
      <Section title="Hogyan kapod meg az ételeket?">
        <div className="grid gap-3 sm:grid-cols-2">
          <ChoiceCard
            name="mode"
            value="kiszallitas"
            checked={isDelivery}
            onChange={() => onChange({ ...value, mode: "kiszallitas", timeSlotId: DELIVERY_TIME_SLOTS[0].id })}
            icon={<Truck className="size-5" strokeWidth={1.5} />}
            title="Kiszállítás"
            description="Hűtött dobozban, a választott idősávban."
            meta={`${formatFt(DELIVERY_FEE_PER_DROP)} / alkalom`}
          />
          <ChoiceCard
            name="mode"
            value="szemelyes_atvetel"
            checked={!isDelivery}
            onChange={() => onChange({ ...value, mode: "szemelyes_atvetel", timeSlotId: PICKUP_TIME_SLOTS[0].id })}
            icon={<Store className="size-5" strokeWidth={1.5} />}
            title="Személyes átvétel"
            description={`${RESTAURANT.name}`}
            meta="Ingyenes"
          />
        </div>
      </Section>

      {isDelivery ? (
        <Section title="Szállítási cím">
          <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
            <TextField
              label="Irányítószám"
              inputMode="numeric"
              maxLength={4}
              autoComplete="postal-code"
              value={value.address.postalCode}
              onChange={(e) => setAddress("postalCode", e.target.value.replace(/\D/g, ""))}
              error={errors.postalCode}
            />
            <TextField
              label="Település"
              autoComplete="address-level2"
              value={value.address.city}
              onChange={(e) => setAddress("city", e.target.value)}
              error={errors.city}
            />
          </div>
          <TextField
            label="Utca, házszám, emelet, ajtó"
            autoComplete="street-address"
            value={value.address.street}
            onChange={(e) => setAddress("street", e.target.value)}
            error={errors.street}
          />
          <TextArea
            label="Megjegyzés a futárnak"
            value={value.address.note}
            onChange={(e) => setAddress("note", e.target.value)}
            placeholder="pl. kapukód, csengő, hová tegyük a csomagot"
          />
        </Section>
      ) : (
        <Section title="Átvételi hely">
          <div className="rounded-lg border border-sand-200 bg-white p-5">
            <p className="font-semibold text-ink">{RESTAURANT.name}</p>
            <p className="mt-1 type-small text-muted">{RESTAURANT.address}</p>
            <p className="mt-1 type-small text-muted">Nyitvatartás: {RESTAURANT.pickupHours}</p>
          </div>
        </Section>
      )}

      <Section
        title={isDelivery ? "Kiszállítási idősáv" : "Átvételi idősáv"}
        description={isDelivery ? "Ebben az idősávban érkezik a futár. A betelt idősávok nem választhatók." : "Ebben az idősávban várnak az étkezéseid."}
      >
        <TimeSlotPicker name="timeSlot" label={isDelivery ? "Kiszállítási idősáv" : "Átvételi idősáv"} slots={slots} value={value.timeSlotId} onChange={(id) => set("timeSlotId", id)} />
        {errors.timeSlot && <p className="-mt-1 type-small text-danger">{errors.timeSlot}</p>}
      </Section>

      {showFrequency && (
      <Section
        title={isDelivery ? "Szállítási gyakoriság" : "Átvételi gyakoriság"}
        description="Az ételek frissessége miatt egyszerre legfeljebb négy nap adagjait adjuk ki."
      >
        <div className="grid gap-3 md:grid-cols-3">
          {DELIVERY_FREQUENCIES.map((f) => (
            <ChoiceCard
              key={f.id}
              name="frequency"
              value={f.id}
              checked={value.frequency === f.id}
              onChange={() => set("frequency", f.id)}
              title={f.label}
              description={f.description}
            />
          ))}
        </div>
      </Section>
      )}

      <Section title="Csomagolás">
        <div className="grid gap-3 md:grid-cols-2">
          {PACKAGING_OPTIONS.map((p) => (
            <ChoiceCard
              key={p.id}
              name="packaging"
              value={p.id}
              checked={value.packaging === p.id}
              onChange={() => set("packaging", p.id)}
              title={p.label}
              description={p.description}
              meta={p.pricePerMeal ? `+${formatFt(p.pricePerMeal)} / adag` : "Díjmentes"}
            />
          ))}
        </div>
      </Section>
    </div>
  );
}

export function validateDeliveryPreferences(value: DeliveryPreferences) {
  const errors: Partial<Record<"postalCode" | "city" | "street", string>> = {};
  if (value.mode !== "kiszallitas") return errors;
  if (!/^\d{4}$/.test(value.address.postalCode)) errors.postalCode = "4 számjegy.";
  if (!value.address.city.trim()) errors.city = "Add meg a települést.";
  if (!value.address.street.trim()) errors.street = "Add meg a pontos címet.";
  return errors;
}
