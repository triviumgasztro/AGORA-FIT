"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { cancelMyOrderAction } from "@/app/actions/orders";
import { formatDateShort } from "@/lib/format";
import type { CancelCheck } from "@/server/dal/orders";

/**
 * The guest's own cancellation (0026), shown only when the admin has switched it on. Whether this order may be
 * cancelled, and until when, comes from the database; it checks again on submit.
 */
export function CancelOrder({ number, check }: { number: string; check: CancelCheck }) {
  const [state, formAction, pending] = useActionState(cancelMyOrderAction, null);
  const [open, setOpen] = useState(false);
  if (state?.ok) {
    return (
      <div data-order-cancelled className="mt-8">
        <Notice tone="success" title="A rendelést lemondtad">
          Ezeket az étkezéseket nem készítjük el. {state.refund ? "A már kifizetett összeget visszatérítjük; erről külön tájékoztatunk." : ""}
        </Notice>
      </div>
    );
  }
  if (check.code === "kikapcsolva" || check.code === "nincs") return null;
  if (!check.allowed) {
    const why =
      check.code === "hatarido"
        ? `A lemondási határidő lejárt${check.lastDay ? ` (${formatDateShort(check.lastDay)})` : ""}. Ha kérdésed van, keress minket.`
        : check.code === "visszaigazolt"
          ? "A már visszaigazolt rendelés lemondásához keresd ügyfélszolgálatunkat."
          : check.code === "fizetett"
            ? "A már kifizetett rendelés lemondásához keresd ügyfélszolgálatunkat."
            : null;
    return why ? (
      <p className="type-small mt-8 text-muted" data-cancel-unavailable={check.code}>
        {why}
      </p>
    ) : null;
  }
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const d = new FormData(event.currentTarget);
    startTransition(() => formAction(d));
  };
  return (
    <section className="mt-10 border-t border-sand-200 pt-6" data-cancel-order>
      <h2 className="type-title text-ink">Lemondás</h2>
      <p className="type-small mt-1 text-muted">
        {check.lastDay ? `Lemondási határidő: ${formatDateShort(check.lastDay)} ` : ""}A lemondás az egész rendelésre vonatkozik.
      </p>
      {!open ? (
        <Button variant="secondary" size="sm" className="mt-4" onClick={() => setOpen(true)} data-cancel-start>
          Rendelés lemondása
        </Button>
      ) : (
        <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-4" data-cancel-form>
          <input type="hidden" name="number" value={number} />
          <input type="hidden" name="confirm" value="1" />
          <TextArea name="reason" label="Lemondás oka (nem kötelező)" maxLength={300} rows={2} />
          {state && !state.ok && (
            <p role="alert" className="type-small text-danger">
              {state.error}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={pending} haptic="tap" data-cancel-confirm>
              {pending ? "Lemondás…" : "Igen, lemondom a rendelést"}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Mégsem
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
