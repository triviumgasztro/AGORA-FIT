"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { resetPasswordAction } from "@/app/actions/auth";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth-rules";

/** The new password from a reset link (the server checks the link again and signs out every device). */
export function ResetPasswordForm({ token }: { token: string }) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, formAction, pending] = useActionState(resetPasswordAction, null);
  const shown = { ...state?.errors, ...errors };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next = String(data.get("next") ?? "");
    const e: Record<string, string> = {};
    if (next.length < MIN_PASSWORD_LENGTH) e.next = `Legalább ${MIN_PASSWORD_LENGTH} karakter legyen.`;
    else if (next !== String(data.get("confirm") ?? "")) e.confirm = "A két jelszó nem egyezik.";
    setErrors(e);
    if (Object.keys(e).length === 0) startTransition(() => formAction(data));
  }

  return (
    <div>
      <h1 className="type-display text-ink">Új jelszó beállítása</h1>
      <p className="mt-1 type-small text-muted">Mentés után minden eszközön kijelentkeztetünk; utána az új jelszóval lépj be.</p>
      <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        <input type="hidden" name="token" value={token} />
        <TextField label="Új jelszó" name="next" type="password" autoComplete="new-password" hint={`Legalább ${MIN_PASSWORD_LENGTH} karakter.`} error={shown.next} />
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
