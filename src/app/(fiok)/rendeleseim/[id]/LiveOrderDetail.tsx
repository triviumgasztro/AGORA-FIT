import { Screen, ScreenHeader } from "@/components/app/Screen";
import { ButtonLink } from "@/components/ui/Button";
import { SuccessMark } from "@/components/ui/SuccessMark";
import { SourceTag } from "@/components/order/live/SourceTag";
import { dayLabel, slotLabel } from "@/data/meal-plan";
import { PACKAGING_OPTIONS, RESTAURANT } from "@/data/ordering";
import { dayKeyOf } from "@/lib/ordering/calendar";
import { formatDateRange, formatDateShort, formatFt } from "@/lib/format";
import { FULFILMENT_LABEL, ITEM_STATUS_LABEL, ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL } from "@/lib/order-labels";
import { cn } from "@/lib/cn";
import type { MyOrderDetail } from "@/server/dal/orders";
import { CancelOrder } from "./CancelOrder";

const dateTime = new Intl.DateTimeFormat("hu-HU", { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" });

/** One of the guest's own orders from the database: the confirmation after placing it, and its page later. */
export function LiveOrderDetail({ order, justPlaced }: { order: MyOrderDetail; justPlaced: boolean }) {
  const address = order.address as { postalCode: string; city: string; street: string; note: string } | null;
  const dates = [...new Set(order.items.map((i) => i.date))];
  const rows: [string, string][] = [
    ["Rendelésszám", order.number],
    ["Leadva", dateTime.format(new Date(order.placedAt))],
    ["Állapot", ORDER_STATUS_LABEL[order.status] ?? order.status],
    ["Fizetés", PAYMENT_STATUS_LABEL[order.paymentStatus] ?? order.paymentStatus],
    [
      FULFILMENT_LABEL[order.mode],
      `${order.mode === "kiszallitas" && address ? `${address.postalCode} ${address.city}, ${address.street}` : `${RESTAURANT.name}, ${RESTAURANT.address}`} · ${order.timeSlotLabel}`,
    ],
    ["Csomagolás", PACKAGING_OPTIONS.find((p) => p.id === order.packaging)?.label ?? order.packaging],
  ];
  const totals: [string, string][] = [
    [`Ételek (${order.mealCount} adag)`, formatFt(order.mealsSubtotal)],
    ...(order.packagingTotal > 0 ? [["Csomagolás", formatFt(order.packagingTotal)] as [string, string]] : []),
    [order.mode === "kiszallitas" ? `Kiszállítás (${order.dropCount} alkalom)` : "Személyes átvétel", order.deliveryTotal ? formatFt(order.deliveryTotal) : "Ingyenes"],
    ...order.discounts.map((d) => [`${d.label}${d.kind === "szazalek" ? ` (−${Math.round(d.value * 100)}%)` : ""}`, `−${formatFt(d.amount)}`] as [string, string]),
  ];

  return (
    <Screen className="max-w-3xl">
      <ScreenHeader
        back={{ href: "/rendeleseim", label: "Rendeléseim" }}
        eyebrow={`${order.number} · ${ORDER_STATUS_LABEL[order.status] ?? order.status}`}
        title={order.firstDate === order.lastDate ? formatDateShort(order.firstDate) : formatDateRange(order.firstDate, order.lastDate)}
      />

      {justPlaced && (
        <div role="status" data-confirmation className="animate-rise mb-8 flex gap-3 rounded-[1.25rem] bg-forest-50 px-4 py-4 text-forest-900">
          <SuccessMark className="mt-0.5 size-6" />
          <div className="type-small leading-relaxed">
            <p className="type-body font-semibold">Köszönjük, a rendelésedet rögzítettük.</p>
            <p className="mt-0.5">
              Rendelésszám: <b className="font-semibold">{order.number}</b>. A konyha megkapta a gyártási igényt; az AGORA visszaigazolása után az
              állapotát itt követheted. Fizetés most nem történt: a rendelés „fizetésre vár” állapotban van.
            </p>
          </div>
        </div>
      )}

      <p className="type-display -mt-3 mb-8 text-forest-800 tabular" data-total={order.total}>
        {formatFt(order.total)}
      </p>

      <dl>
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-6 border-b border-sand-200/70 py-3.5 last:border-0">
            <dt className="type-small shrink-0 text-muted">{label}</dt>
            <dd className="type-body text-right text-ink tabular">{value}</dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="items-title" className="mt-10">
        <h2 id="items-title" className="type-title text-ink">
          Étkezések · {order.mealCount} adag
        </h2>
        <ul className="mt-2">
          {dates.map((date) => (
            <li key={date} className="border-b border-sand-200/70 py-3 last:border-0" data-order-day={date}>
              <p className="type-body font-medium text-ink">
                {dayLabel(dayKeyOf(date))}, {formatDateShort(date)}
              </p>
              <ul className="mt-1.5 flex flex-col gap-2">
                {order.items
                  .filter((i) => i.date === date)
                  .map((i) => (
                    <li key={i.slot} className={cn("flex items-start gap-3", i.status !== "aktiv" && "opacity-60")} data-order-item={`${i.date}|${i.slot}`}>
                      <span className="min-w-0 flex-1">
                        <span className="type-small flex flex-wrap items-center gap-2 text-muted">
                          {slotLabel(i.slot)} · {i.quantity} adag <SourceTag source={i.source} />
                          {i.status !== "aktiv" && <span className="font-medium text-[#6b5326]">{ITEM_STATUS_LABEL[i.status] ?? i.status}</span>}
                        </span>
                        <span className="type-body block leading-snug text-ink">{i.name}</span>
                        <span className="type-small block text-muted">{i.portion}</span>
                      </span>
                      <span className="type-small shrink-0 pt-0.5 text-ink-soft tabular">{formatFt(i.unitPrice * i.quantity)}</span>
                    </li>
                  ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>

      <dl className="type-body mt-6 border-t border-sand-200 pt-3">
        {totals.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 py-[7px]">
            <dt className="text-ink-soft">{label}</dt>
            <dd className={cn("shrink-0 font-medium tabular", value.startsWith("−") ? "text-brass-ink" : "text-ink")}>{value}</dd>
          </div>
        ))}
        <div className="mt-2 flex items-baseline justify-between gap-4 border-t border-sand-200 pt-3">
          <dt className="font-medium text-ink">Végösszeg</dt>
          <dd className="type-title whitespace-nowrap text-forest-800 tabular">{formatFt(order.total)}</dd>
        </div>
      </dl>
      <p className="type-small mt-2 text-muted">Bruttó árak, a rendelés pillanatában érvényes árazás szerint rögzítve.</p>

      <CancelOrder number={order.number} check={order.cancel} />

      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink href="/rendeleseim" variant="secondary">
          Összes rendelésem
        </ButtonLink>
        <ButtonLink href="/rendeles" variant="ghost">
          Új rendelés
        </ButtonLink>
      </div>
    </Screen>
  );
}
