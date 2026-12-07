"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { ArrowLeft, ArrowRight, CalendarClock, ChevronDown, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ChoiceCard } from "@/components/ui/ChoiceCard";
import { Notice } from "@/components/ui/Notice";
import { Stepper } from "@/components/ui/Stepper";
import { MEAL_SLOTS, currentDiet, dayLabel, slotLabel } from "@/data/meal-plan";
import { getFood } from "@/data/foods";
import {
  DELIVERY_FREQUENCIES,
  DELIVERY_TIME_SLOTS,
  DISCOUNTS,
  MEAL_PRICES,
  PACKAGING_OPTIONS,
  PICKUP_TIME_SLOTS,
  RESTAURANT,
} from "@/data/ordering";
import { savedDeliveryPreferences } from "@/data/customer";
import type { DeliveryPreferences, DiscountId, MealSlot, OrderType } from "@/lib/types";
import { buildOrderLines, lineKey, quoteOrder, type OrderLine } from "@/lib/pricing";
import { formatQuantity } from "@/lib/nutrition";
import { formatDateRange, formatDateShort, formatFt } from "@/lib/format";
import { dayKeyOf } from "@/lib/ordering/calendar";
import {
  DEADLINE_TIME,
  MIN_ORDER_VALUE,
  ORDER_DEADLINE_RULE,
  daysUntilDeadline,
  deadlineFor,
  upcomingDays,
  upcomingWeeks,
  type OrderableDay,
} from "@/lib/ordering/rules";
import { validateOrder } from "@/lib/ordering/validate";
import { useNow } from "@/lib/ordering/use-now";
import { checkOrder, type OrderCheckResult } from "@/app/(fiok)/rendeles/actions";
import { cn } from "@/lib/cn";
import { DeliveryPreferencesForm, validateDeliveryPreferences } from "./DeliveryPreferencesForm";
import { DiscountSelector } from "./DiscountSelector";
import { OrderSummary } from "./OrderSummary";

const STEPS = ["Étkezések", "Átvétel", "Kedvezmény", "Pénztár"];

const chipDate = new Intl.DateTimeFormat("hu-HU", { month: "short", day: "numeric", timeZone: "Europe/Budapest" });
const timeFormat = new Intl.DateTimeFormat("hu-HU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" });

/** "kedd, december 15." */
function dateWithDay(iso: string) {
  return `${dayLabel(dayKeyOf(iso)).toLowerCase()}, ${formatDateShort(iso)}`;
}

/** "szombat (december 12.) 23:59" */
function deadlineText(mealIso: string) {
  const d = deadlineFor(mealIso);
  return `${dayLabel(dayKeyOf(d)).toLowerCase()} (${formatDateShort(d)}) ${DEADLINE_TIME}`;
}

function StepTitle({ index, title, description }: { index: number; title: string; description: string }) {
  return (
    <div className="mb-6">
      <p className="text-[12.5px] font-medium text-muted">
        {index + 1}. lépés / {STEPS.length}
      </p>
      <h2 className="mt-0.5 font-display text-lg font-bold leading-tight text-ink">{title}</h2>
      <p className="mt-1 text-[14px] text-muted">{description}</p>
    </div>
  );
}

function DayChip({
  day,
  type,
  name,
  checked,
  onChange,
}: {
  day: OrderableDay;
  type: "radio" | "checkbox";
  name: string;
  checked: boolean;
  onChange: () => void;
}) {
  const open = day.status === "nyitott";
  const key = dayKeyOf(day.date);
  return (
    <label
      title={open ? `Rendelési határidő: ${deadlineText(day.date)}` : undefined}
      className={cn(
        "flex flex-col items-center rounded-md border px-1 py-2.5 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-forest-700",
        !open && "cursor-not-allowed border-dashed border-sand-200 bg-sand-100/50 text-muted",
        open && checked && "cursor-pointer border-forest-800 bg-forest-800 text-cream",
        open && !checked && "cursor-pointer border-sand-200 bg-white text-ink-soft hover:border-sand-300",
      )}
    >
      <input type={type} name={name} className="sr-only" checked={open && checked} disabled={!open} onChange={onChange} />
      <span className="text-[15px] font-bold">{dayLabel(key).slice(0, 3)}</span>
      <span className={cn("text-[12px] tabular", open && checked ? "text-cream/75" : "text-muted")}>{chipDate.format(new Date(`${day.date}T12:00:00Z`))}</span>
      {!open && (
        <span className="mt-0.5 text-[11px] font-medium">
          {day.status === "lezarult" ? "Lezárult" : "Nincs étrend"}
        </span>
      )}
    </label>
  );
}

/** The basket: every prescribed meal of the chosen days, each can be taken out or put back. */
function BasketEditor({
  dates,
  slots,
  excluded,
  onToggle,
}: {
  dates: string[];
  slots: MealSlot[];
  excluded: string[];
  onToggle: (key: string) => void;
}) {
  const all = buildOrderLines(dates, slots);
  if (all.length === 0) return null;
  return (
    <div className="flex flex-col divide-y divide-sand-200 rounded-lg border border-sand-200 bg-white">
      {dates.map((date) => {
        const dayLines = all.filter((l) => l.date === date);
        const kept = dayLines.filter((l) => !excluded.includes(lineKey(date, l.slot)));
        return (
          <details key={date} className="group" open={dates.length === 1}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <span className="text-[14px] font-semibold text-ink">
                {dayLabel(dayKeyOf(date))}, {formatDateShort(date)}
              </span>
              <span className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[13px] text-muted tabular">
                {kept.length}/{dayLines.length}
                <span className="hidden sm:inline">étkezés</span> · {formatFt(kept.reduce((sum, l) => sum + l.lineTotal, 0))}
                <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
              </span>
            </summary>
            <ul className="border-t border-sand-200 bg-paper/60">
              {dayLines.map((line) => {
                const key = lineKey(date, line.slot);
                const on = !excluded.includes(key);
                return (
                  <li key={key}>
                    <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-sand-100/60">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => onToggle(key)}
                        className="size-4 shrink-0 accent-forest-800"
                      />
                      <span className="w-16 shrink-0 text-[12.5px] font-semibold text-forest-800">{slotLabel(line.slot)}</span>
                      <span className={cn("min-w-0 flex-1 truncate text-[13.5px]", on ? "text-ink" : "text-muted line-through")}>
                        {line.meal?.name ?? "Nincs előírt étkezés"}
                      </span>
                      <span className="shrink-0 text-[13px] font-semibold text-ink tabular">{formatFt(line.unitPrice)}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </div>
  );
}

function LineItems({ lines }: { lines: OrderLine[] }) {
  const dates = [...new Set(lines.map((l) => l.date))];
  return (
    <div className="flex flex-col gap-5">
      {dates.map((date) => {
        const dayLines = lines.filter((l) => l.date === date);
        return (
          <section key={date} className="rounded-lg border border-sand-200 bg-white">
            <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-sand-200 px-4 py-3">
              <h4 className="text-[15px] font-bold text-forest-800">
                {dayLabel(dayKeyOf(date))}, {formatDateShort(date)}
              </h4>
              <span className="text-[12.5px] text-muted">Rendelhető eddig: {deadlineText(date)}</span>
            </header>
            <ul className="divide-y divide-sand-200">
              {dayLines.map((line) => (
                <li key={line.slot} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-forest-800">{slotLabel(line.slot)}</p>
                      <p className="mt-0.5 text-[14.5px] font-semibold text-ink">{line.meal?.name ?? "Nincs előírt étkezés"}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[14.5px] font-semibold text-ink tabular">{formatFt(line.lineTotal)}</p>
                      <p className="text-[12px] text-muted tabular">
                        {line.quantity} adag × {formatFt(line.unitPrice)}
                      </p>
                    </div>
                  </div>
                  {line.meal && (
                    <details className="group mt-1.5">
                      <summary className="cursor-pointer text-[12.5px] font-semibold text-forest-700 underline-offset-2 hover:underline">
                        Előírt összetevők és mennyiségek
                      </summary>
                      <ul className="mt-2 grid gap-x-6 gap-y-1 text-[13px] text-ink-soft sm:grid-cols-2">
                        {line.meal.items.map((item) => (
                          <li key={item.foodId} className="flex justify-between gap-3 border-b border-dotted border-sand-200 pb-1">
                            <span>{getFood(item.foodId).name}</span>
                            <span className="shrink-0 font-semibold tabular">{formatQuantity(item)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export function OrderFlow() {
  const topRef = useRef<HTMLDivElement>(null);
  const now = useNow();
  const [step, setStep] = useState(0);

  const [orderType, setOrderType] = useState<OrderType>("heti");
  const [weekId, setWeekId] = useState<string | null>(null);
  /** Days picked in the selected week; null = every orderable day of the week. */
  const [pickedDates, setPickedDates] = useState<string[] | null>(null);
  const [dailyDate, setDailyDate] = useState<string | null>(null);
  const [slots, setSlots] = useState<MealSlot[]>(MEAL_SLOTS.map((s) => s.id));
  const [delivery, setDelivery] = useState<DeliveryPreferences>(savedDeliveryPreferences);
  const [discount, setDiscount] = useState<DiscountId>("elore_fizetett");
  const [trainerCode, setTrainerCode] = useState("");
  /** Single meals taken out of the basket ("date|slot"). */
  const [excluded, setExcluded] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [check, setCheck] = useState<OrderCheckResult | null>(null);
  const [checking, startCheck] = useTransition();

  const weeks = useMemo(() => (now ? upcomingWeeks(now, currentDiet) : []), [now]);
  const days = useMemo(() => (now ? upcomingDays(now, currentDiet) : []), [now]);

  const week = weeks.find((w) => w.id === weekId) ?? weeks.find((w) => w.openCount === 7) ?? weeks[0];
  const weekOpenDates = week ? week.days.filter((d) => d.status === "nyitott").map((d) => d.date) : [];
  const firstOpenDay = days.find((d) => d.status === "nyitott")?.date ?? null;

  // What the customer chose, and what can still be ordered of it right now:
  // a date whose deadline passes while the page is open drops out on its own.
  const chosenDates =
    orderType === "heti" ? (pickedDates ?? weekOpenDates) : [dailyDate ?? firstOpenDay].filter((d): d is string => !!d);
  const openSet = new Set([...days, ...weeks.flatMap((w) => w.days)].filter((d) => d.status === "nyitott").map((d) => d.date));
  const dates = chosenDates.filter((d) => openSet.has(d)).sort();
  const closedChosen = now ? chosenDates.filter((d) => !openSet.has(d)) : [];

  const orderInput = {
    orderType,
    dates,
    slots,
    mode: delivery.mode,
    frequency: delivery.frequency,
    packaging: delivery.packaging,
    discount,
    excluded: excluded.filter((k) => dates.includes(k.split("|")[0])),
  };
  const quote = quoteOrder(orderInput);

  const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

  function goTo(next: number) {
    setStep(next);
    setErrors({});
    setCheck(null);
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /** Picking days pins the week shown, so it cannot move under the selection. */
  function pickDays(next: string[] | null) {
    if (week) setWeekId(week.id);
    setPickedDates(next);
  }

  function changeOrderType(type: OrderType) {
    setOrderType(type);
    setErrors({});
    // The prepaid discount only exists for weekly orders.
    if (type === "napi" && discount === "elore_fizetett") setDiscount("nincs");
  }

  function validateStep(index: number): Record<string, string> {
    const all = now ? validateOrder({ ...orderInput, timeSlotId: delivery.timeSlotId, trainerCode }, now) : {};
    const pick = (...keys: (keyof typeof all)[]) =>
      Object.fromEntries(keys.filter((k) => all[k]).map((k) => [k, all[k] as string]));
    if (index === 0) return now ? pick("dates", "slots", "minimum") : { dates: "Az elérhető napok még töltődnek." };
    if (index === 1) return { ...(validateDeliveryPreferences(delivery) as Record<string, string>), ...pick("timeSlot") };
    if (index === 2) return pick("discount", "trainerCode");
    return all as Record<string, string>;
  }

  function next() {
    const e = validateStep(step);
    setErrors(e);
    if (Object.keys(e).length === 0) goTo(step + 1);
  }

  function submitCheck() {
    const e = validateStep(STEPS.length - 1);
    setErrors(e);
    setCheck(null);
    if (Object.keys(e).length > 0) return;
    startCheck(async () => {
      setCheck(await checkOrder({ ...orderInput, trainerCode, timeSlotId: delivery.timeSlotId }));
    });
  }

  const timeSlot = [...DELIVERY_TIME_SLOTS, ...PICKUP_TIME_SLOTS].find((s) => s.id === delivery.timeSlotId);
  const periodLabel =
    orderType === "heti"
      ? week
        ? `${week.weekNumber}. hét · ${formatDateRange(week.from, week.to)}`
        : "Heti rendelés"
      : dates[0]
        ? `Napi rendelés · ${dateWithDay(dates[0])}`
        : "Napi rendelés";
  const earliest = dates[0];
  const finalErrors = Object.values(errors);

  return (
    <div ref={topRef} className="scroll-mt-24 flex flex-col gap-5">
      <Stepper steps={STEPS} current={step} onSelect={goTo} />

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="rounded-[var(--radius-card)] border border-sand-200 bg-paper p-4 sm:p-6">
          {step === 0 && (
            <>
              <StepTitle
                index={0}
                title="Étkezések kiválasztása"
                description="Rendelhetsz egy napra vagy egy teljes hétre. Az ételek és a mennyiségek az edződ étrendjéből jönnek."
              />
              <div className="flex flex-col gap-8">
                <fieldset>
                  <legend className="text-[16px] font-semibold text-ink">Milyen rendelést adsz le?</legend>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <ChoiceCard
                      name="orderType"
                      value="heti"
                      checked={orderType === "heti"}
                      onChange={() => changeOrderType("heti")}
                      title="Heti rendelés"
                      description="Egy hét kiválasztott napjaira. Előre fizetve 10% kedvezmény."
                    />
                    <ChoiceCard
                      name="orderType"
                      value="napi"
                      checked={orderType === "napi"}
                      onChange={() => changeOrderType("napi")}
                      title="Napi rendelés"
                      description="Egyetlen nap étkezései."
                    />
                  </div>
                </fieldset>

                {!now ? (
                  <p className="text-sm text-muted" role="status">
                    Rendelhető napok betöltése…
                  </p>
                ) : orderType === "heti" ? (
                  <>
                    {weeks.length > 0 && (
                      <fieldset>
                        <legend className="text-[16px] font-semibold text-ink">Melyik hétre rendelsz?</legend>
                        <div className="mt-3 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
                          {weeks.map((w) => (
                            <ChoiceCard
                              key={w.id}
                              name="week"
                              value={w.id}
                              checked={week?.id === w.id}
                              onChange={() => {
                                setWeekId(w.id);
                                setPickedDates(null);
                              }}
                              title={`${w.weekNumber}. hét`}
                              description={`${formatDateRange(w.from, w.to)}${w.openCount < 7 ? ` · ${w.openCount} nap rendelhető` : ""}`}
                            />
                          ))}
                        </div>
                      </fieldset>
                    )}

                    {week && (
                      <fieldset>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <legend className="text-[16px] font-semibold text-ink">Napok</legend>
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => pickDays(weekOpenDates.filter((d) => !["szombat", "vasarnap"].includes(dayKeyOf(d))))}
                            >
                              Hétköznapok
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => pickDays(null)}>
                              Teljes hét
                            </Button>
                          </div>
                        </div>
                        <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-7">
                          {week.days.map((d) => (
                            <DayChip
                              key={d.date}
                              day={d}
                              type="checkbox"
                              name="weekDays"
                              checked={dates.includes(d.date)}
                              onChange={() => pickDays(toggle(dates, d.date))}
                            />
                          ))}
                        </div>
                      </fieldset>
                    )}
                  </>
                ) : (
                  <fieldset>
                    <legend className="text-[16px] font-semibold text-ink">Melyik napra rendelsz?</legend>
                    <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-7">
                      {days.map((d) => (
                        <DayChip
                          key={d.date}
                          day={d}
                          type="radio"
                          name="dailyDate"
                          checked={dates[0] === d.date}
                          onChange={() => setDailyDate(d.date)}
                        />
                      ))}
                    </div>
                  </fieldset>
                )}
                {errors.dates && <p className="-mt-7 text-[13px] text-danger">{errors.dates}</p>}

                {now && (
                  <div className="flex items-start gap-3 rounded-lg border border-sand-200 bg-white px-4 py-3.5 text-sm leading-relaxed text-ink-soft">
                    <CalendarClock className="mt-0.5 size-4.5 shrink-0 text-forest-700" strokeWidth={1.75} aria-hidden />
                    <div>
                      {earliest ? (
                        <p className="font-semibold text-ink">
                          Rendelési határidő: {deadlineText(earliest)}
                          {daysUntilDeadline(earliest, now) === 0 && " – ma éjfélkor zárul"}
                        </p>
                      ) : (
                        <p className="font-semibold text-ink">Válassz napot, és megmutatjuk a határidőt.</p>
                      )}
                      <p className="mt-0.5 text-[13px] text-muted">{ORDER_DEADLINE_RULE} A határidő lejártával az adott nap automatikusan lezárul.</p>
                    </div>
                  </div>
                )}

                {closedChosen.length > 0 && (
                  <Notice tone="warning" title="Lejárt a határidő">
                    Erre a napra már nem lehet rendelni, ezért kikerült a rendelésből: {closedChosen.map(dateWithDay).join(", ")}.
                  </Notice>
                )}

                <fieldset>
                  <legend className="text-[16px] font-semibold text-ink">Étkezések</legend>
                  <p className="mt-1 text-[13.5px] text-muted">
                    Adagonkénti ár, minden kiválasztott napra. A minimális rendelési érték {formatFt(MIN_ORDER_VALUE)}.
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
                    {MEAL_SLOTS.map((s) => (
                      <ChoiceCard
                        key={s.id}
                        type="checkbox"
                        name="slots"
                        value={s.id}
                        checked={slots.includes(s.id)}
                        onChange={() => setSlots(toggle(slots, s.id))}
                        title={s.label}
                        description={`${formatFt(MEAL_PRICES[s.id])} · kb. ${s.time}`}
                      />
                    ))}
                  </div>
                </fieldset>

                {dates.length > 0 && slots.length > 0 && (
                  <section aria-labelledby="basket-title">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 id="basket-title" className="text-[16px] font-semibold text-ink">
                        Kosár · {quote.mealCount} étkezés
                      </h3>
                      {orderInput.excluded.length > 0 && (
                        <button type="button" onClick={() => setExcluded([])} className="text-[13px] font-semibold text-forest-800 hover:underline">
                          Minden étkezés visszarakása
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-[13.5px] text-muted">
                      Nyiss le egy napot, és vedd ki azokat az étkezéseket, amelyeket nem kérsz. Az ételeken és a
                      mennyiségeken nem lehet változtatni.
                    </p>
                    <div className="mt-3">
                      <BasketEditor
                        dates={dates}
                        slots={slots}
                        excluded={orderInput.excluded}
                        onToggle={(key) => setExcluded((prev) => toggle(prev, key))}
                      />
                    </div>
                  </section>
                )}
                {(errors.slots || errors.minimum) && (
                  <p className="-mt-6 text-[13px] text-danger">{errors.slots ?? errors.minimum}</p>
                )}

                <Notice tone="rule">
                  {currentDiet.title}: minden étkezést az edződ előírása szerint, csere és mennyiségi módosítás nélkül
                  készítünk el.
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
              <DeliveryPreferencesForm value={delivery} onChange={setDelivery} errors={errors} showFrequency={orderType === "heti"} />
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
                prepaidAvailable={orderType === "heti"}
              />
              {errors.discount && <p className="mt-3 text-[13px] text-danger">{errors.discount}</p>}
            </>
          )}

          {step === 3 && (
            <>
              <StepTitle index={3} title="Pénztár" description="Ellenőrizd az étkezéseket, a mennyiségeket és az árakat." />
              <dl className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
                {[
                  ["Rendelés", periodLabel],
                  [
                    delivery.mode === "kiszallitas" ? "Kiszállítás" : "Személyes átvétel",
                    delivery.mode === "kiszallitas"
                      ? `${delivery.address.postalCode} ${delivery.address.city}, ${delivery.address.street}`
                      : `${RESTAURANT.name}, ${RESTAURANT.address}`,
                  ],
                  ["Idősáv", timeSlot?.label ?? "—"],
                  ...(orderType === "heti"
                    ? [["Gyakoriság", DELIVERY_FREQUENCIES.find((f) => f.id === delivery.frequency)?.label ?? "—"]]
                    : []),
                  ["Csomagolás", PACKAGING_OPTIONS.find((p) => p.id === delivery.packaging)?.label ?? "—"],
                  [
                    "Kedvezmény",
                    quote.appliedDiscount === "edzoi_ajanlas"
                      ? `${DISCOUNTS.find((d) => d.id === quote.appliedDiscount)?.label} (${trainerCode})`
                      : (DISCOUNTS.find((d) => d.id === quote.appliedDiscount)?.label ?? "—"),
                  ],
                ].map(([label, value]) => (
                  <div key={label} className="border-t border-sand-200 pt-3">
                    <dt className="text-[13px] font-medium text-muted">{label}</dt>
                    <dd className="mt-1 text-[15px] text-ink">{value}</dd>
                  </div>
                ))}
              </dl>

              <div className="mt-10">
                <h3 className="text-[16px] font-semibold text-ink">Étkezések az étrended szerint</h3>
                <p className="mt-1 text-[13.5px] text-muted">
                  {quote.mealCount} adag. Minden étkezés pontosan az előírt összetevőkből és mennyiségekben készül.
                </p>
                <div className="mt-4">
                  {quote.lines.length > 0 ? (
                    <LineItems lines={quote.lines} />
                  ) : (
                    <p className="text-sm text-muted">Nincs kiválasztott étkezés.</p>
                  )}
                </div>
              </div>

              <dl className="mt-8 rounded-lg border border-sand-200 bg-white px-4 py-3 text-sm">
                {[
                  ["Részösszeg (ételek)", formatFt(quote.mealsSubtotal)],
                  ...(quote.packagingTotal > 0 ? [["Csomagolás", formatFt(quote.packagingTotal)]] : []),
                  [
                    delivery.mode === "kiszallitas" ? `Kiszállítás (${quote.dropCount} alkalom)` : "Személyes átvétel",
                    quote.deliveryTotal ? formatFt(quote.deliveryTotal) : "Ingyenes",
                  ],
                  [
                    quote.discountAmount > 0
                      ? `Kedvezmény (−${Math.round(quote.discountRate * 100)}%)`
                      : "Kedvezmény",
                    quote.discountAmount > 0 ? `−${formatFt(quote.discountAmount)}` : "—",
                  ],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-baseline justify-between gap-4 py-1.5">
                    <dt className="text-ink-soft">{label}</dt>
                    <dd className="shrink-0 font-semibold text-ink tabular">{value}</dd>
                  </div>
                ))}
                <div className="mt-2 flex items-baseline justify-between gap-4 border-t border-sand-200 pt-3">
                  <dt className="font-semibold text-ink">Végösszeg</dt>
                  <dd className="whitespace-nowrap font-display text-lg font-semibold text-forest-800 tabular">{formatFt(quote.total)}</dd>
                </div>
              </dl>

              {finalErrors.length > 0 && (
                <Notice tone="warning" title="A rendelés így nem adható le" className="mt-6">
                  <ul className="list-disc pl-4">
                    {finalErrors.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                </Notice>
              )}
            </>
          )}

          <div className="mt-10 flex items-baseline justify-between gap-4 border-t border-sand-200 pt-5 lg:hidden">
            <span className="text-sm text-muted">Becsült összeg ({quote.mealCount} adag)</span>
            <span className="whitespace-nowrap font-display text-lg font-semibold text-forest-800 tabular">{formatFt(quote.total)}</span>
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
            weekLabel={periodLabel}
            mode={delivery.mode}
            packaging={delivery.packaging}
            discount={discount}
            footer={
              step === STEPS.length - 1 ? (
                <div className="flex flex-col gap-3">
                  <Button
                    size="lg"
                    className="w-full"
                    onClick={submitCheck}
                    disabled={checking || quote.minimumShortfall > 0 || dates.length === 0}
                    aria-describedby="order-check-note"
                  >
                    <ShieldCheck className="size-4" aria-hidden /> {checking ? "Ellenőrzés…" : "Rendelés ellenőrzése"}
                  </Button>
                  {check && (
                    <div role="status" className={cn("rounded-md px-3.5 py-3 text-[13px] leading-relaxed", check.ok ? "bg-forest-50 text-forest-900" : "bg-brass-light text-[#5f4718]")}>
                      {check.ok ? (
                        <>
                          <p className="font-semibold">A rendelés megfelel a szabályoknak.</p>
                          <p className="mt-0.5">
                            A szerver {timeFormat.format(new Date(check.checkedAt))}-kor ellenőrizte a határidőt, a
                            minimumot és a kedvezményt. Végösszeg: {check.total !== null ? formatFt(check.total) : "—"}.
                          </p>
                        </>
                      ) : (
                        <ul className="list-disc pl-4">
                          {check.errors.map((e) => (
                            <li key={e}>{e}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  <p id="order-check-note" className="text-[12.5px] leading-relaxed text-muted">
                    A rendelés rögzítése és a fizetés az adatbázis és a fizetési szolgáltató bekötése után lesz elérhető –
                    az ellenőrzés még nem ad le rendelést.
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
