"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { changePasswordAction } from "@/app/actions/auth";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth-rules";

/** The signed-in user's own password; required after an admin-set temporary password (D10). */
export function PasswordChangeForm({ required }: { required: boolean }) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, formAction, pending] = useActionState(changePasswordAction, null);
  const shown = { ...state?.errors, ...errors };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next = String(data.get("next") ?? "");
    const e: Record<string, string> = {};
    if (!String(data.get("current") ?? "")) e.current = "Add meg a jelenlegi jelszavad.";
    if (next.length < MIN_PASSWORD_LENGTH) e.next = `Legalább ${MIN_PASSWORD_LENGTH} karakter legyen.`;
    else if (next !== String(data.get("confirm") ?? "")) e.confirm = "A két jelszó nem egyezik.";
    setErrors(e);
    if (Object.keys(e).length === 0) startTransition(() => formAction(data));
  }

  return (
    <div>
      <h1 className="type-display text-ink">Új jelszó</h1>
      <p className="mt-1 type-small text-muted">
        {required
          ? "Az adminisztrátor ideiglenes jelszót adott. Mielőtt továbblépsz, állíts be egy sajátot."
          : "A jelszócsere után minden más eszközön kijelentkeztetünk."}
      </p>
      <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        <TextField label="Jelenlegi (ideiglenes) jelszó" name="current" type="password" autoComplete="current-password" error={shown.current} />
        <TextField
          label="Új jelszó"
          name="next"
          type="password"
          autoComplete="new-password"
          hint={`Legalább ${MIN_PASSWORD_LENGTH} karakter.`}
          error={shown.next}
        />
        <TextField label="Új jelszó még egyszer" name="confirm" type="password" autoComplete="new-password" error={shown.confirm} />
        {state?.errors.form && (
          <p role="alert" className="type-small text-danger">
            {state.errors.form}
          </p>
        )}
        <Button type="submit" size="lg" className="mt-2 w-full" disabled={pending}>
          {pending ? "Mentés…" : "Jelszó mentése"}
        </Button>
      </form>
    </div>
  );
}
