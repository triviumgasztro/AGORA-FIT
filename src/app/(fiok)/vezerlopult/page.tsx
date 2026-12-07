import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarClock, FileCheck2, MapPin, Package, Truck } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { NutritionProgress } from "@/components/meals/Nutrition";
import { MealImage } from "@/components/meals/MealImage";
import {
  PREVIEW_TODAY,
  currentOrder,
  customer,
  savedDeliveryPreferences,
} from "@/data/customer";
import { DELIVERY_FREQUENCIES, DELIVERY_TIME_SLOTS, DISCOUNTS, PACKAGING_OPTIONS } from "@/data/ordering";
import { MEAL_SLOTS, currentDiet, dayLabel, getDayPlan } from "@/data/meal-plan";
import { dayNutrition, mealNutrition } from "@/lib/nutrition";
import { ORDER_DEADLINE_SHORT } from "@/lib/ordering/rules";
import { formatDateLong, formatDateRange, formatNumber } from "@/lib/format";

export const metadata: Metadata = { title: "Áttekintés" };

export default function DashboardPage() {
  const today = getDayPlan(PREVIEW_TODAY.day);
  const todayTotals = dayNutrition(today);
  const slot = DELIVERY_TIME_SLOTS.find((s) => s.id === savedDeliveryPreferences.timeSlotId);
  const packaging = PACKAGING_OPTIONS.find((p) => p.id === savedDeliveryPreferences.packaging);
  const frequency = DELIVERY_FREQUENCIES.find((f) => f.id === savedDeliveryPreferences.frequency);
  const discount = DISCOUNTS.find((d) => d.id === currentOrder.discount);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={`${dayLabel(PREVIEW_TODAY.day)}, ${formatDateLong(PREVIEW_TODAY.iso)}`}
        title={`Jó reggelt, ${customer.firstName}!`}
        description="Itt látod a mai étkezéseidet, a következő szállítást és a heti rendelésed állapotát."
        actions={
          <>
            <ButtonLink href="/etrend" variant="secondary">
              Heti étrend
            </ButtonLink>
            <ButtonLink href="/rendeles">
              Következő hét rendelése <ArrowRight className="size-4" aria-hidden />
            </ButtonLink>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {/* Next delivery */}
        <Card className="flex flex-col bg-forest-800 p-6 text-cream md:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between">
            <p className="eyebrow text-cream/60">Következő szállítás</p>
            <Truck className="size-5 text-cream/70" strokeWidth={1.5} aria-hidden />
          </div>
          <p className="mt-5 font-serif text-[2.6rem] font-semibold leading-none">
            Ma, {currentOrder.nextDelivery.window}
          </p>
          <p className="mb-6 mt-3 text-[15px] text-cream/75">{currentOrder.nextDelivery.covers}</p>
          <div className="mt-auto flex flex-col gap-2.5 border-t border-cream/15 pt-5 text-[13.5px] text-cream/80">
            <p className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
              {savedDeliveryPreferences.address.postalCode} {savedDeliveryPreferences.address.city},{" "}
              {savedDeliveryPreferences.address.street}
            </p>
            <p className="flex items-center gap-2.5">
              <Package className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
              {packaging?.label} · {frequency?.label.toLowerCase()}
            </p>
          </div>
        </Card>

        {/* Today's nutrition */}
        <Card className="p-6">
          <CardHeader eyebrow="Mai tápérték" title={`${formatNumber(todayTotals.kcal)} kcal`} />
          <p className="mt-1 text-[13px] text-muted">A napi cél az edződ előírása szerint.</p>
          <NutritionProgress value={todayTotals} target={currentDiet.dailyTarget} className="mt-6" />
        </Card>

        {/* Weekly order */}
        <Card className="flex flex-col p-6">
          <CardHeader
            eyebrow="Heti rendelés"
            title={formatDateRange(currentOrder.weekFrom, currentOrder.weekTo)}
            action={<Badge tone="forest">{currentOrder.status}</Badge>}
          />
          <dl className="mt-6 grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-muted">Rendelésszám</dt>
              <dd className="mt-0.5 font-semibold text-ink tabular">{currentOrder.id}</dd>
            </div>
            <div>
              <dt className="text-muted">Étkezések</dt>
              <dd className="mt-0.5 font-semibold text-ink tabular">{currentOrder.mealsCount} adag</dd>
            </div>
            <div>
              <dt className="text-muted">Idősáv</dt>
              <dd className="mt-0.5 font-semibold text-ink">{slot?.label}</dd>
            </div>
            <div>
              <dt className="text-muted">Kedvezmény</dt>
              <dd className="mt-0.5 font-semibold text-ink">
                {discount && discount.rate > 0 ? `${discount.label}, −${Math.round(discount.rate * 100)}%` : "Nincs"}
              </dd>
            </div>
          </dl>
          <div className="mt-auto flex items-start gap-2.5 rounded-xl bg-brass-light px-3.5 py-3 text-[13px] text-[#6b5120]">
            <CalendarClock className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden />
            <span>
              Rendelési határidő: <strong className="font-semibold">{ORDER_DEADLINE_SHORT}</strong>
            </span>
          </div>
        </Card>
      </div>

      {/* Today's meals */}
      <section>
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="eyebrow text-forest-700">Mai étkezések</p>
            <h2 className="mt-1 font-serif text-3xl font-semibold text-ink">{dayLabel(today.day)}i menü</h2>
          </div>
          <Link
            href={`/etrend/${today.day}`}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-800 underline-offset-4 hover:underline"
          >
            Részletek és mennyiségek <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
        <ol className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
          {MEAL_SLOTS.map((s) => {
            const meal = today.meals.find((m) => m.slot === s.id);
            if (!meal) return null;
            return (
              <li key={s.id}>
                <Link
                  href={`/etrend/${today.day}`}
                  className="group flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] border border-sand-200 bg-paper transition-colors hover:border-forest-800/40"
                >
                  <MealImage src={meal.image} alt={meal.name} slot={meal.slot} className="aspect-[4/3]" sizes="(min-width: 1280px) 240px, 50vw" />
                  <div className="flex flex-1 flex-col p-4">
                    <p className="eyebrow text-forest-700">
                      {s.label} · {s.time}
                    </p>
                    <h3 className="mt-1.5 text-[15px] font-semibold leading-snug text-ink">{meal.name}</h3>
                    <p className="mt-auto pt-3 text-[13px] text-muted tabular">
                      {formatNumber(mealNutrition(meal).kcal)} kcal · {formatNumber(mealNutrition(meal).protein)} g fehérje
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Active diet */}
      <Card className="flex flex-col gap-6 p-6 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-forest-50 text-forest-800">
            <FileCheck2 className="size-5.5" strokeWidth={1.5} aria-hidden />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-ink">{currentDiet.title}</h2>
              <Badge tone="forest">Jóváhagyva</Badge>
            </div>
            <p className="mt-1 text-sm text-muted">
              {currentDiet.trainerTitle}: {currentDiet.trainerName} · Érvényes:{" "}
              {formatDateRange(currentDiet.validFrom, currentDiet.validTo)}
            </p>
          </div>
        </div>
        <ButtonLink href="/etrend-feltoltes" variant="secondary">
          Új étrend feltöltése
        </ButtonLink>
      </Card>
    </div>
  );
}
