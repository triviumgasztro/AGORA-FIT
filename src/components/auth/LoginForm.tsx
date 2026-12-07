"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox, TextField } from "@/components/ui/Field";
import { AuthPreviewResult } from "./AuthResult";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginForm() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const next: Record<string, string> = {};
    if (!EMAIL_RE.test(email)) next.email = "Adj meg egy érvényes e-mail-címet.";
    if (password.length === 0) next.password = "Add meg a jelszavad.";
    setErrors(next);
    setSubmitted(Object.keys(next).length === 0);
  }

  return (
    <div>
      <p className="eyebrow text-forest-700">Üdv újra</p>
      <h1 className="mt-2 font-serif text-[2.6rem] font-semibold leading-tight text-ink">Belépés</h1>
      <p className="mt-2 text-[15px] text-muted">Lépj be, és nézd meg a heti étrended és rendeléseid.</p>

      <form className="mt-9 flex flex-col gap-5" onSubmit={handleSubmit} noValidate>
        <TextField label="E-mail-cím" name="email" type="email" autoComplete="email" placeholder="nev@example.hu" error={errors.email} />
        <TextField label="Jelszó" name="password" type="password" autoComplete="current-password" error={errors.password} />
        <div className="flex items-center justify-between gap-4">
          <Checkbox name="remember" label="Maradjak bejelentkezve" />
          <Link href="/elfelejtett-jelszo" className="shrink-0 text-[13px] font-semibold text-forest-800 underline-offset-4 hover:underline">
            Elfelejtett jelszó
          </Link>
        </div>
        <Button type="submit" size="lg" className="mt-2 w-full">
          Belépés
        </Button>
      </form>

      {submitted && (
        <AuthPreviewResult message="Az űrlap helyesen van kitöltve, de a bejelentkezés a szerveroldali hitelesítés elkészültével lesz elérhető." />
      )}

      <p className="mt-8 text-center text-sm text-muted">
        Még nincs fiókod?{" "}
        <Link href="/regisztracio" className="font-semibold text-forest-800 underline-offset-4 hover:underline">
          Regisztrálj
        </Link>
      </p>
    </div>
  );
}
