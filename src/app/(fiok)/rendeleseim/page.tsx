import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Plus } from "lucide-react";
import { Screen, ScreenHeader, SectionTitle } from "@/components/app/Screen";
import { ButtonLink } from "@/components/ui/Button";
import { OrderStatusLabel, PaymentStatusLabel, orderPeriod } from "@/components/orders/OrderStatus";
import { orderHistory, type PastOrder } from "@/data/customer";
import { formatFt } from "@/lib/format";

export const metadata: Metadata = { title: "Rendeléseim" };

function OrderRow({ o }: { o: PastOrder }) {
  return (
    <li className="border-b border-sand-200 last:border-0">
      <Link
        href={`/rendeleseim/${o.id}`}
        transitionTypes={["nav-forward"]}
        className="press flex items-center gap-4 py-4 lg:-mx-3 lg:rounded-[var(--radius-control)] lg:px-3 lg:hover:bg-white/70"
      >
        <div className="min-w-0 flex-1">
          <p className="text-[15.5px] font-medium text-ink">{orderPeriod(o)}</p>
          <p className="mt-0.5 text-[13px] text-muted">
            {o.type === "heti" ? "Heti" : "Napi"} · {o.meals} adag · {o.mode === "kiszallitas" ? "kiszállítás" : "személyes átvétel"}
          </p>
          <div className="mt-1.5 flex items-center gap-3">
            <OrderStatusLabel status={o.status} />
            {o.payment !== "fizetve" && <PaymentStatusLabel status={o.payment} />}
          </div>
        </div>
        <p className="shrink-0 font-display text-[15.5px] font-bold text-ink tabular">{formatFt(o.total)}</p>
        <ChevronRight className="size-4 shrink-0 text-sand-300" aria-hidden />
      </Link>
    </li>
  );
}

export default function OrdersPage() {
  const active = orderHistory.filter((o) => o.status === "folyamatban");
  const past = orderHistory.filter((o) => o.status !== "folyamatban");

  return (
    <Screen className="max-w-3xl">
      <ScreenHeader
        eyebrow={`${orderHistory.length} rendelés`}
        title="Rendeléseim"
        action={
          <ButtonLink href="/rendeles" size="sm" className="hidden sm:inline-flex">
            <Plus className="size-4" aria-hidden /> Új rendelés
          </ButtonLink>
        }
      />

      {active.length > 0 && (
        <section className="mb-10">
          <SectionTitle title="Folyamatban" />
          <ul>
            {active.map((o) => (
              <OrderRow key={o.id} o={o} />
            ))}
          </ul>
        </section>
      )}

      <section>
        <SectionTitle title="Korábbi rendelések" />
        {past.length > 0 ? (
          <ul>
            {past.map((o) => (
              <OrderRow key={o.id} o={o} />
            ))}
          </ul>
        ) : (
          <p className="text-[14px] text-muted">Még nincs korábbi rendelésed.</p>
        )}
      </section>

      <ButtonLink href="/rendeles" className="mt-8 w-full sm:hidden">
        <Plus className="size-4" aria-hidden /> Új rendelés
      </ButtonLink>

      <p className="mt-8 text-[12.5px] text-muted">
        Mintaadatok. A valódi rendelések és fizetési állapotok az adatbázis és a fizetési szolgáltató bekötése után
        jelennek meg itt.
      </p>
    </Screen>
  );
}
