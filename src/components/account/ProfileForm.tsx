"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { customer } from "@/data/customer";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[\d\s()-]{8,20}$/;

/** Personal details. Saving is validated here; storing comes with the backend. */
export function ProfileForm() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const d = new FormData(event.currentTarget);
    const next: Record<string, string> = {};
    if (!String(d.get("lastName") ?? "").trim()) next.lastName = "Add meg a vezetékneved.";
    if (!String(d.get("firstName") ?? "").trim()) next.firstName = "Add meg a keresztneved.";
    if (!EMAIL_RE.test(String(d.get("email") ?? "").trim())) next.email = "Adj meg egy érvényes e-mail-címet.";
    if (!PHONE_RE.test(String(d.get("phone") ?? "").trim())) next.phone = "Adj meg egy érvényes telefonszámot.";
    setErrors(next);
    setSubmitted(Object.keys(next).length === 0);
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Vezetéknév" name="lastName" autoComplete="family-name" defaultValue={customer.lastName} error={errors.lastName} />
        <TextField label="Keresztnév" name="firstName" autoComplete="given-name" defaultValue={customer.firstName} error={errors.firstName} />
        <TextField label="E-mail-cím" name="email" type="email" autoComplete="email" defaultValue={customer.email} error={errors.email} />
        <TextField label="Telefonszám" name="phone" type="tel" autoComplete="tel" defaultValue={customer.phone} error={errors.phone} />
      </div>
      <div className="mt-2 flex justify-end">
        <Button type="submit" size="lg" className="w-full sm:w-auto">Mentés</Button>
      </div>
      {submitted && (
        <Notice tone="warning">Az adatok rendben vannak; a mentés a szerveroldal bekötése után lesz elérhető.</Notice>
      )}
    </form>
  );
}
