import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Check, ChevronRight, Plus, Star } from "lucide-react";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { ButtonLink } from "@/components/ui/Button";
import { PaymentStatusLabel, StatusPill, displayStatus, orderPeriod } from "@/components/orders/OrderStatus";
import { orderHistory, savedDeliveryPreferences, type PastOrder } from "@/data/customer";
import { DELIVERY_TIME_SLOTS, PICKUP_TIME_SLOTS } from "@/data/ordering";
import { dayLabel } from "@/data/meal-plan";
import { addDays, dayKeyOf, todayIso } from "@/lib/ordering/calendar";
import { formatDateShort, formatFt } from "@/lib/format";
import { cn } from "@/lib/cn";
import { liveCustomer } from "@/server/auth/session";
import { getMyDeliveryProfile, listMyOrders } from "@/server/dal/customer";

export const metadata: Metadata = { title: "Rendeléseim" };

const TRACK = ["Feldolgozás alatt", "Elkészült", "Kiszállítva"] as const;

function requestTime() {
  return Date.now();
}

/** The next delivery of the running order and where it stands: Feldolgozás alatt → Elkészült → Kiszállítva. */
function NextDelivery({ order, today, timeSlotId }: { order: PastOrder; today: string; timeSlotId?: string }) {
  const tomorrow = addDays(today, 1);
  const next = tomorrow < order.from ? order.from : tomorrow <= order.to ? tomorrow : null;
  const slots = order.mode === "kiszallitas" ? DELIVERY_TIME_SLOTS : PICKUP_TIME_SLOTS;
  const window = slots.find((s) => s.id === timeSlotId)?.label;
  // The sample data has no per-delivery state yet: a running order counts as "Feldolgozás alatt".
  const stage = 0;
  const perDay = order.type === "heti" ? Math.round(order.meals / 7) : order.meals;

  return (
    <section aria-labelledby="next-title" className="surface animate-rise p-5 lg:p-6">
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow">{order.mode === "kiszallitas" ? "Következő kiszállítás" : "Következő átvétel"}</p>
        <StatusPill status={displayStatus(order.status)} />
      </div>
      <h2 id="next-title" className="type-title mt-1 text-ink">
        {next ? `${dayLabel(dayKeyOf(next))}, ${formatDateShort(next)}` : orderPeriod(order)}
      </h2>
      <p className="type-small mt-0.5 text-muted">
        {perDay} étkezés{window ? ` · ${window}` : ""}
      </p>

      <ol className="relative mt-6 grid grid-cols-3" aria-label="A kiszállítás állapota">
        <span aria-hidden className="absolute left-[16.6%] right-[16.6%] top-[13px] h-0.5 rounded-full bg-sand-200" />
        <span
          aria-hidden
          className="absolute left-[16.6%] top-[13px] h-0.5 origin-left animate-[bar-fill_700ms_var(--ease-out-soft)_200ms_both] rounded-full bg-forest-800"
          style={{ width: `${(stage / 2) * 66.8}%` }}
        />
        {TRACK.map((label, i) => {
          const done = i < stage;
          const current = i === stage;
          return (
            <li
              key={label}
              aria-current={current ? "step" : undefined}
              className="relative z-[1] flex flex-col items-center gap-2 text-center"
            >
              <span
                className={cn(
                  "flex size-7 items-center justify-center rounded-full",
                  done && "bg-forest-800 text-cream",
                  current && "bg-cream shadow-[inset_0_0_0_2px_var(--color-forest-800)]",
                  !done && !current && "bg-white shadow-[inset_0_0_0_2px_var(--color-sand-200)]",
                )}
              >
                {done && <Check className="size-3.5" strokeWidth={2.4} aria-hidden />}
                {current && <span aria-hidden className="size-2.5 animate-pulse-soft rounded-full bg-forest-800" />}
              </span>
              <span className={cn("type-small max-w-[7rem] leading-tight", current ? "font-medium text-ink" : done ? "text-ink-soft" : "text-muted")}>
                {label}
              </span>
            </li>
          );
        })}
      </ol>

      {/* Where the rating will live. It works once orders are stored – nothing is sent from here yet. */}
      <div className="mt-5 flex items-center justify-between gap-4 border-t border-sand-200 pt-4">
        <div className="min-w-0">
          <p className="type-body font-medium text-ink">Hogy ízlett?</p>
          <p className="type-small text-muted">Értékelés – hamarosan</p>
        </div>
        <div aria-hidden className="flex gap-1.5 text-sand-300">
          {[0, 1, 2, 3, 4].map((i) => (
            <Star key={i} className="size-[22px]" strokeWidth={1.4} />
          ))}
        </div>
      </div>
    </section>
  );
}

function OrderRow({ o }: { o: PastOrder }) {
  return (
    <li className="border-b border-sand-200/70 last:border-0">
      <Link
        href={`/rendeleseim/${o.id}`}
        transitionTypes={["nav-forward"]}
        className="press flex items-center gap-4 py-4 lg:-mx-3 lg:rounded-[1.25rem] lg:px-3 lg:hover:bg-white/70"
      >
        <div className="min-w-0 flex-1">
          <p className="type-body font-medium text-ink">
            <span className="sm:hidden">{orderPeriod(o, true)}</span>
            <span className="hidden sm:inline">{orderPeriod(o)}</span>
          </p>
          <p className="type-small mt-0.5 text-muted">
            {o.type === "heti" ? "Heti" : "Napi"} · {o.meals} adag · {o.mode === "kiszallitas" ? "kiszállítás" : "személyes átvétel"}
            {o.payment !== "fizetve" && (
              <>
                {" · "}
                <PaymentStatusLabel status={o.payment} />
              </>
            )}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <p className="type-small font-medium text-ink tabular">{formatFt(o.total)}</p>
          <StatusPill status={displayStatus(o.status)} />
        </div>
        <ChevronRight className="size-4 shrink-0 text-sand-300" aria-hidden />
      </Link>
    </li>
  );
}

export default async function OrdersPage() {
  // Per request: the next delivery follows the clock.
  await connection();
  const today = todayIso(requestTime());
  const live = await liveCustomer();
  const [orders, prefs] = live
    ? await Promise.all([listMyOrders(live.db, live.user), getMyDeliveryProfile(live.db, live.user)])
    : [orderHistory, savedDeliveryPreferences];
  const running = orders.find((o) => o.status === "folyamatban" && o.to >= today);

  return (
    <Screen className="max-w-3xl">
      <ScreenHeader
        eyebrow={`${orders.length} rendelés`}
        title="Rendeléseim"
        action={
          <ButtonLink href="/rendeles" size="sm" className="hidden sm:inline-flex">
            <Plus className="size-4" aria-hidden /> Új rendelés
          </ButtonLink>
        }
      />

      {running && <NextDelivery order={running} today={today} timeSlotId={prefs?.timeSlotId} />}

      <section aria-labelledby="history-title" className={cn("animate-rise [animation-delay:120ms]", running && "mt-9")}>
        <h2 id="history-title" className="eyebrow">
          Előzmények
        </h2>
        {orders.length > 0 ? (
          <ul className="mt-1">
            {orders.map((o) => (
              <OrderRow key={o.id} o={o} />
            ))}
          </ul>
        ) : (
          <p className="type-body mt-3 text-muted">Még nincs rendelésed.</p>
        )}
      </section>

      <ButtonLink href="/rendeles" className="mt-8 w-full sm:hidden">
        <Plus className="size-4" aria-hidden /> Új rendelés
      </ButtonLink>

      <p className="type-small mt-8 text-muted">
        {live
          ? "A rendelések az adatbázisból jönnek. Az online fizetés és az értékelés a fizetési szolgáltató bekötése után jelenik meg itt."
          : "Mintaadatok. A valódi rendelések, a kiszállításonkénti állapot és az értékelés az adatbázis és a fizetési szolgáltató bekötése után jelennek meg itt."}
      </p>
    </Screen>
  );
}
