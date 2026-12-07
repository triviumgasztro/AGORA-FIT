"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Checkbox, TextField } from "@/components/ui/Field";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const next: Record<string, string> = {};
    if (!EMAIL_RE.test(email)) next.email = "Adj meg egy érvényes e-mail-címet.";
    if (password.length === 0) next.password = "Add meg a jelszavad.";
    setErrors(next);
    // Preview: there is no authentication yet, a valid form opens the sample account.
    if (Object.keys(next).length === 0) router.push("/vezerlopult");
  }

  return (
    <div>
      <h1 className="font-display text-[1.75rem] font-bold leading-tight text-ink">Belépés</h1>
      <p className="mt-1 text-[14px] text-muted">Az étrended, a rendeléseid és a szállítás egy helyen.</p>

      <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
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

      <p className="mt-4 text-center text-[12.5px] leading-relaxed text-muted">
        <span className="font-medium text-brass">Előnézet:</span>{" "}
        valódi bejelentkezés még nincs. Bármilyen e-mail-címmel és jelszóval a mintafiók nyílik meg.
      </p>

      <p className="mt-6 text-center text-sm text-muted">
        Még nincs fiókod?{" "}
        <Link href="/regisztracio" className="font-semibold text-forest-800 underline-offset-4 hover:underline">
          Regisztrálj
        </Link>
      </p>
    </div>
  );
}
