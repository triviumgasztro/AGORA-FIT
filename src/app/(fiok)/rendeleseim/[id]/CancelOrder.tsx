"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { cancelMyOrderAction, cancelMyOrderDayAction } from "@/app/actions/orders";
import { formatDateShort } from "@/lib/format";
import type { CancelCheck, CancelDay } from "@/server/dal/orders";

/**
 * "2026. 12. 29. 12:00-ig" – the guest's deadline from the database's local, exclusive deadline ("YYYY-MM-DDTHH:MM").
 * Without a time of day the deadline is the next midnight: shown as the end of the day before.
 */
export function deadlineText(deadline: string | null | undefined, cutoff: string | null | undefined): string | null {
  if (!deadline) return null;
  const day = deadline.slice(0, 10);
  if (cutoff) return `${formatDateShort(day)} ${deadline.slice(11, 16)}-ig`;
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return `${formatDateShort(d.toISOString().slice(0, 10))} végéig`;
}

/**
 * The guest's own cancellation (0026, 0031), as the admin's rule allows: the whole order, and – if day cancellation
 * is switched on – single days, each until its own deadline (the approved rule: the day before, 12:00). Whether and
 * until when comes from the database; it checks again on submit.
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
  const until = deadlineText(check.deadline, check.cutoff);
  const days = check.partial ? (check.days ?? []) : [];
  const dayList = days.some((d) => d.allowed) ? <CancelDays number={number} days={days} cutoff={check.cutoff ?? null} /> : null;
  if (!check.allowed) {
    const why =
      check.code === "hatarido"
        ? `A teljes rendelés lemondási határideje lejárt${until ? ` (${until})` : ""}. Ha kérdésed van, keress minket.`
        : check.code === "visszaigazolt"
          ? "A már visszaigazolt rendelés lemondásához keresd ügyfélszolgálatunkat."
          : check.code === "fizetett"
            ? "A már kifizetett rendelés lemondásához keresd ügyfélszolgálatunkat."
            : null;
    return (
      <>
        {why && (
          <p className="type-small mt-8 text-muted" data-cancel-unavailable={check.code}>
            {why}
          </p>
        )}
        {dayList}
      </>
    );
  }
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const d = new FormData(event.currentTarget);
    startTransition(() => formAction(d));
  };
  return (
    <>
      <section className="mt-10 border-t border-sand-200 pt-6" data-cancel-order data-cancel-deadline={check.deadline ?? ""}>
        <h2 className="type-title text-ink">Lemondás</h2>
        <p className="type-small mt-1 text-muted">
          {until ? `A teljes rendelést ${until} mondhatod le. ` : ""}Utána csak ügyfélszolgálatunk módosíthat. A visszatérítést munkatársunk
          intézi.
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
      {dayList}
    </>
  );
}

/** Single days, each with its own deadline (0031). Shown only when the admin allows day cancellation. */
function CancelDays({ number, days, cutoff }: { number: string; days: CancelDay[]; cutoff: string | null }) {
  const [state, formAction, pending] = useActionState(cancelMyOrderDayAction, null);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const d = new FormData(event.currentTarget);
    startTransition(() => formAction(d));
  };
  return (
    <section className="mt-8 border-t border-sand-200 pt-6" data-cancel-days>
      <h2 className="type-title text-ink">Egy-egy nap lemondása</h2>
      <p className="type-small mt-1 text-muted">Minden napot az előző nap határidejéig mondhatsz le. A rendelés többi napja változatlan marad.</p>
      {state?.ok && (
        <div className="mt-4" data-day-cancelled={state.day}>
          <Notice tone="success" title={`${formatDateShort(state.day)} lemondva`}>
            {state.orderCancelled ? "A rendelésednek nem maradt más étkezése, így a rendelés is lemondásra került. " : "A többi nap változatlan. "}
            {state.paid ? "A már kifizetett összeg visszatérítéséről külön tájékoztatunk." : ""}
          </Notice>
        </div>
      )}
      <ul className="mt-3 flex flex-col">
        {days.map((d) => (
          <li key={d.date} className="border-b border-sand-200/70 py-3 last:border-0" data-cancel-day={d.date} data-cancel-day-allowed={d.allowed ? "1" : "0"}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="type-body text-ink">
                {formatDateShort(d.date)}
                <span className="type-small block text-muted">
                  {d.allowed
                    ? `Lemondható ${deadlineText(d.deadline, cutoff) ?? ""}`
                    : d.code === "hatarido"
                      ? "A határidő lejárt"
                      : "Nem mondható le"}
                </span>
              </span>
              {d.allowed && openDay !== d.date && (
                <Button variant="secondary" size="sm" onClick={() => setOpenDay(d.date)} data-cancel-day-start>
                  Nap lemondása
                </Button>
              )}
            </div>
            {d.allowed && openDay === d.date && (
              <form onSubmit={onSubmit} className="mt-3 flex flex-col gap-3" data-cancel-day-form>
                <input type="hidden" name="number" value={number} />
                <input type="hidden" name="day" value={d.date} />
                <input type="hidden" name="confirm" value="1" />
                <TextArea name="reason" label="Lemondás oka (nem kötelező)" maxLength={300} rows={2} />
                {state && !state.ok && state.day === d.date && (
                  <p role="alert" className="type-small text-danger">
                    {state.error}
                  </p>
                )}
                <div className="flex flex-wrap gap-3">
                  <Button type="submit" disabled={pending} haptic="tap" data-cancel-day-confirm>
                    {pending ? "Lemondás…" : "Igen, lemondom ezt a napot"}
                  </Button>
                  <Button variant="ghost" onClick={() => setOpenDay(null)} disabled={pending}>
                    Mégsem
                  </Button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
