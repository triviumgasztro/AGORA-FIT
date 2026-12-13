"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { customer } from "@/data/customer";
import { updateProfileAction } from "@/app/actions/account";
import { haptic } from "@/lib/interaction/haptics";
import { useHaptic } from "@/lib/interaction/use-haptic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[\d\s()-]{8,20}$/;

type Person = { lastName: string; firstName: string; email: string; phone: string };

/**
 * Personal details. `account`: the signed-in customer's own data, saved on the server.
 * Without it (preview) the sample customer is shown and nothing is stored.
 */
export function ProfileForm({ account }: { account?: Person }) {
  const live = account !== undefined;
  const person = account ?? customer;
  const [clientErrors, setErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [state, formAction, pending] = useActionState(updateProfileAction, null);
  const errors: Record<string, string | undefined> = { ...clientErrors, ...(state && !state.ok ? state.errors : {}) };
  useHaptic("warning", state && !state.ok ? state : null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const d = new FormData(event.currentTarget);
    const next: Record<string, string> = {};
    if (!String(d.get("lastName") ?? "").trim()) next.lastName = "Add meg a vezetékneved.";
    if (!String(d.get("firstName") ?? "").trim()) next.firstName = "Add meg a keresztneved.";
    if (!live && !EMAIL_RE.test(String(d.get("email") ?? "").trim())) next.email = "Adj meg egy érvényes e-mail-címet.";
    if (!PHONE_RE.test(String(d.get("phone") ?? "").trim())) next.phone = "Adj meg egy érvényes telefonszámot.";
    setErrors(next);
    const valid = Object.keys(next).length === 0;
    if (!valid) haptic("warning");
    if (valid && live) startTransition(() => formAction(d));
    else setSubmitted(valid);
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Vezetéknév" name="lastName" autoComplete="family-name" defaultValue={person.lastName} error={errors.lastName} />
        <TextField label="Keresztnév" name="firstName" autoComplete="given-name" defaultValue={person.firstName} error={errors.firstName} />
        <TextField
          label="E-mail-cím"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={person.email}
          error={errors.email}
          readOnly={live}
          hint={live ? "Az e-mail-cím módosítása megerősítő e-maillel lesz elérhető." : undefined}
        />
        <TextField label="Telefonszám" name="phone" type="tel" autoComplete="tel" defaultValue={person.phone} error={errors.phone} />
      </div>
      <div className="mt-2 flex justify-end">
        <Button type="submit" size="lg" className="w-full sm:w-auto" disabled={pending}>
          {pending ? "Mentés…" : "Mentés"}
        </Button>
      </div>
      {live && state?.ok && (
        <Notice tone="success" signal={state} className="mt-1">
          Elmentettük.
        </Notice>
      )}
      {live && state && !state.ok && state.errors.form && <Notice tone="warning">{state.errors.form}</Notice>}
      {submitted && (
        <Notice tone="warning">Az adatok rendben vannak; a mentés a szerveroldal bekötése után lesz elérhető.</Notice>
      )}
    </form>
  );
}
