"use client";

import { ViewTransition, addTransitionType, startTransition, useMemo, useState, useTransition } from "react";
import { Check, ChevronLeft, ChevronRight, ShieldCheck, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/app/Sheet";
import { MealSheet } from "@/components/meals/MealSheet";
import { MEAL_SLOTS, currentDiet, dayLabel } from "@/data/meal-plan";
import {
  DELIVERY_FREQUENCIES,
  DELIVERY_TIME_SLOTS,
  PACKAGING_OPTIONS,
  PICKUP_TIME_SLOTS,
  RESTAURANT,
} from "@/data/ordering";
import { savedDeliveryPreferences } from "@/data/customer";
import type { DeliveryPreferences, DiscountId, Meal, MealSlot } from "@/lib/types";
import { mealPrice, quoteOrder, type OrderItem, type OrderLine } from "@/lib/pricing";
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
import { DaySheet } from "./DaySheet";

const STEPS = [
  { label: "Napok", title: "Mely napokra kéred?" },
  { label: "Átvétel", title: "Átvétel és kedvezmény" },
  { label: "Áttekintés", title: "Áttekintés" },
];
const LAST = STEPS.length - 1;
const WEEKDAY_HEADS = ["H", "K", "Sze", "Cs", "P", "Szo", "V"];

const timeFormat = new Intl.DateTimeFormat("hu-HU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" });
const dayOfMonth = (iso: string) => Number(iso.slice(8, 10));
const monthShort = new Intl.DateTimeFormat("hu-HU", { month: "short", timeZone: "Europe/Budapest" });

/** Compact week range: "dec. 21–27." or "dec. 28. – jan. 3." */
function weekRange(from: string, to: string) {
  const m = (iso: string) => monthShort.format(new Date(`${iso}T12:00:00Z`));
  return from.slice(0, 7) === to.slice(0, 7)
    ? `${m(from)} ${dayOfMonth(from)}–${dayOfMonth(to)}.`
    : `${m(from)} ${dayOfMonth(from)}. – ${m(to)} ${dayOfMonth(to)}.`;
}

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

/** Thin three-part progress with step names; finished steps can be revisited. */
function StepProgress({ step, onSelect }: { step: number; onSelect: (i: number) => void }) {
  return (
    <ol className="grid grid-cols-3 gap-2" aria-label="Rendelés lépései">
      {STEPS.map((s, i) => {
        const done = i < step;
        const current = i === step;
        return (
          <li key={s.label}>
            <button
              type="button"
              disabled={i > step}
              onClick={() => onSelect(i)}
              aria-current={current ? "step" : undefined}
              className="group flex w-full flex-col gap-2 text-left disabled:cursor-default"
            >
              <span className="h-[3px] w-full overflow-hidden rounded-full bg-sand-200">
                <span
                  className={cn(
                    "block h-full origin-left rounded-full bg-forest-800 transition-transform duration-300 ease-[var(--ease-out-soft)]",
                    i <= step ? "scale-x-100" : "scale-x-0",
                  )}
                />
              </span>
              <span
                className={cn(
                  "text-[12.5px] font-medium transition-colors",
                  current ? "text-ink" : done ? "text-forest-800 group-hover:underline" : "text-muted",
                )}
              >
                {i + 1}. {s.label}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** One day cell of the ordering calendar. */
function DayCell({
  day,
  today,
  mealCount,
  chosen,
  onPress,
}: {
  day: OrderableDay;
  today: string;
  mealCount: number;
  chosen: boolean;
  onPress: () => void;
}) {
  const open = day.status === "nyitott";
  const isToday = day.date === today;
  const name = `${dayLabel(dayKeyOf(day.date))}, ${formatDateShort(day.date)}`;
  const state =
    day.status === "lezarult"
      ? "lezárult"
      : day.status === "kesobb"
        ? "még nem rendelhető"
        : day.status === "nincs_etrend"
          ? "nincs étrend"
          : chosen
            ? `${mealCount} étkezés kiválasztva, koppints a szerkesztéshez`
            : "nincs kiválasztva";
  return (
    <button
      type="button"
      data-date={day.date}
      data-state={open ? (chosen ? "chosen" : "open") : day.status}
      disabled={!open}
      onClick={onPress}
      aria-label={`${name}: ${state}`}
      title={open ? `Rendelési határidő: ${deadlineText(day.date)}` : undefined}
      className={cn(
        "relative flex aspect-square min-h-11 flex-col items-center justify-center rounded-full text-[15px] tabular transition-[background-color,color,transform] duration-150 ease-[var(--ease-out-soft)]",
        open && "press cursor-pointer",
        open && chosen && "bg-forest-800 font-semibold text-cream",
        open && !chosen && "bg-white font-medium text-ink shadow-[inset_0_0_0_1px_var(--color-sand-200)] hover:shadow-[inset_0_0_0_1px_var(--color-sand-300)]",
        day.status === "lezarult" && "text-sand-300 line-through decoration-1",
        (day.status === "kesobb" || day.status === "nincs_etrend") && "text-sand-300",
      )}
    >
      {dayOfMonth(day.date)}
      {open && chosen && mealCount < 5 && (
        <span className="absolute -right-0.5 -top-0.5 flex size-[18px] items-center justify-center rounded-full bg-brass text-[10px] font-bold text-white">
          {mealCount}
        </span>
      )}
      {isToday && (
        <span aria-hidden className={cn("absolute bottom-1.5 size-1 rounded-full", chosen ? "bg-cream" : "bg-forest-800")} />
      )}
    </button>
  );
}

export function OrderFlow() {
  const now = useNow();
  const [step, setStep] = useState(0);

  /** Chosen days and their meals; null = the default (first full week, every meal). */
  const [selection, setSelection] = useState<Selection | null>(null);
  /** Meals added when a day is ticked; changing it applies to every chosen day. */
  const [defaultSlots, setDefaultSlots] = useState<MealSlot[]>(MEAL_SLOTS.map((s) => s.id));
  const [delivery, setDelivery] = useState<DeliveryPreferences>(savedDeliveryPreferences);
  const [discount, setDiscount] = useState<DiscountId>("elore_fizetett");
  const [trainerCode, setTrainerCode] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [check, setCheck] = useState<OrderCheckResult | null>(null);
  const [checking, startCheck] = useTransition();

  const [openDay, setOpenDay] = useState<string | null>(null);
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [mealDetail, setMealDetail] = useState<{ meal: Meal; when: string } | null>(null);

  const weeks = useMemo(() => (now ? upcomingWeeks(now, currentDiet) : []), [now]);
  const today = now ? todayIso(now) : "";
  const defaultWeek = weeks.find((w) => w.openCount === 7) ?? weeks[0];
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
    setSelection(fn(chosen));
    setErrors({});
  }

  function pressDay(date: string) {
    // An empty day is added with the usual meals; a chosen day opens for editing.
    if (date in chosen) setOpenDay(date);
    else update((prev) => ({ ...prev, [date]: defaultSlots }));
  }

  function removeDay(date: string) {
    update((prev) => Object.fromEntries(Object.entries(prev).filter(([d]) => d !== date)));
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
    startTransition(() => {
      addTransitionType(next > step ? "nav-forward" : "nav-back");
      setStep(next);
      setErrors({});
      setCheck(null);
    });
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function validateStep(index: number): Record<string, string> {
    const all = now ? validateOrder({ ...orderInput, timeSlotId: delivery.timeSlotId, trainerCode }, now) : {};
    const pick = (...keys: (keyof typeof all)[]) =>
      Object.fromEntries(keys.filter((k) => all[k]).map((k) => [k, all[k] as string]));
    if (index === 0) return now ? pick("dates", "slots", "minimum") : { dates: "Az elérhető napok még töltődnek." };
    if (index === 1)
      return {
        ...(validateDeliveryPreferences(delivery) as Record<string, string>),
        ...pick("timeSlot", "discount", "trainerCode"),
      };
    return all as Record<string, string>;
  }

  const deliveryErrorKeys = ["postalCode", "city", "street", "timeSlot"];

  function next() {
    const e = validateStep(step);
    setErrors(e);
    if (Object.keys(e).length === 0) goTo(step + 1);
    else if (step === 1 && deliveryErrorKeys.some((k) => e[k])) setDeliveryOpen(true);
  }

  function submitCheck() {
    const e = validateStep(LAST);
    setErrors(e);
    setCheck(null);
    if (Object.keys(e).length > 0) return;
    startCheck(async () => {
      setCheck(await checkOrder({ ...orderInput, trainerCode, timeSlotId: delivery.timeSlotId }));
    });
  }

  const isDelivery = delivery.mode === "kiszallitas";
  const timeSlot = [...DELIVERY_TIME_SLOTS, ...PICKUP_TIME_SLOTS].find((s) => s.id === delivery.timeSlotId);
  const frequency = DELIVERY_FREQUENCIES.find((f) => f.id === delivery.frequency);
  const packaging = PACKAGING_OPTIONS.find((p) => p.id === delivery.packaging);
  const place = isDelivery
    ? `${delivery.address.postalCode} ${delivery.address.city}, ${delivery.address.street}`
    : `${RESTAURANT.name}, ${RESTAURANT.address}`;
  const periodLabel = describePeriod(orderedDates);
  const earliest = orderedDates[0];
  const finalErrors = Object.values(errors);
  const deliveryErrors = deliveryErrorKeys.map((k) => errors[k]).filter(Boolean);
  const canCheck = !checking && quote.minimumShortfall === 0 && items.length > 0;

  const primary =
    step < LAST
      ? { label: "Tovább", onClick: next, disabled: false, icon: <ChevronRight className="size-[18px]" aria-hidden /> }
      : {
          label: checking ? "Ellenőrzés…" : "Rendelés ellenőrzése",
          onClick: submitCheck,
          disabled: !canCheck,
          icon: <ShieldCheck className="size-[18px]" aria-hidden />,
        };

  const stepMap = { "nav-forward": "nav-forward", "nav-back": "nav-back", default: "none" };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-12 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0">
        <StepProgress step={step} onSelect={(i) => i !== step && goTo(i)} />

        <ViewTransition key={step} enter={stepMap} exit={stepMap} default="none">
          <div className="pt-8">
            <div className="mb-6 flex items-center gap-1">
              {step > 0 && (
                <button
                  type="button"
                  onClick={() => goTo(step - 1)}
                  aria-label={`Vissza: ${STEPS[step - 1].label}`}
                  className="press -ml-2 flex size-9 shrink-0 items-center justify-center rounded-full text-forest-800 hover:bg-forest-50"
                >
                  <ChevronLeft className="size-5" strokeWidth={1.75} aria-hidden />
                </button>
              )}
              <h2 className="font-display text-[1.375rem] font-bold leading-tight text-ink">{STEPS[step].title}</h2>
            </div>

            {/* ------------------------------------------------------ 1. Napok */}
            {step === 0 && (
              <div className="flex flex-col gap-9">
                {!now ? (
                  <div className="flex flex-col gap-3" role="status" aria-label="Rendelhető napok betöltése">
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className="h-12 animate-pulse-soft rounded-full bg-sand-100" />
                    ))}
                  </div>
                ) : (
                  <section aria-label="Naptár">
                    <div className="grid grid-cols-7 gap-1.5 pb-1 sm:gap-2.5" aria-hidden>
                      {WEEKDAY_HEADS.map((h) => (
                        <span key={h} className="text-center text-[12px] font-medium text-muted">
                          {h}
                        </span>
                      ))}
                    </div>
                    {weeks.map((w) => {
                      const open = openDates(w);
                      const inWeek = open.filter((d) => d in chosen).length;
                      return (
                        <div key={w.id} className="mt-3" data-week={w.id}>
                          <div className="mb-2 flex items-baseline justify-between gap-3">
                            <p className="text-[12.5px] text-muted">
                              <span className="font-semibold text-ink-soft">{w.weekNumber}. hét</span> ·{" "}
                              {weekRange(w.from, w.to)}
                            </p>
                            {open.length > 0 && (
                              <div className="flex shrink-0 gap-3 text-[12.5px] font-medium text-forest-800">
                                {inWeek > 0 ? (
                                  <button type="button" className="press hover:underline" onClick={() => setWeekDays(w, () => false)}>
                                    Hét törlése
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="press hover:underline"
                                    onClick={() => setWeekDays(w, (d) => !["szombat", "vasarnap"].includes(dayKeyOf(d)))}
                                  >
                                    Hétköznapok
                                  </button>
                                )}
                                {inWeek < open.length && (
                                  <button type="button" className="press hover:underline" onClick={() => setWeekDays(w, () => true)}>
                                    Teljes hét
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="grid grid-cols-7 gap-1.5 sm:gap-2.5">
                            {w.days.map((d) => (
                              <DayCell
                                key={d.date}
                                day={d}
                                today={today}
                                chosen={d.date in chosen && d.status === "nyitott"}
                                mealCount={chosen[d.date]?.length ?? 0}
                                onPress={() => pressDay(d.date)}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                    {errors.dates && <p className="mt-3 text-[13px] text-danger">{errors.dates}</p>}

                    <p className="mt-5 text-[13px] leading-relaxed text-muted">
                      {earliest ? (
                        <>
                          <span className="font-medium text-ink-soft">
                            Határidő: {deadlineText(earliest)}
                            {daysUntilDeadline(earliest, now) === 0 && " – ma éjfélkor zárul"}.
                          </span>{" "}
                        </>
                      ) : null}
                      {ORDER_DEADLINE_RULE} Egy napra koppintva kiválasztod, a kijelölt napra újra koppintva
                      étkezésenként szabhatod.
                    </p>
                  </section>
                )}

                {closedChosen.length > 0 && (
                  <p role="status" className="rounded-[var(--radius-control)] bg-brass-light px-4 py-3 text-[13.5px] text-[#5f4718]">
                    <span className="font-semibold">Lejárt a határidő.</span> Erre a napra már nem lehet rendelni, ezért
                    kikerült a rendelésből: {closedChosen.map(dateWithDay).join(", ")}.
                  </p>
                )}

                <fieldset>
                  <legend className="font-display text-[1.0625rem] font-bold text-ink">Étkezések minden napra</legend>
                  <p className="mt-1 text-[13.5px] text-muted">
                    Minden kiválasztott napra érvényes; napokra lebontva a napra koppintva állíthatod.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {MEAL_SLOTS.map((s) => {
                      const on = defaultSlots.includes(s.id);
                      return (
                        <label
                          key={s.id}
                          className={cn(
                            "press flex h-10 cursor-pointer items-center gap-1.5 rounded-full pl-3 pr-4 text-[14px] font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-forest-700",
                            on ? "bg-forest-800 text-cream" : "bg-white text-ink-soft shadow-[inset_0_0_0_1px_var(--color-sand-200)]",
                          )}
                        >
                          <input type="checkbox" name="slots" value={s.id} checked={on} onChange={() => toggleDefaultSlot(s.id)} className="sr-only" />
                          <Check className={cn("size-4 transition-opacity", on ? "opacity-100" : "opacity-30")} strokeWidth={2} aria-hidden />
                          {s.label}
                          <span className={cn("text-[12.5px] tabular", on ? "text-cream/70" : "text-muted")}>{formatFt(mealPrice(s.id))}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                {dates.length > 0 && (
                  <section aria-labelledby="basket-title">
                    <div className="mb-1 flex items-baseline justify-between gap-3">
                      <h3 id="basket-title" className="font-display text-[1.0625rem] font-bold text-ink">
                        Kiválasztva · {orderedDates.length} nap, {quote.mealCount} adag
                      </h3>
                      <button type="button" onClick={() => update(() => ({}))} className="press text-[13px] font-medium text-forest-800 hover:underline">
                        Ürítés
                      </button>
                    </div>
                    <ul>
                      {dates.map((date) => {
                        const slots = chosen[date];
                        const sum = slots.reduce((s, slot) => s + mealPrice(slot), 0);
                        return (
                          <li key={date} className="border-b border-sand-200 last:border-0">
                            <button
                              type="button"
                              onClick={() => setOpenDay(date)}
                              className="press flex w-full items-center gap-3 py-3.5 text-left"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block text-[15px] font-medium text-ink">
                                  {dayLabel(dayKeyOf(date))}, {formatDateShort(date)}
                                </span>
                                <span className={cn("block text-[13px]", slots.length === 0 ? "text-danger" : "text-muted")}>
                                  {slots.length === 0
                                    ? "Nincs kiválasztott étkezés"
                                    : slots.length === 5
                                      ? "Mind az 5 étkezés"
                                      : MEAL_SLOTS.filter((s) => slots.includes(s.id)).map((s) => s.label).join(", ")}
                                </span>
                              </span>
                              <span className="shrink-0 text-[14px] font-semibold text-ink tabular">{formatFt(sum)}</span>
                              <ChevronRight className="size-4 shrink-0 text-sand-300" aria-hidden />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}
                {(errors.slots || errors.minimum) && (
                  <p className="-mt-6 text-[13px] text-danger">{errors.slots ?? errors.minimum}</p>
                )}

                <p className="text-[13px] leading-relaxed text-muted">
                  <span className="font-medium text-ink-soft">{currentDiet.title}:</span> minden étkezést az edződ
                  előírása szerint, csere és mennyiségi módosítás nélkül készítünk el. A minimális rendelési érték{" "}
                  {formatFt(MIN_ORDER_VALUE)}.
                </p>
              </div>
            )}

            {/* --------------------------------------- 2. Átvétel és kedvezmény */}
            {step === 1 && (
              <div className="flex flex-col gap-10">
                <section aria-labelledby="fulfilment-title">
                  <h3 id="fulfilment-title" className="eyebrow mb-2">
                    Átvétel
                  </h3>
                  <button
                    type="button"
                    onClick={() => setDeliveryOpen(true)}
                    className="press flex w-full items-center gap-4 rounded-[var(--radius-photo)] bg-white p-4 text-left shadow-[0_1px_2px_rgb(16_22_20/0.04),0_8px_24px_-16px_rgb(16_22_20/0.16)]"
                  >
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-forest-50 text-forest-800">
                      {isDelivery ? <Truck className="size-5" strokeWidth={1.5} aria-hidden /> : <Store className="size-5" strokeWidth={1.5} aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold text-ink">
                        {isDelivery ? "Kiszállítás" : "Személyes átvétel"} · {timeSlot?.label ?? "nincs idősáv"}
                      </span>
                      <span className="mt-0.5 block truncate text-[13px] text-muted">{place}</span>
                      <span className="block text-[13px] text-muted">
                        {packaging?.label}
                        {orderedDates.length > 1 && frequency ? ` · ${frequency.label.toLowerCase()}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-[14px] font-medium text-forest-800">Módosítás</span>
                  </button>
                  {deliveryErrors.length > 0 && (
                    <p className="mt-2 text-[13px] text-danger">{deliveryErrors.join(" ")}</p>
                  )}
                  <p className="mt-2 text-[13px] text-muted">A mentett beállításaidat töltöttük be; itt csak erre a rendelésre módosítod.</p>
                </section>

                <section aria-labelledby="discount-title">
                  <h3 id="discount-title" className="eyebrow mb-1">
                    Kedvezmény
                  </h3>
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
                </section>
              </div>
            )}

            {/* --------------------------------------------------- 3. Áttekintés */}
            {step === 2 && (
              <div className="flex flex-col gap-9">
                <dl>
                  {[
                    { label: "Rendelés", value: periodLabel, edit: 0 },
                    { label: isDelivery ? "Kiszállítás" : "Személyes átvétel", value: `${place} · ${timeSlot?.label ?? "—"}`, edit: 1 },
                    ...(orderedDates.length > 1 ? [{ label: "Gyakoriság", value: frequency?.label ?? "—", edit: 1 }] : []),
                    { label: "Csomagolás", value: packaging?.label ?? "—", edit: 1 },
                    {
                      label: "Kedvezmény",
                      value:
                        quote.discounts.length === 0
                          ? "Nincs"
                          : quote.appliedDiscount === "edzoi_ajanlas"
                            ? `${quote.discounts[0].label} (${trainerCode})`
                            : quote.discounts.map((d) => d.label).join(", "),
                      edit: 1,
                    },
                  ].map((row) => (
                    <div key={row.label} className="flex items-start gap-4 border-b border-sand-200 py-3.5 first:pt-0">
                      <div className="min-w-0 flex-1">
                        <dt className="text-[13px] text-muted">{row.label}</dt>
                        <dd className="mt-0.5 text-[15px] text-ink">{row.value}</dd>
                      </div>
                      <button type="button" onClick={() => goTo(row.edit)} className="press shrink-0 pt-0.5 text-[13.5px] font-medium text-forest-800 hover:underline">
                        Módosítás
                      </button>
                    </div>
                  ))}
                </dl>

                <section aria-labelledby="lines-title">
                  <h3 id="lines-title" className="font-display text-[1.0625rem] font-bold text-ink">
                    Étkezések · {quote.mealCount} adag
                  </h3>
                  <p className="mt-1 text-[13.5px] text-muted">Pontosan az előírt összetevőkből és mennyiségekben. Koppints egy étkezésre a részletekért.</p>
                  {quote.lines.length > 0 ? (
                    <ReviewDays lines={quote.lines} onMeal={(meal, when) => setMealDetail({ meal, when })} />
                  ) : (
                    <p className="mt-3 text-sm text-muted">Nincs kiválasztott étkezés.</p>
                  )}
                </section>

                <dl className="text-[14.5px]">
                  {[
                    ["Részösszeg (ételek)", formatFt(quote.mealsSubtotal)],
                    ...(quote.packagingTotal > 0 ? [["Csomagolás", formatFt(quote.packagingTotal)]] : []),
                    [
                      isDelivery ? `Kiszállítás (${quote.dropCount} alkalom)` : "Személyes átvétel",
                      quote.deliveryTotal ? formatFt(quote.deliveryTotal) : "Ingyenes",
                    ],
                    ...(quote.discounts.length > 0
                      ? quote.discounts.map((d) => [discountLabel(d, quote.mealsSubtotal), `−${formatFt(d.amount)}`])
                      : [["Kedvezmény", "—"]]),
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-baseline justify-between gap-4 py-1.5">
                      <dt className="text-ink-soft">{label}</dt>
                      <dd className={cn("shrink-0 font-medium tabular", value.startsWith("−") ? "text-brass" : "text-ink")}>{value}</dd>
                    </div>
                  ))}
                  <div className="mt-2 flex items-baseline justify-between gap-4 border-t border-sand-200 pt-3">
                    <dt className="font-semibold text-ink">Végösszeg</dt>
                    <dd className="whitespace-nowrap font-display text-[1.375rem] font-bold text-forest-800 tabular">{formatFt(quote.total)}</dd>
                  </div>
                  <p className="mt-1 text-[12.5px] text-muted">Bruttó árak. A végleges összeget a rendelés véglegesítésekor számoljuk ki.</p>
                </dl>

                {finalErrors.length > 0 && (
                  <div role="alert" className="rounded-[var(--radius-control)] bg-brass-light px-4 py-3 text-[13.5px] text-[#5f4718]">
                    <p className="font-semibold">A rendelés így nem adható le</p>
                    <ul className="mt-1 list-disc pl-4">
                      {finalErrors.map((e) => (
                        <li key={e}>{e}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-col gap-3">
                  {check && (
                    <div
                      role="status"
                      data-check={check.ok ? "ok" : "error"}
                      className={cn(
                        "animate-rise rounded-[var(--radius-control)] px-4 py-3 text-[13.5px] leading-relaxed",
                        check.ok ? "bg-forest-50 text-forest-900" : "bg-brass-light text-[#5f4718]",
                      )}
                    >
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
              </div>
            )}
          </div>
        </ViewTransition>

        {/* Room for the action bar above the tab bar on phones. */}
        <div aria-hidden className="h-24 lg:hidden" />
      </div>

      {/* Large screens: the summary stays beside the steps. */}
      <aside className="hidden lg:sticky lg:top-10 lg:block">
        <OrderSummary
          quote={quote}
          weekLabel={periodLabel}
          mode={delivery.mode}
          packaging={delivery.packaging}
          footer={
            <Button size="lg" className="w-full" onClick={primary.onClick} disabled={primary.disabled} aria-describedby={step === LAST ? "order-check-note" : undefined}>
              {step === LAST && primary.icon}
              {primary.label}
              {step < LAST && primary.icon}
            </Button>
          }
        />
      </aside>

      {/* Phones: total and the next step, always within thumb reach. */}
      <div
        className="fixed inset-x-0 z-30 border-t border-sand-200 bg-cream/95 backdrop-blur-xl lg:hidden"
        style={{ bottom: "calc(63px + env(safe-area-inset-bottom))" }}
      >
        <div className="mx-auto flex max-w-[1120px] items-center gap-4 px-5 py-3">
          <div className="min-w-0 flex-1" aria-live="polite">
            <p key={quote.total} className="animate-fade font-display text-[1.1875rem] font-bold leading-tight text-ink tabular">
              {formatFt(quote.total)}
            </p>
            {quote.minimumShortfall > 0 ? (
              <p className="truncate text-[12.5px] font-medium text-brass">Még {formatFt(quote.minimumShortfall)} a minimumig</p>
            ) : (
              <p className="truncate text-[12.5px] text-muted">
                {quote.mealCount} adag · {orderedDates.length} nap
                {quote.discountAmount > 0 && <span className="text-brass"> · −{formatFt(quote.discountAmount)}</span>}
              </p>
            )}
          </div>
          <Button onClick={primary.onClick} disabled={primary.disabled} className="shrink-0 px-5">
            {step === LAST && primary.icon}
            {step === LAST ? "Ellenőrzés" : primary.label}
            {step < LAST && primary.icon}
          </Button>
        </div>
      </div>

      <DaySheet
        date={openDay}
        chosen={openDay ? (chosen[openDay] ?? []) : []}
        deadline={openDay ? deadlineText(openDay) : ""}
        onToggle={(slot) => openDay && update((prev) => ({ ...prev, [openDay]: sortSlots(toggle(prev[openDay] ?? [], slot)) }))}
        onRemove={() => {
          if (openDay) removeDay(openDay);
          setOpenDay(null);
        }}
        onClose={() => setOpenDay(null)}
      />

      <Sheet
        open={deliveryOpen}
        onClose={() => setDeliveryOpen(false)}
        title="Átvétel"
        description="Csak erre a rendelésre módosítod."
        footer={
          <Button className="w-full" onClick={() => setDeliveryOpen(false)}>
            Kész
          </Button>
        }
      >
        <DeliveryPreferencesForm value={delivery} onChange={setDelivery} errors={errors} showFrequency={orderedDates.length > 1} />
      </Sheet>

      <MealSheet meal={mealDetail?.meal ?? null} when={mealDetail?.when} onClose={() => setMealDetail(null)} />
    </div>
  );
}

/** Review: days collapsed to one line each; open a day to see its meals. */
function ReviewDays({ lines, onMeal }: { lines: OrderLine[]; onMeal: (meal: Meal, when: string) => void }) {
  const dates = [...new Set(lines.map((l) => l.date))];
  return (
    <ul className="mt-3">
      {dates.map((date) => {
        const dayLines = lines.filter((l) => l.date === date);
        const when = `${dayLabel(dayKeyOf(date))}, ${formatDateShort(date)}`;
        return (
          <li key={date} className="border-b border-sand-200 last:border-0">
            <details className="group" open={dates.length === 1}>
              <summary className="press flex cursor-pointer list-none items-center gap-3 py-3.5 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium text-ink">{when}</span>
                  <span className="block text-[13px] text-muted">
                    {dayLines.length} adag
                  </span>
                </span>
                <span className="shrink-0 text-[14px] font-semibold text-ink tabular">
                  {formatFt(dayLines.reduce((s, l) => s + l.lineTotal, 0))}
                </span>
                <ChevronRight className="size-4 shrink-0 text-sand-300 transition-transform duration-200 group-open:rotate-90" aria-hidden />
              </summary>
              <ul className="pb-3">
                {dayLines.map((line) => (
                  <li key={line.slot}>
                    <button
                      type="button"
                      disabled={!line.meal}
                      onClick={() => line.meal && onMeal(line.meal, when)}
                      className="press flex w-full items-baseline gap-3 rounded-lg py-2 pl-3 pr-1 text-left hover:bg-sand-100/60"
                    >
                      <span className="w-[4.5rem] shrink-0 text-[12.5px] text-muted">
                        {MEAL_SLOTS.find((s) => s.id === line.slot)?.label}
                      </span>
                      <span className="min-w-0 flex-1 text-[14px] text-ink">{line.meal?.name ?? "Nincs előírt étkezés"}</span>
                      <span className="shrink-0 text-[13px] text-ink-soft tabular">
                        {line.quantity > 1 ? `${line.quantity} × ` : ""}
                        {formatFt(line.unitPrice)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
