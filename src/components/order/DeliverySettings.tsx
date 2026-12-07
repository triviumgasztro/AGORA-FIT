"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { savedDeliveryPreferences } from "@/data/customer";
import type { DeliveryPreferences } from "@/lib/types";
import { DeliveryPreferencesForm, validateDeliveryPreferences } from "./DeliveryPreferencesForm";

/** Default delivery / pickup preferences, pre-filled into every new order. */
export function DeliverySettings() {
  const [value, setValue] = useState<DeliveryPreferences>(savedDeliveryPreferences);
  const [errors, setErrors] = useState<ReturnType<typeof validateDeliveryPreferences>>({});
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const e = validateDeliveryPreferences(value);
    setErrors(e);
    setSubmitted(Object.keys(e).length === 0);
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <DeliveryPreferencesForm
        value={value}
        onChange={(v) => {
          setValue(v);
          setSubmitted(false);
        }}
        errors={errors}
      />
      <div className="mt-10 flex flex-col gap-4 border-t border-sand-200 pt-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[13px] text-muted">A módosítás a következő, még le nem adott rendelésedre érvényes.</p>
        <Button type="submit" size="lg" className="w-full sm:w-auto">
          Beállítások mentése
        </Button>
      </div>
      {submitted && (
        <Notice tone="warning" title="A mentés még nincs bekötve" className="mt-4">
          A beállítások helyesek, de a fiókodba mentésük a szerveroldal elkészültével lesz elérhető.
        </Notice>
      )}
    </form>
  );
}
