"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { savedDeliveryPreferences } from "@/data/customer";
import type { DeliveryPreferences } from "@/lib/types";
import { saveDeliveryAction } from "@/app/actions/account";
import { DEFAULT_TOWN } from "@/lib/delivery-rules";
import { haptic } from "@/lib/interaction/haptics";
import { useHaptic } from "@/lib/interaction/use-haptic";
import { DeliveryPreferencesForm, validateDeliveryPreferences } from "./DeliveryPreferencesForm";

/** A sensible start for a customer who has not saved any preferences yet. */
const EMPTY: DeliveryPreferences = {
  mode: "kiszallitas",
  address: { ...DEFAULT_TOWN, street: "", note: "" },
  timeSlotId: savedDeliveryPreferences.timeSlotId,
  frequency: savedDeliveryPreferences.frequency,
  packaging: savedDeliveryPreferences.packaging,
};

/**
 * Default delivery / pickup preferences, pre-filled into every new order.
 * `live`: the customer's own settings (`saved`, or none yet), stored on the server.
 */
export function DeliverySettings({ live = false, saved = null }: { live?: boolean; saved?: DeliveryPreferences | null }) {
  const [value, setValue] = useState<DeliveryPreferences>(live ? (saved ?? EMPTY) : savedDeliveryPreferences);
  const [errors, setErrors] = useState<ReturnType<typeof validateDeliveryPreferences>>({});
  const [submitted, setSubmitted] = useState(false);
  // A new object per answer, so a second save replays the success state.
  const [saveState, setSaveState] = useState<{ ok: boolean } | null>(null);
  useHaptic("warning", saveState && !saveState.ok ? saveState : null);
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const e = validateDeliveryPreferences(value);
    setErrors(e);
    const valid = Object.keys(e).length === 0;
    if (!valid) haptic("warning");
    if (!valid || !live) return setSubmitted(valid);
    startTransition(async () => {
      const result = await saveDeliveryAction(value);
      if (result?.ok) return setSaveState({ ok: true });
      setErrors(result ? result.errors : {});
      setSaveState({ ok: false });
    });
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <DeliveryPreferencesForm
        value={value}
        onChange={(v) => {
          setValue(v);
          setSubmitted(false);
          setSaveState(null);
          // Errors already shown follow the typing: a field that is right now is no longer marked.
          setErrors((prev) => (Object.keys(prev).length ? validateDeliveryPreferences(v) : prev));
        }}
        errors={errors}
      />
      <div className="mt-10 flex flex-col gap-4 border-t border-sand-200 pt-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="type-small text-muted">A módosítás a következő, még le nem adott rendelésedre érvényes.</p>
        <Button type="submit" size="lg" className="w-full sm:w-auto" disabled={pending}>
          {pending ? "Mentés…" : "Beállítások mentése"}
        </Button>
      </div>
      {saveState?.ok && (
        <Notice tone="success" signal={saveState} className="mt-4">
          Elmentettük. A következő rendelésedbe ezeket töltjük be.
        </Notice>
      )}
      {saveState && !saveState.ok && (
        <Notice tone="warning" className="mt-4">
          Nem sikerült menteni – nézd át a megjelölt mezőket.
        </Notice>
      )}
      {submitted && (
        <Notice tone="warning" title="A mentés még nincs bekötve" className="mt-4">
          A beállítások helyesek, de a fiókodba mentésük a szerveroldal elkészültével lesz elérhető.
        </Notice>
      )}
    </form>
  );
}
