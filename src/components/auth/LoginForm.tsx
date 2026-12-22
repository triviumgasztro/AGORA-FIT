"use client";

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Checkbox, TextField } from "@/components/ui/Field";
import { loginAction } from "@/app/actions/auth";
import { EMAIL_RE } from "@/lib/auth-rules";

/** `live`: a database is configured and the server checks the password. Otherwise: the preview. */
export function LoginForm({ live = false }: { live?: boolean }) {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, formAction, pending] = useActionState(loginAction, null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const next: Record<string, string> = {};
    if (!EMAIL_RE.test(email)) next.email = "Adj meg egy érvényes e-mail-címet.";
    if (password.length === 0) next.password = "Add meg a jelszavad.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    if (live) startTransition(() => formAction(data));
    // Preview: there is no authentication, a valid form opens the sample account.
    else router.push("/vezerlopult");
  }

  return (
    <div>
      <h1 className="type-display text-ink">Belépés</h1>
      <p className="mt-1 type-small text-muted">Az étrended, a rendeléseid és a szállítás egy helyen.</p>

      <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        <TextField label="E-mail-cím" name="email" type="email" autoComplete="email" placeholder="nev@example.hu" error={errors.email} />
        <TextField label="Jelszó" name="password" type="password" autoComplete="current-password" error={errors.password} />
        <div className="flex items-center justify-between gap-4">
          <Checkbox name="remember" label="Maradjak bejelentkezve" />
          <Link href="/elfelejtett-jelszo" className="-my-3 shrink-0 py-3 type-small font-semibold text-forest-800 underline-offset-4 hover:underline">
            Elfelejtett jelszó
          </Link>
        </div>
        {live && state?.errors.form && (
          <p role="alert" className="type-small text-danger">
            {state.errors.form}
          </p>
        )}
        <Button type="submit" size="lg" className="mt-2 w-full" disabled={pending}>
          {pending ? "Belépés…" : "Belépés"}
        </Button>
      </form>

      {!live && (
        <p className="mt-4 text-center type-small leading-relaxed text-muted">
          <span className="font-medium text-brass-ink">Előnézet:</span>{" "}
          valódi bejelentkezés még nincs. Bármilyen e-mail-címmel és jelszóval a mintafiók nyílik meg.
        </p>
      )}

      <p className="mt-6 text-center type-small text-muted">
        Még nincs fiókod?{" "}
        <Link href="/regisztracio" className="font-semibold text-forest-800 underline-offset-4 hover:underline">
          Regisztrálj
        </Link>
      </p>
    </div>
  );
}
