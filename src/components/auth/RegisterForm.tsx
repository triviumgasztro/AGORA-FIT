"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox, TextField } from "@/components/ui/Field";
import { AuthPreviewResult } from "./AuthResult";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9\s/-]{9,}$/;

export function RegisterForm() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const d = new FormData(event.currentTarget);
    const get = (k: string) => String(d.get(k) ?? "").trim();
    const next: Record<string, string> = {};

    if (!get("lastName")) next.lastName = "Add meg a vezetékneved.";
    if (!get("firstName")) next.firstName = "Add meg a keresztneved.";
    if (!EMAIL_RE.test(get("email"))) next.email = "Adj meg egy érvényes e-mail-címet.";
    if (!PHONE_RE.test(get("phone"))) next.phone = "Adj meg egy érvényes telefonszámot, pl. +36 30 123 4567.";
    if (get("password").length < 8) next.password = "A jelszó legalább 8 karakter legyen.";
    if (get("password") !== get("passwordConfirm")) next.passwordConfirm = "A két jelszó nem egyezik.";
    if (!d.get("terms")) next.terms = "A regisztrációhoz el kell fogadnod a feltételeket.";
    if (!d.get("healthData")) next.healthData = "Az étrend feldolgozásához szükséges a hozzájárulásod.";

    setErrors(next);
    setSubmitted(Object.keys(next).length === 0);
  }

  return (
    <div>
      <p className="eyebrow text-forest-700">Új fiók</p>
      <h1 className="mt-2 font-serif text-[2.6rem] font-semibold leading-tight text-ink">Regisztráció</h1>
      <p className="mt-2 text-[15px] text-muted">
        Hozd létre a fiókod, töltsd fel az edződ étrendjét, és rendeld meg az első heted.
      </p>

      <form className="mt-9 flex flex-col gap-5" onSubmit={handleSubmit} noValidate>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Vezetéknév" name="lastName" autoComplete="family-name" placeholder="Kovács" error={errors.lastName} />
          <TextField label="Keresztnév" name="firstName" autoComplete="given-name" placeholder="Eszter" error={errors.firstName} />
        </div>
        <TextField label="E-mail-cím" name="email" type="email" autoComplete="email" placeholder="nev@example.hu" error={errors.email} />
        <TextField label="Telefonszám" name="phone" type="tel" autoComplete="tel" placeholder="+36 30 123 4567" hint="A futár ezen a számon ér el." error={errors.phone} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Jelszó" name="password" type="password" autoComplete="new-password" hint="Legalább 8 karakter." error={errors.password} />
          <TextField label="Jelszó újra" name="passwordConfirm" type="password" autoComplete="new-password" error={errors.passwordConfirm} />
        </div>
        <TextField
          label="Személyi edzői ajánlói kód (nem kötelező)"
          name="trainerCode"
          placeholder="pl. SZABO-D-24"
          hint="Ha edződ ajánlására érkeztél, rendeléskor 10% kedvezményt választhatsz."
        />

        <div className="flex flex-col gap-3 rounded-2xl border border-sand-200 bg-paper p-4">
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
            {errors.terms && <p className="ml-7.5 mt-1 text-[13px] text-danger">{errors.terms}</p>}
          </div>
          <div>
            <Checkbox
              name="healthData"
              label="Kifejezetten hozzájárulok, hogy a feltöltött étrendemet és az abban szereplő egészségügyi adatokat az AGORA FIT az étkezéseim elkészítéséhez kezelje."
            />
            {errors.healthData && <p className="ml-7.5 mt-1 text-[13px] text-danger">{errors.healthData}</p>}
          </div>
        </div>

        <Button type="submit" size="lg" className="mt-1 w-full">
          Fiók létrehozása
        </Button>
      </form>

      {submitted && (
        <AuthPreviewResult message="Minden adat helyesen van kitöltve, de a fiók létrehozása a szerveroldali regisztráció elkészültével lesz elérhető." />
      )}

      <p className="mt-8 text-center text-sm text-muted">
        Már van fiókod?{" "}
        <Link href="/belepes" className="font-semibold text-forest-800 underline-offset-4 hover:underline">
          Lépj be
        </Link>
      </p>
    </div>
  );
}
