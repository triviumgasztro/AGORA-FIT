"use client";

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox, TextField } from "@/components/ui/Field";
import { registerAction } from "@/app/actions/auth";
import { EMAIL_RE, MIN_PASSWORD_LENGTH, PHONE_RE } from "@/lib/auth-rules";
import { AuthPreviewResult } from "./AuthResult";

/**
 * `live`: a database is configured and the server creates the account. Otherwise: the preview.
 * `trainerCode`: from a trainer's invitation link; only a starting value – the server checks it as before.
 */
export function RegisterForm({ live = false, trainerCode = "" }: { live?: boolean; trainerCode?: string }) {
  const [clientErrors, setErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [state, formAction, pending] = useActionState(registerAction, null);
  // The server checks everything again (and knows whether the e-mail or the code is taken).
  const server = state?.errors ?? {};
  const errors: Record<string, string | undefined> = {
    ...clientErrors,
    ...server,
    terms: clientErrors.terms ?? server.acceptTerms,
    healthData: clientErrors.healthData ?? server.acceptHealthData,
  };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const d = new FormData(event.currentTarget);
    const get = (k: string) => String(d.get(k) ?? "").trim();
    const next: Record<string, string> = {};

    if (!get("lastName")) next.lastName = "Add meg a vezetékneved.";
    if (!get("firstName")) next.firstName = "Add meg a keresztneved.";
    if (!EMAIL_RE.test(get("email"))) next.email = "Adj meg egy érvényes e-mail-címet.";
    if (!PHONE_RE.test(get("phone"))) next.phone = "Adj meg egy érvényes telefonszámot, pl. +36 30 123 4567.";
    if (get("password").length < MIN_PASSWORD_LENGTH) next.password = `A jelszó legalább ${MIN_PASSWORD_LENGTH} karakter legyen.`;
    if (get("password") !== get("passwordConfirm")) next.passwordConfirm = "A két jelszó nem egyezik.";
    if (!d.get("terms")) next.terms = "A regisztrációhoz el kell fogadnod a feltételeket.";
    if (!d.get("healthData")) next.healthData = "Az étrend feldolgozásához szükséges a hozzájárulásod.";

    setErrors(next);
    const valid = Object.keys(next).length === 0;
    if (valid && live) startTransition(() => formAction(d));
    else setSubmitted(valid);
  }

  return (
    <div>
      <h1 className="type-display text-ink">Regisztráció</h1>
      <p className="mt-1 type-small text-muted">
        Hozd létre a fiókod, töltsd fel az edződ étrendjét, és rendeld meg az első étkezéseidet.
      </p>

      <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Vezetéknév" name="lastName" autoComplete="family-name" placeholder="Kovács" error={errors.lastName} />
          <TextField label="Keresztnév" name="firstName" autoComplete="given-name" placeholder="Eszter" error={errors.firstName} />
        </div>
        <TextField label="E-mail-cím" name="email" type="email" autoComplete="email" placeholder="nev@example.hu" error={errors.email} />
        <TextField label="Telefonszám" name="phone" type="tel" autoComplete="tel" placeholder="+36 30 123 4567" hint="A futár ezen a számon ér el." error={errors.phone} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Jelszó" name="password" type="password" autoComplete="new-password" hint={`Legalább ${MIN_PASSWORD_LENGTH} karakter.`} error={errors.password} />
          <TextField label="Jelszó újra" name="passwordConfirm" type="password" autoComplete="new-password" error={errors.passwordConfirm} />
        </div>
        <TextField
          label="Személyi edzői ajánlói kód (nem kötelező)"
          name="trainerCode"
          defaultValue={trainerCode}
          placeholder="pl. SZABO-D-24"
          hint="Ha edződ ajánlására érkeztél, rendeléskor 10% kedvezményt választhatsz."
          error={errors.trainerCode}
        />

        <div className="flex flex-col gap-3 rounded-lg border border-sand-200 bg-paper p-4">
          <div>
            <Checkbox
              name="terms"
              label={
                <>
                  Elfogadom az <Link href="/aszf" target="_blank" className="font-semibold text-forest-800 underline underline-offset-2">Általános Szerződési Feltételeket</Link> és az{" "}
                  <Link href="/adatkezeles" target="_blank" className="font-semibold text-forest-800 underline underline-offset-2">Adatkezelési tájékoztatót</Link>.
                </>
              }
            />
            {errors.terms && <p className="ml-7.5 mt-1 type-small text-danger">{errors.terms}</p>}
          </div>
          <div>
            <Checkbox
              name="healthData"
              label="Kifejezetten hozzájárulok, hogy a feltöltött étrendemet és az abban szereplő egészségügyi adatokat az AGORA FIT az étkezéseim elkészítéséhez kezelje."
            />
            {errors.healthData && <p className="ml-7.5 mt-1 type-small text-danger">{errors.healthData}</p>}
          </div>
        </div>

        {live && errors.form && (
          <p role="alert" className="type-small text-danger">
            {errors.form}
          </p>
        )}
        <Button type="submit" size="lg" className="mt-1 w-full" disabled={pending}>
          {pending ? "Fiók létrehozása…" : "Fiók létrehozása"}
        </Button>
      </form>

      {submitted && (
        <AuthPreviewResult message="Minden adat helyesen van kitöltve, de a fiók létrehozása a szerveroldali regisztráció elkészültével lesz elérhető." />
      )}

      <p className="mt-8 text-center type-small text-muted">
        Már van fiókod?{" "}
        <Link href="/belepes" className="font-semibold text-forest-800 underline-offset-4 hover:underline">
          Lépj be
        </Link>
      </p>
    </div>
  );
}
