"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Lock } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ChoiceCard } from "@/components/ui/ChoiceCard";
import { Notice } from "@/components/ui/Notice";
import { Stepper } from "@/components/ui/Stepper";
import { DAYS, MEAL_SLOTS, currentDiet, dayLabel, slotLabel } from "@/data/meal-plan";
import {
  DELIVERY_FREQUENCIES,
  DELIVERY_TIME_SLOTS,
  DISCOUNTS,
  MEAL_PRICES,
  ORDERABLE_WEEKS,
  PACKAGING_OPTIONS,
  PICKUP_TIME_SLOTS,
  RESTAURANT,
} from "@/data/ordering";
import { savedDeliveryPreferences } from "@/data/customer";
import type { DayKey, DeliveryPreferences, DiscountId, MealSlot } from "@/lib/types";
import { quoteOrder } from "@/lib/pricing";
import { formatDateRange, formatFt } from "@/lib/format";
import { cn } from "@/lib/cn";
import { DeliveryPreferencesForm, validateDeliveryPreferences } from "./DeliveryPreferencesForm";
import { DiscountSelector } from "./DiscountSelector";
import { OrderSummary } from "./OrderSummary";

const STEPS = ["Hét és étkezések", "Átvétel", "Kedvezmény", "Összesítés"];
const TRAINER_CODE_RE = /^[A-Z0-9-]{4,20}$/;

function StepTitle({ index, title, description }: { index: number; title: string; description: string }) {
  return (
    <div className="mb-8">
      <p className="eyebrow text-forest-700">
        {index + 1}. lépés / {STEPS.length}
      </p>
      <h2 className="mt-1.5 font-serif text-[2rem] font-semibold leading-tight text-ink">{title}</h2>
      <p className="mt-1.5 text-[15px] text-muted">{description}</p>
    </div>
  );
}

export function OrderFlow() {
  const topRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);

  const [weekId, setWeekId] = useState(ORDERABLE_WEEKS[0].id);
  const [days, setDays] = useState<DayKey[]>(DAYS.map((d) => d.id));
  const [slots, setSlots] = useState<MealSlot[]>(MEAL_SLOTS.map((s) => s.id));
  const [delivery, setDelivery] = useState<DeliveryPreferences>(savedDeliveryPreferences);
  const [discount, setDiscount] = useState<DiscountId>("elore_fizetett");
  const [trainerCode, setTrainerCode] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const week = ORDERABLE_WEEKS.find((w) => w.id === weekId)!;
  const quote = useMemo(
    () =>
      quoteOrder({
        days,
        slots,
        mode: delivery.mode,
        frequency: delivery.frequency,
        packaging: delivery.packaging,
        discount,
      }),
    [days, slots, delivery, discount],
  );

  const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

  function goTo(next: number) {
    setStep(next);
    setErrors({});
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function validateStep(index: number): Record<string, string> {
    if (index === 0) {
      const e: Record<string, string> = {};
      if (days.length === 0) e.days = "Válassz ki legalább egy napot.";
      if (slots.length === 0) e.slots = "Válassz ki legalább egy étkezést.";
      return e;
    }
    if (index === 1) return validateDeliveryPreferences(delivery) as Record<string, string>;
    if (index === 2 && discount === "edzoi_ajanlas" && !TRAINER_CODE_RE.test(trainerCode)) {
      return { trainerCode: "Adj meg egy érvényes ajánlói kódot (4–20 karakter: betű, szám, kötőjel)." };
    }
    return {};
  }

  function next() {
    const e = validateStep(step);
    setErrors(e);
    if (Object.keys(e).length === 0) goTo(step + 1);
  }

  const orderedDays = DAYS.filter((d) => days.includes(d.id));
  const orderedSlots = MEAL_SLOTS.filter((s) => slots.includes(s.id));
  const timeSlot = [...DELIVERY_TIME_SLOTS, ...PICKUP_TIME_SLOTS].find((s) => s.id === delivery.timeSlotId);
  const weekLabel = `${week.label} · ${formatDateRange(week.from, week.to)}`;

  return (
    <div ref={topRef} className="scroll-mt-24 flex flex-col gap-8">
      <Stepper steps={STEPS} current={step} onSelect={goTo} />

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="rounded-[var(--radius-card)] border border-sand-200 bg-paper p-5 sm:p-8">
          {step === 0 && (
            <>
              <StepTitle
                index={0}
                title="Hét és étkezések"
                description="Válaszd ki a hetet, a napokat és az étkezéseket. Az ételek és mennyiségek az edződ étrendjéből jönnek."
              />
              <div className="flex flex-col gap-10">
                <fieldset>
                  <legend className="text-[17px] font-semibold text-ink">Melyik hétre rendelsz?</legend>
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    {ORDERABLE_WEEKS.map((w) => (
                      <ChoiceCard
                        key={w.id}
                        name="week"
                        value={w.id}
                        checked={weekId === w.id}
                        onChange={() => setWeekId(w.id)}
                        title={w.label}
                        description={formatDateRange(w.from, w.to)}
                      />
                    ))}
                  </div>
                </fieldset>

                <fieldset>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <legend className="text-[17px] font-semibold text-ink">Napok</legend>
                    <div className="flex gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setDays(DAYS.slice(0, 5).map((d) => d.id))}>
                        Hétköznapok
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setDays(DAYS.map((d) => d.id))}>
                        Teljes hét
                      </Button>
                    </div>
                  </div>
                  <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-7">
                    {DAYS.map((d) => {
                      const checked = days.includes(d.id);
                      return (
                        <label
                          key={d.id}
                          className={cn(
                            "flex cursor-pointer flex-col items-center rounded-xl border py-3 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-forest-700",
                            checked ? "border-forest-800 bg-forest-800 text-cream" : "border-sand-200 bg-white text-ink-soft hover:border-sand-300",
                          )}
                        >
                          <input type="checkbox" className="sr-only" checked={checked} onChange={() => setDays(toggle(days, d.id))} />
                          <span className="text-[15px] font-bold">{d.short}</span>
                          <span className={cn("text-[11px]", checked ? "text-cream/70" : "text-muted")}>{d.label}</span>
                        </label>
                      );
                    })}
                  </div>
                  {errors.days && <p className="mt-2 text-[13px] text-danger">{errors.days}</p>}
                </fieldset>

                <fieldset>
                  <legend className="text-[17px] font-semibold text-ink">Étkezések</legend>
                  <p className="mt-1 text-[13.5px] text-muted">Adagonkénti ár, minden kiválasztott napra.</p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {MEAL_SLOTS.map((s) => (
                      <ChoiceCard
                        key={s.id}
                        type="checkbox"
                        name="slots"
                        value={s.id}
                        checked={slots.includes(s.id)}
                        onChange={() => setSlots(toggle(slots, s.id))}
                        title={s.label}
                        description={`kb. ${s.time}`}
                        meta={formatFt(MEAL_PRICES[s.id])}
                      />
                    ))}
                  </div>
                  {errors.slots && <p className="mt-2 text-[13px] text-danger">{errors.slots}</p>}
                </fieldset>

                <Notice tone="rule" title={`Étrend: ${currentDiet.title}`}>
                  Az étkezéseket az edződ előírása szerint, csere és mennyiségi módosítás nélkül készítjük el. Itt
                  csak azt választod ki, mely napokra és étkezésekre kérsz ételt.
                </Notice>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <StepTitle
                index={1}
                title="Kiszállítás vagy átvétel"
                description="A mentett beállításaidat töltöttük be – ehhez a rendeléshez módosíthatod őket."
              />
              <DeliveryPreferencesForm value={delivery} onChange={setDelivery} errors={errors} />
            </>
          )}

          {step === 2 && (
            <>
              <StepTitle index={2} title="Kedvezmény" description="Válaszd ki, melyik kedvezményt szeretnéd érvényesíteni." />
              <DiscountSelector
                value={discount}
                onChange={(id) => {
                  setDiscount(id);
                  setErrors({});
                }}
                trainerCode={trainerCode}
                onTrainerCodeChange={setTrainerCode}
                trainerCodeError={errors.trainerCode}
                mealsSubtotal={quote.mealsSubtotal}
              />
            </>
          )}

          {step === 3 && (
            <>
              <StepTitle index={3} title="Összesítés" description="Ellenőrizd a rendelésed részleteit." />
              <dl className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
                {[
                  ["Hét", weekLabel],
                  ["Napok", orderedDays.map((d) => d.label).join(", ")],
                  ["Étkezések", orderedSlots.map((s) => s.label).join(", ")],
                  [
                    delivery.mode === "kiszallitas" ? "Kiszállítás" : "Személyes átvétel",
                    delivery.mode === "kiszallitas"
                      ? `${delivery.address.postalCode} ${delivery.address.city}, ${delivery.address.street}`
                      : `${RESTAURANT.name}, ${RESTAURANT.address}`,
                  ],
                  ["Idősáv", timeSlot?.label ?? "—"],
                  ["Gyakoriság", DELIVERY_FREQUENCIES.find((f) => f.id === delivery.frequency)?.label ?? "—"],
                  ["Csomagolás", PACKAGING_OPTIONS.find((p) => p.id === delivery.packaging)?.label ?? "—"],
                  [
                    "Kedvezmény",
                    discount === "edzoi_ajanlas"
                      ? `${DISCOUNTS.find((d) => d.id === discount)?.label} (${trainerCode})`
                      : (DISCOUNTS.find((d) => d.id === discount)?.label ?? "—"),
                  ],
                ].map(([label, value]) => (
                  <div key={label} className="border-t border-sand-200 pt-3">
                    <dt className="text-[12px] font-semibold uppercase tracking-[0.1em] text-muted">{label}</dt>
                    <dd className="mt-1 text-[15px] text-ink">{value}</dd>
                  </div>
                ))}
              </dl>

              <div className="mt-10">
                <h3 className="text-[17px] font-semibold text-ink">Az étrend szerinti menü</h3>
                <ul className="mt-4 divide-y divide-sand-200 rounded-2xl border border-sand-200 bg-white">
                  {orderedDays.map((d) => {
                    const plan = currentDiet.days.find((p) => p.day === d.id);
                    return (
                      <li key={d.id} className="grid gap-2 px-4 py-3.5 sm:grid-cols-[110px_1fr]">
                        <span className="text-sm font-bold text-forest-800">{dayLabel(d.id)}</span>
                        <ul className="flex flex-col gap-1 text-[13.5px] text-ink-soft">
                          {orderedSlots.map((s) => (
                            <li key={s.id}>
                              <span className="text-muted">{slotLabel(s.id)}:</span>{" "}
                              {plan?.meals.find((m) => m.slot === s.id)?.name ?? "—"}
                            </li>
                          ))}
                        </ul>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>
          )}

          <div className="mt-10 flex items-baseline justify-between gap-4 border-t border-sand-200 pt-5 lg:hidden">
            <span className="text-sm text-muted">Becsült összeg ({quote.mealCount} adag)</span>
            <span className="whitespace-nowrap font-serif text-2xl font-semibold text-forest-800 tabular">{formatFt(quote.total)}</span>
          </div>
          <div className="mt-5 flex flex-col-reverse gap-3 border-t border-sand-200 pt-6 sm:flex-row sm:justify-between lg:mt-10">
            {step > 0 ? (
              <Button variant="secondary" onClick={() => goTo(step - 1)}>
                <ArrowLeft className="size-4" aria-hidden /> Vissza
              </Button>
            ) : (
              <span />
            )}
            {step < STEPS.length - 1 && (
              <Button onClick={next}>
                Tovább: {STEPS[step + 1]} <ArrowRight className="size-4" aria-hidden />
              </Button>
            )}
          </div>
        </div>

        <aside className="lg:sticky lg:top-8">
          <OrderSummary
            quote={quote}
            weekLabel={weekLabel}
            mode={delivery.mode}
            packaging={delivery.packaging}
            discount={discount}
            footer={
              step === STEPS.length - 1 ? (
                <div className="flex flex-col gap-3">
                  <Button size="lg" className="w-full" disabled aria-describedby="order-disabled-note">
                    <Lock className="size-4" aria-hidden /> Rendelés véglegesítése
                  </Button>
                  <p id="order-disabled-note" className="text-[12.5px] leading-relaxed text-muted">
                    A rendelés leadása és a fizetés a szerveroldal és a fizetési szolgáltató bekötése után lesz elérhető.
                  </p>
                </div>
              ) : null
            }
          />
        </aside>
      </div>
    </div>
  );
}
