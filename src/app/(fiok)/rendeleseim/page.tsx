import { Screen } from "@/components/app/Screen";
import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { ButtonLink } from "@/components/ui/Button";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/orders/OrderStatus";
import { orderHistory } from "@/data/customer";
import { DISCOUNTS } from "@/data/ordering";
import { formatDateRange, formatDateShort, formatFt } from "@/lib/format";

export const metadata: Metadata = { title: "Rendeléseim" };

export default function OrdersPage() {
  const paidTotal = orderHistory.filter((o) => o.payment === "fizetve").reduce((sum, o) => sum + o.total, 0);
  const period = (o: (typeof orderHistory)[number]) =>
    o.type === "heti" ? formatDateRange(o.from, o.to) : formatDateShort(o.from);
  const discountLabel = (id: string) => {
    const d = DISCOUNTS.find((x) => x.id === id);
    return d && d.rate > 0 ? d.label : "—";
  };

  return (
    <Screen className="flex flex-col gap-5">
      <PageHeader
        eyebrow={`${orderHistory.length} rendelés · ${formatFt(paidTotal)} kifizetve`}
        title="Rendeléseim"
        actions={
          <ButtonLink href="/rendeles">
            <Plus className="size-4" aria-hidden /> Új rendelés
          </ButtonLink>
        }
      />

      {/* Desktop: table */}
      <Card className="hidden overflow-hidden md:block">
        <table className="w-full text-[14px]">
          <caption className="sr-only">Korábbi rendelések és fizetési állapotuk</caption>
          <thead className="border-b border-sand-200 bg-sand-100/50 text-left text-[12.5px] text-muted">
            <tr>
              <th scope="col" className="px-5 py-2.5 font-medium">Rendelés</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Időszak</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Átvétel</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Kedvezmény</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Állapot</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Fizetés</th>
              <th scope="col" className="px-5 py-2.5 text-right font-medium">Összeg</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-sand-200">
            {orderHistory.map((o) => (
              <tr key={o.id} className="align-top">
                <td className="px-5 py-3">
                  <p className="font-semibold text-ink tabular">{o.id}</p>
                  <p className="whitespace-nowrap text-[12.5px] text-muted">Leadva: {formatDateShort(o.placedAt)}</p>
                </td>
                <td className="px-3 py-3">
                  <p className="text-ink">{period(o)}</p>
                  <p className="text-[12.5px] text-muted">
                    {o.type === "heti" ? "Heti" : "Napi"} · {o.meals} adag
                  </p>
                </td>
                <td className="px-3 py-3 text-ink-soft">{o.mode === "kiszallitas" ? "Kiszállítás" : "Személyes átvétel"}</td>
                <td className="px-3 py-3 text-ink-soft">{discountLabel(o.discount)}</td>
                <td className="px-3 py-3">
                  <OrderStatusBadge status={o.status} />
                </td>
                <td className="px-3 py-3">
                  <PaymentStatusBadge status={o.payment} />
                  <p className="mt-1 text-[12px] text-muted">{o.paymentMethod}</p>
                </td>
                <td className="whitespace-nowrap px-5 py-3 text-right font-semibold text-ink tabular">{formatFt(o.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {/* Mobile: list */}
      <ul className="flex flex-col gap-3 md:hidden">
        {orderHistory.map((o) => (
          <li key={o.id}>
            <Card className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[15px] font-semibold text-ink">{period(o)}</p>
                  <p className="text-[12.5px] text-muted tabular">
                    {o.id} · {o.type === "heti" ? "heti" : "napi"} · {o.meals} adag
                  </p>
                </div>
                <p className="font-semibold text-ink tabular">{formatFt(o.total)}</p>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <OrderStatusBadge status={o.status} />
                <PaymentStatusBadge status={o.payment} />
                <span className="text-[12px] text-muted">· {o.paymentMethod}</span>
              </div>
            </Card>
          </li>
        ))}
      </ul>

      <p className="text-[12.5px] text-muted">
        Mintaadatok. A valódi rendelések és fizetési állapotok az adatbázis és a fizetési szolgáltató bekötése után
        jelennek meg itt.
      </p>
    </Screen>
  );
}
