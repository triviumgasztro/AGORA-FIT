import { Screen } from "@/components/app/Screen";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarClock, ChevronRight, Plus } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { NutritionProgress } from "@/components/meals/Nutrition";
import { WeekCalendar } from "@/components/meals/WeekCalendar";
import { MealList } from "@/components/meals/MealList";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/orders/OrderStatus";
import { PREVIEW_TODAY, currentOrder, customer, orderHistory, savedDeliveryPreferences } from "@/data/customer";
import { DELIVERY_FREQUENCIES, DELIVERY_TIME_SLOTS, DISCOUNTS, PACKAGING_OPTIONS } from "@/data/ordering";
import { currentDiet, dayLabel, getDayPlan } from "@/data/meal-plan";
import { dayNutrition } from "@/lib/nutrition";
import { ORDER_DEADLINE_SHORT } from "@/lib/ordering/rules";
import { formatDateLong, formatDateRange, formatDateShort, formatFt, formatNumber } from "@/lib/format";

export const metadata: Metadata = { title: "Áttekintés" };

function SectionTitle({ title, href, linkLabel }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-sand-200 px-5 py-3.5">
      <h2 className="min-w-0 font-display text-[15px] font-bold text-ink">{title}</h2>
      {href && (
        <Link href={href} className="inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold text-forest-800 hover:underline">
          {linkLabel} <ChevronRight className="size-3.5" aria-hidden />
        </Link>
      )}
    </div>
  );
}

export default function DashboardPage() {
  const today = getDayPlan(PREVIEW_TODAY.day);
  const todayTotals = dayNutrition(today);
  const slot = DELIVERY_TIME_SLOTS.find((s) => s.id === savedDeliveryPreferences.timeSlotId);
  const packaging = PACKAGING_OPTIONS.find((p) => p.id === savedDeliveryPreferences.packaging);
  const frequency = DELIVERY_FREQUENCIES.find((f) => f.id === savedDeliveryPreferences.frequency);
  const discount = DISCOUNTS.find((d) => d.id === currentOrder.discount);
  const activeOrder = orderHistory.find((o) => o.id === currentOrder.id);

  return (
    <Screen className="flex flex-col gap-5">
      <PageHeader
        eyebrow={`${dayLabel(PREVIEW_TODAY.day)}, ${formatDateLong(PREVIEW_TODAY.iso)}`}
        title={`Szia, ${customer.firstName}!`}
        actions={
          <ButtonLink href="/rendeles">
            <Plus className="size-4" aria-hidden /> Új rendelés
          </ButtonLink>
        }
      />

      <WeekCalendar active={PREVIEW_TODAY.day} />

      {/* Phones: the next delivery right under the calendar. */}
      <Card className="flex items-center justify-between gap-4 bg-forest-800 px-4 py-3 text-cream lg:hidden">
        <div>
          <p className="text-[12.5px] text-cream/65">Következő szállítás</p>
          <p className="font-display text-[16px] font-bold">Ma, {currentOrder.nextDelivery.window}</p>
        </div>
        <p className="text-right text-[12.5px] text-cream/75">{currentOrder.nextDelivery.covers}</p>
      </Card>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-5">
          {/* Today's meals */}
          <Card>
            <SectionTitle title={`Mai étkezések · ${formatNumber(todayTotals.kcal)} kcal`} href={`/etrend/${today.day}`} linkLabel="Részletek" />
            <MealList day={today} />
          </Card>

          {/* Recent orders */}
          <Card>
            <SectionTitle title="Legutóbbi rendelések" href="/rendeleseim" linkLabel="Összes" />
            <ul className="divide-y divide-sand-200">
              {orderHistory.slice(0, 3).map((o) => (
                <li key={o.id}>
                  <Link href="/rendeleseim" className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-sand-100/50">
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-semibold text-ink">
                        {o.type === "heti" ? formatDateRange(o.from, o.to) : formatDateShort(o.from)}
                      </p>
                      <p className="text-[12.5px] text-muted tabular">
                        {o.id} · {o.meals} adag
                      </p>
                    </div>
                    <div className="hidden gap-1.5 sm:flex">
                      <OrderStatusBadge status={o.status} />
                      <PaymentStatusBadge status={o.payment} />
                    </div>
                    <span className="w-24 text-right text-[14px] font-semibold text-ink tabular">{formatFt(o.total)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="flex flex-col gap-5">
          {/* Next delivery */}
          <Card className="hidden bg-forest-800 p-5 text-cream lg:block">
            <p className="text-[13px] font-medium text-cream/65">Következő szállítás</p>
            <p className="mt-1 font-display text-xl font-bold">Ma, {currentOrder.nextDelivery.window}</p>
            <p className="mt-0.5 text-[13.5px] text-cream/75">{currentOrder.nextDelivery.covers}</p>
            <p className="mt-4 border-t border-cream/15 pt-3 text-[13px] leading-relaxed text-cream/75">
              {savedDeliveryPreferences.address.postalCode} {savedDeliveryPreferences.address.city},{" "}
              {savedDeliveryPreferences.address.street}
              <br />
              {packaging?.label} · {frequency?.label.toLowerCase()}
            </p>
          </Card>

          {/* Today's nutrition */}
          <Card className="p-5">
            <div className="flex items-baseline justify-between">
              <p className="text-[13px] font-medium text-muted">Mai tápérték</p>
              <p className="text-[12.5px] text-muted">cél: {formatNumber(currentDiet.dailyTarget.kcal)} kcal</p>
            </div>
            <NutritionProgress value={todayTotals} target={currentDiet.dailyTarget} className="mt-4" />
          </Card>

          {/* Current order */}
          <Card className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[13px] font-medium text-muted">Aktuális rendelés</p>
                <p className="mt-1 font-display text-[15px] font-bold text-ink">
                  {formatDateRange(currentOrder.weekFrom, currentOrder.weekTo)}
                </p>
              </div>
              {activeOrder && <PaymentStatusBadge status={activeOrder.payment} />}
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
              <div>
                <dt className="text-muted">Rendelésszám</dt>
                <dd className="font-semibold text-ink tabular">{currentOrder.id}</dd>
              </div>
              <div>
                <dt className="text-muted">Étkezések</dt>
                <dd className="font-semibold text-ink tabular">{currentOrder.mealsCount} adag</dd>
              </div>
              <div>
                <dt className="text-muted">Idősáv</dt>
                <dd className="font-semibold text-ink">{slot?.label}</dd>
              </div>
              <div>
                <dt className="text-muted">Kedvezmény</dt>
                <dd className="font-semibold text-ink">
                  {discount && discount.rate > 0 ? `−${Math.round(discount.rate * 100)}%, előre fizetve` : "Nincs"}
                </dd>
              </div>
            </dl>
            <p className="mt-4 flex items-start gap-2 rounded-md bg-brass-light px-3 py-2.5 text-[12.5px] text-[#6b5120]">
              <CalendarClock className="mt-0.5 size-3.5 shrink-0" strokeWidth={2} aria-hidden />
              <span>
                Rendelési határidő: <strong className="font-semibold">{ORDER_DEADLINE_SHORT}</strong>
              </span>
            </p>
          </Card>

          {/* Active diet */}
          <Card className="p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[13px] font-medium text-muted">Aktív étrend</p>
              <Badge tone="forest">Jóváhagyva</Badge>
            </div>
            <p className="mt-1 text-[14.5px] font-semibold text-ink">{currentDiet.title}</p>
            <p className="mt-0.5 text-[12.5px] text-muted">
              {currentDiet.trainerName} · {formatDateRange(currentDiet.validFrom, currentDiet.validTo)}
            </p>
            <Link
              href="/etrend-feltoltes"
              className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-forest-800 hover:underline"
            >
              Új étrend feltöltése <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </Card>
        </div>
      </div>
    </Screen>
  );
}
