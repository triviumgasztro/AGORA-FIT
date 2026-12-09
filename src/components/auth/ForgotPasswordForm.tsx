"use client";

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { requestPasswordResetAction } from "@/app/actions/auth";
import { EMAIL_RE } from "@/lib/auth-rules";

/**
 * Asks for a reset link. With the database the server queues the message (in Preview mode it is not
 * sent, only shown in the admin's notification log); without it this stays a preview of the form.
 */
export function ForgotPasswordForm({ live = false }: { live?: boolean }) {
  const [error, setError] = useState<string>();
  const [previewSubmitted, setPreviewSubmitted] = useState(false);
  const [state, formAction, pending] = useActionState(requestPasswordResetAction, null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const invalid = !EMAIL_RE.test(email);
    setError(invalid ? "Adj meg egy érvényes e-mail-címet." : undefined);
    if (invalid) return;
    if (live) startTransition(() => formAction(data));
    else setPreviewSubmitted(true);
  }

  const sent = state?.sent === true;
  const serverError = state && !state.sent ? state.error : undefined;

  return (
    <div>
      <Link href="/belepes" className="-my-3 inline-flex items-center gap-1 py-3 type-small font-semibold text-muted hover:text-forest-800">
        <ChevronLeft className="size-4" aria-hidden /> Vissza a belépéshez
      </Link>
      <h1 className="type-display mt-4 text-ink">Elfelejtett jelszó</h1>
      <p className="mt-1 type-small text-muted">
        Add meg a regisztrációkor használt e-mail-címed, és küldünk egy hivatkozást az új jelszó beállításához.
      </p>

      {sent ? (
        <div data-reset-sent>
          <Notice tone="info" title="Ha van ilyen fiók, elküldtük a hivatkozást" className="mt-6">
            A hivatkozás egy óráig érvényes, és egyszer használható. Ha nem érkezik meg, nézd meg a levélszemét mappát is, vagy kérj újat
            néhány perc múlva.
          </Notice>
        </div>
      ) : (
        <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
          <TextField label="E-mail-cím" name="email" type="email" autoComplete="email" placeholder="nev@example.hu" error={error ?? serverError} />
          <Button type="submit" size="lg" className="w-full" disabled={pending}>
            {pending ? "Küldés…" : "Hivatkozás küldése"}
          </Button>
        </form>
      )}

      {previewSubmitted && (
        <Notice tone="warning" title="Előnézet" className="mt-6">
          Ebben az előnézetben nincs adatbázis, ezért levelet sem küldünk.
        </Notice>
      )}
    </div>
  );
}
