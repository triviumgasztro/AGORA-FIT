import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { ButtonLink } from "@/components/ui/Button";
import { DISPLAY_STATUS, PAYMENT_STATUS, OrderStatusLabel, displayStatus, orderPeriod } from "@/components/orders/OrderStatus";
import { orderHistory } from "@/data/customer";
import { DISCOUNTS, RESTAURANT } from "@/data/ordering";
import { formatDateShort, formatFt } from "@/lib/format";
import { liveCustomer } from "@/server/auth/session";
import { getMyOrderDetail } from "@/server/dal/orders";
import { LiveOrderDetail } from "./LiveOrderDetail";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: `Rendelés ${id}` };
}

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const live = await liveCustomer();
  if (live) {
    // Only the signed-in customer's own order: another customer's number is simply "not found".
    const detail = await getMyOrderDetail(live.db, live.user, decodeURIComponent(id));
    if (!detail) notFound();
    return <LiveOrderDetail order={detail} justPlaced={(await searchParams).leadva === "1"} />;
  }
  const order = orderHistory.find((o) => o.id === id);
  if (!order) notFound();

  const discount = DISCOUNTS.find((d) => d.id === order.discount);
  const rows: [string, string][] = [
    ["Rendelésszám", order.id],
    ["Leadva", formatDateShort(order.placedAt)],
    ["Típus", `${order.type === "heti" ? "Heti" : "Napi"} rendelés · ${order.meals} adag`],
    [
      order.mode === "kiszallitas" ? "Kiszállítás" : "Személyes átvétel",
      order.mode === "kiszallitas" ? "A rendeléskor megadott címre" : `${RESTAURANT.name}, ${RESTAURANT.address}`,
    ],
    ["Kedvezmény", discount && discount.rate > 0 ? `${discount.label} (−${Math.round(discount.rate * 100)}%)` : "Nincs"],
    ["Állapot", DISPLAY_STATUS[displayStatus(order.status)]],
    ["Fizetés", `${PAYMENT_STATUS[order.payment]} · ${order.paymentMethod}`],
  ];

  return (
    <Screen className="max-w-3xl">
      <ScreenHeader back={{ href: "/rendeleseim", label: "Rendeléseim" }} eyebrow={<OrderStatusLabel status={order.status} />} title={orderPeriod(order)} />

      <p className="type-display -mt-3 mb-8 text-forest-800 tabular">{formatFt(order.total)}</p>

      <dl>
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-6 border-b border-sand-200/70 py-3.5 last:border-0">
            <dt className="type-small shrink-0 text-muted">{label}</dt>
            <dd className="type-body text-right text-ink tabular">{value}</dd>
          </div>
        ))}
      </dl>

      {order.status === "folyamatban" && (
        <ButtonLink href="/etrend" variant="secondary" className="mt-8 w-full sm:w-auto">
          Az étkezések a Hét nézetben
        </ButtonLink>
      )}

      <p className="type-small mt-8 text-muted">
        Mintaadat. A rendelés tételei, a kiszállítások és az értékelés az adatbázis bekötése után jelennek meg itt.
      </p>
    </Screen>
  );
}
