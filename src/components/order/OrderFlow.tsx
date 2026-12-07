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
  PACKAGING_OPTIONS,
  PICKUP_TIME_SLOTS,
  RESTAURANT,
} from "@/data/ordering";
import { savedDeliveryPreferences } from "@/data/customer";
import type { DeliveryPreferences, DiscountId, MealSlot } from "@/lib/types";
import { buildOrderLines, mealPrice, quoteOrder, type OrderItem, type OrderLine } from "@/lib/pricing";
import { formatQuantity } from "@/lib/nutrition";
import { formatDateRange, formatDateShort, formatFt } from "@/lib/format";
import { dayKeyOf, isoWeekNumber, mondayOf, todayIso } from "@/lib/ordering/calendar";
import {
  DEADLINE_TIME,
  MIN_ORDER_VALUE,
  ORDER_DEADLINE_RULE,
  daysUntilDeadline,
  deadlineFor,
  upcomingWeeks,
  type OrderableDay,
  type OrderableWeek,
} from "@/lib/ordering/rules";
import { validateOrder } from "@/lib/ordering/validate";
import { useNow } from "@/lib/ordering/use-now";
import { checkOrder, type OrderCheckResult } from "@/app/(fiok)/rendeles/actions";
import { cn } from "@/lib/cn";
import { DeliveryPreferencesForm, validateDeliveryPreferences } from "./DeliveryPreferencesForm";
import { DiscountSelector } from "./DiscountSelector";
import { OrderSummary, discountLabel } from "./OrderSummary";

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

/** Chosen dates and the meals for each ("YYYY-MM-DD" → slots). */
type Selection = Record<string, MealSlot[]>;

/** "Napi rendelés · kedd, december 15." / "51. hét · 5 nap" / "9 nap · december 14. – december 27." */
function describePeriod(dates: string[]): string {
  if (dates.length === 0) return "Nincs kiválasztott nap";
  if (dates.length === 1) return `Napi rendelés · ${dateWithDay(dates[0])}`;
  const first = dates[0];
  const last = dates[dates.length - 1];
  if (mondayOf(first) === mondayOf(last)) return `${isoWeekNumber(first)}. hét · ${dates.length} nap`;
  return `${dates.length} nap · ${formatDateRange(first, last)}`;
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
  checked,
  mealCount,
  onChange,
}: {
  day: OrderableDay;
  checked: boolean;
  mealCount: number;
  onChange: () => void;
}) {
  const open = day.status === "nyitott";
  const key = dayKeyOf(day.date);
  const closedLabel = day.status === "lezarult" ? "Lezárult" : day.status === "kesobb" ? "Később" : "Nincs étrend";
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
      <input type="checkbox" name="days" value={day.date} className="sr-only" checked={open && checked} disabled={!open} onChange={onChange} />
      <span className="text-[15px] font-bold">{dayLabel(key).slice(0, 3)}</span>
      <span className={cn("text-[12px] tabular", open && checked ? "text-cream/75" : "text-muted")}>{chipDate.format(new Date(`${day.date}T12:00:00Z`))}</span>
      {!open && <span className="mt-0.5 text-[11px] font-medium">{closedLabel}</span>}
      {open && checked && <span className="mt-0.5 text-[11px] font-medium text-cream/75 tabular">{mealCount}/5</span>}
    </label>
  );
}

/** The basket: every chosen day with its five prescribed meals; any meal can be taken out or put back. */
function BasketEditor({
  dates,
  selection,
  onToggle,
  onRemoveDay,
}: {
  dates: string[];
  selection: Selection;
  onToggle: (date: string, slot: MealSlot) => void;
  onRemoveDay: (date: string) => void;
}) {
  if (dates.length === 0) return null;
  const all = buildOrderLines(dates.flatMap((date) => MEAL_SLOTS.map((s) => ({ date, slot: s.id }))));
  return (
    <div className="flex flex-col divide-y divide-sand-200 rounded-lg border border-sand-200 bg-white">
      {dates.map((date) => {
        const dayLines = all.filter((l) => l.date === date);
        const chosen = selection[date] ?? [];
        const kept = dayLines.filter((l) => chosen.includes(l.slot));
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
                const on = chosen.includes(line.slot);
                return (
                  <li key={line.slot}>
                    <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-sand-100/60">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => onToggle(date, line.slot)}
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
              <li className="px-4 py-2 text-right">
                <button type="button" onClick={() => onRemoveDay(date)} className="text-[12.5px] font-semibold text-forest-800 hover:underline">
                  Nap törlése a kosárból
                </button>
              </li>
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

  /** Chosen days and their meals; null = the default (first full week, every meal). */
  const [selection, setSelection] = useState<Selection | null>(null);
  /** Meals added when a day is ticked; changing it applies to every chosen day. */
  const [defaultSlots, setDefaultSlots] = useState<MealSlot[]>(MEAL_SLOTS.map((s) => s.id));
  const [weekId, setWeekId] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<DeliveryPreferences>(savedDeliveryPreferences);
  const [discount, setDiscount] = useState<DiscountId>("elore_fizetett");
  const [trainerCode, setTrainerCode] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [check, setCheck] = useState<OrderCheckResult | null>(null);
  const [checking, startCheck] = useTransition();

  const weeks = useMemo(() => (now ? upcomingWeeks(now, currentDiet) : []), [now]);
  const today = now ? todayIso(now) : "";
  const defaultWeek = weeks.find((w) => w.openCount === 7) ?? weeks[0];
  const week = weeks.find((w) => w.id === weekId) ?? defaultWeek;
  const openDates = (w: OrderableWeek | undefined) => (w ? w.days.filter((d) => d.status === "nyitott").map((d) => d.date) : []);

  // What the customer chose, and what can still be ordered of it right now:
  // a date whose deadline passes while the page is open drops out on its own.
  const chosen: Selection =
    selection ?? Object.fromEntries(openDates(defaultWeek).map((d) => [d, MEAL_SLOTS.map((s) => s.id)]));
  const openSet = new Set(weeks.flatMap((w) => openDates(w)));
  const chosenDates = Object.keys(chosen).sort();
  const dates = chosenDates.filter((d) => openSet.has(d));
  const closedChosen = now ? chosenDates.filter((d) => !openSet.has(d)) : [];
  const items: OrderItem[] = dates.flatMap((date) => chosen[date].map((slot) => ({ date, slot })));
  const orderedDates = dates.filter((d) => chosen[d].length > 0);

  const base = { items, mode: delivery.mode, frequency: delivery.frequency, packaging: delivery.packaging };
  const amounts: Partial<Record<DiscountId, number>> = {
    elore_fizetett: quoteOrder({ ...base, discount: "elore_fizetett" }, today).discountAmount,
    edzoi_ajanlas: quoteOrder({ ...base, discount: "edzoi_ajanlas" }, today).discountAmount,
  };
  const prepaidAvailable = (amounts.elore_fizetett ?? 0) > 0;
  // Without a week of enough days the prepaid discount cannot apply; it comes back when one is chosen.
  const effectiveDiscount: DiscountId = discount === "elore_fizetett" && !prepaidAvailable ? "nincs" : discount;
  const orderInput = { ...base, discount: effectiveDiscount };
  const quote = quoteOrder(orderInput, today);

  const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  const sortSlots = (slots: MealSlot[]) => MEAL_SLOTS.map((s) => s.id).filter((id) => slots.includes(id));

  function update(fn: (prev: Selection) => Selection) {
    // Changing the selection pins the week shown, so it cannot move under the customer.
    if (week) setWeekId(week.id);
    setSelection(fn(chosen));
    setErrors({});
  }

  function toggleDay(date: string) {
    update((prev) => {
      const next = { ...prev };
      if (date in next) delete next[date];
      else next[date] = defaultSlots;
      return next;
    });
  }

  function setWeekDays(w: OrderableWeek, pick: (date: string) => boolean) {
    update((prev) => {
      const next = Object.fromEntries(Object.entries(prev).filter(([d]) => !w.days.some((x) => x.date === d)));
      for (const d of openDates(w).filter(pick)) next[d] = prev[d] ?? defaultSlots;
      return next;
    });
  }

  function toggleDefaultSlot(slot: MealSlot) {
    const adding = !defaultSlots.includes(slot);
    setDefaultSlots(sortSlots(toggle(defaultSlots, slot)));
    update((prev) =>
      Object.fromEntries(
        Object.entries(prev).map(([d, slots]) => [
          d,
          adding ? sortSlots([...new Set([...slots, slot])]) : slots.filter((s) => s !== slot),
        ]),
      ),
    );
  }

  function goTo(next: number) {
    setStep(next);
    setErrors({});
    setCheck(null);
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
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
  const periodLabel = describePeriod(orderedDates);
  const earliest = orderedDates[0];
  const finalErrors = Object.values(errors);
  const daysInWeek = (w: OrderableWeek) => w.days.filter((d) => d.date in chosen && openSet.has(d.date)).length;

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
                description="Válaszd ki a napokat és az étkezéseket – egyetlen étkezéstől több hétig. Az ételek és a mennyiségek az edződ étrendjéből jönnek."
              />
              <div className="flex flex-col gap-8">
                {!now ? (
                  <p className="text-sm text-muted" role="status">
                    Rendelhető napok betöltése…
                  </p>
                ) : (
                  <>
                    {weeks.length > 0 && (
                      <fieldset>
                        <legend className="text-[16px] font-semibold text-ink">Hét</legend>
                        <p className="mt-1 text-[13.5px] text-muted">
                          Négy héten belül bármelyik napra rendelhetsz, akár több hétre egyszerre is.
                        </p>
                        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
                          {weeks.map((w) => {
                            const n = daysInWeek(w);
                            return (
                              <ChoiceCard
                                key={w.id}
                                name="week"
                                value={w.id}
                                checked={week?.id === w.id}
                                onChange={() => setWeekId(w.id)}
                                title={`${w.weekNumber}. hét`}
                                description={`${formatDateRange(w.from, w.to)} · ${n > 0 ? `${n} nap a kosárban` : "nincs kiválasztva"}`}
                              />
                            );
                          })}
                        </div>
                      </fieldset>
                    )}

                    {week && (
                      <fieldset>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <legend className="text-[16px] font-semibold text-ink">
                            Napok · {week.weekNumber}. hét
                          </legend>
                          <div className="flex flex-wrap gap-2">
                            <Button size="sm" variant="ghost" onClick={() => setWeekDays(week, (d) => !["szombat", "vasarnap"].includes(dayKeyOf(d)))}>
                              Hétköznapok
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setWeekDays(week, () => true)}>
                              Teljes hét
                            </Button>
                            {daysInWeek(week) > 0 && (
                              <Button size="sm" variant="ghost" onClick={() => setWeekDays(week, () => false)}>
                                Hét törlése
                              </Button>
                            )}
                          </div>
                        </div>
                        <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-7">
                          {week.days.map((d) => (
                            <DayChip
                              key={d.date}
                              day={d}
                              checked={d.date in chosen}
                              mealCount={chosen[d.date]?.length ?? 0}
                              onChange={() => toggleDay(d.date)}
                            />
                          ))}
                        </div>
                        <p className="mt-2 text-[12.5px] text-muted">
                          Egy napra egyetlen étkezést is rendelhetsz. A „Később” jelölésű napokra a négyhetes
                          rendelési időszak miatt még nem lehet rendelni.
                        </p>
                      </fieldset>
                    )}
                  </>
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
                  <legend className="text-[16px] font-semibold text-ink">Étkezések minden kiválasztott napra</legend>
                  <p className="mt-1 text-[13.5px] text-muted">
                    Adagonkénti ár. Napokra lebontva lent, a kosárban állíthatod. A minimális kosárérték{" "}
                    {formatFt(MIN_ORDER_VALUE)}.
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
                    {MEAL_SLOTS.map((s) => (
                      <ChoiceCard
                        key={s.id}
                        type="checkbox"
                        name="slots"
                        value={s.id}
                        checked={defaultSlots.includes(s.id)}
                        onChange={() => toggleDefaultSlot(s.id)}
                        title={s.label}
                        description={`${formatFt(mealPrice(s.id))} · kb. ${s.time}`}
                      />
                    ))}
                  </div>
                </fieldset>

                {dates.length > 0 && (
                  <section aria-labelledby="basket-title">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 id="basket-title" className="text-[16px] font-semibold text-ink">
                        Kosár · {quote.mealCount} étkezés, {orderedDates.length} nap
                      </h3>
                      <button type="button" onClick={() => update(() => ({}))} className="text-[13px] font-semibold text-forest-800 hover:underline">
                        Kosár ürítése
                      </button>
                    </div>
                    <p className="mt-1 text-[13.5px] text-muted">
                      Nyiss le egy napot, és jelöld be, mely étkezéseket kéred. Az ételeken és a mennyiségeken nem
                      lehet változtatni.
                    </p>
                    <div className="mt-3">
                      <BasketEditor
                        dates={dates}
                        selection={chosen}
                        onToggle={(date, slot) => update((prev) => ({ ...prev, [date]: sortSlots(toggle(prev[date] ?? [], slot)) }))}
                        onRemoveDay={(date) =>
                          update((prev) => Object.fromEntries(Object.entries(prev).filter(([d]) => d !== date)))
                        }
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
              <DeliveryPreferencesForm value={delivery} onChange={setDelivery} errors={errors} showFrequency={orderedDates.length > 1} />
            </>
          )}

          {step === 2 && (
            <>
              <StepTitle index={2} title="Kedvezmény" description="Válaszd ki, melyik kedvezményt szeretnéd érvényesíteni." />
              <DiscountSelector
                value={effectiveDiscount}
                onChange={(id) => {
                  setDiscount(id);
                  setErrors({});
                }}
                trainerCode={trainerCode}
                onTrainerCodeChange={setTrainerCode}
                trainerCodeError={errors.trainerCode}
                amounts={amounts}
                prepaidAvailable={prepaidAvailable}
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
                  ...(orderedDates.length > 1
                    ? [["Gyakoriság", DELIVERY_FREQUENCIES.find((f) => f.id === delivery.frequency)?.label ?? "—"]]
                    : []),
                  ["Csomagolás", PACKAGING_OPTIONS.find((p) => p.id === delivery.packaging)?.label ?? "—"],
                  [
                    "Kedvezmény",
                    quote.discounts.length === 0
                      ? "—"
                      : quote.appliedDiscount === "edzoi_ajanlas"
                        ? `${quote.discounts[0].label} (${trainerCode})`
                        : quote.discounts.map((d) => d.label).join(", "),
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
                  ...(quote.discounts.length > 0
                    ? quote.discounts.map((d) => [discountLabel(d, quote.mealsSubtotal), `−${formatFt(d.amount)}`])
                    : [["Kedvezmény", "—"]]),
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
            footer={
              step === STEPS.length - 1 ? (
                <div className="flex flex-col gap-3">
                  <Button
                    size="lg"
                    className="w-full"
                    onClick={submitCheck}
                    disabled={checking || quote.minimumShortfall > 0 || items.length === 0}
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
