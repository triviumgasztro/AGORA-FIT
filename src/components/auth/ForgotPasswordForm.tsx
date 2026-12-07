"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ForgotPasswordForm() {
  const [error, setError] = useState<string>();
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    const invalid = !EMAIL_RE.test(email);
    setError(invalid ? "Adj meg egy érvényes e-mail-címet." : undefined);
    setSubmitted(!invalid);
  }

  return (
    <div>
      <Link href="/belepes" className="inline-flex items-center gap-1 text-[13px] font-semibold text-muted hover:text-forest-800">
        <ChevronLeft className="size-4" aria-hidden /> Vissza a belépéshez
      </Link>
      <h1 className="mt-4 font-display text-2xl font-bold leading-tight text-ink">Elfelejtett jelszó</h1>
      <p className="mt-1 text-[14px] text-muted">
        Add meg a regisztrációkor használt e-mail-címed, és küldünk egy hivatkozást az új jelszó beállításához.
      </p>

      <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        <TextField label="E-mail-cím" name="email" type="email" autoComplete="email" placeholder="nev@example.hu" error={error} />
        <Button type="submit" size="lg" className="w-full">
          Hivatkozás küldése
        </Button>
      </form>

      {submitted && (
        <Notice tone="warning" title="A jelszó-visszaállítás még nincs bekötve" className="mt-6">
          Az e-mail-cím formátuma helyes, de levelet csak a szerveroldali fiókkezelés elkészülte után tudunk küldeni.
        </Notice>
      )}
    </div>
  );
}
