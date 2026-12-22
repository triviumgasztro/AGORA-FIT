"use client";

import { ViewTransition, addTransitionType, startTransition, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ALLERGEN_LABEL } from "@/lib/admin-labels";
import { Check, ChevronLeft, ChevronRight, Send, Store, TriangleAlert, Truck } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Bump } from "@/components/ui/Bump";
import { Sheet } from "@/components/app/Sheet";
import { MealImage, mealTone } from "@/components/meals/MealImage";
import { MEAL_SLOTS, dayLabel, slotLabel } from "@/data/meal-plan";
import { DELIVERY_FREQUENCIES, DELIVERY_TIME_SLOTS, PACKAGING_OPTIONS, PICKUP_TIME_SLOTS, RESTAURANT } from "@/data/ordering";
import type { DeliveryPreferences, MealSlot } from "@/lib/types";
import { formatDateShort, formatFt } from "@/lib/format";
import { addDays, dayKeyOf, isoWeekNumber, mondayOf, todayIso } from "@/lib/ordering/calendar";
import { ORDER_DEADLINE_RULE, daysUntilDeadline, type OrderableDay } from "@/lib/ordering/rules";
import { dietOn, orderedDay, orderWindow, quoteLive, sortLines, type LiveChoice, type LiveQuote, type PricedLine } from "@/lib/ordering/live";
import { validateDeliveryPreferences } from "@/lib/delivery-rules";
import { useNow } from "@/lib/ordering/use-now";
import { ONLINE_PREPAYMENT_AVAILABLE, PREPAID_UNAVAILABLE } from "@/lib/ordering/prepayment";
import { cn } from "@/lib/cn";
import { haptic } from "@/lib/interaction/haptics";
import { useHaptic } from "@/lib/interaction/use-haptic";
import type { DiscountChoice, Dish, OrderContext, QuoteResult } from "@/server/dal/orders";
import { placeMyOrderAction, quoteMyOrderAction } from "@/app/(fiok)/rendeles/actions";
import { DeliveryPreferencesForm } from "../DeliveryPreferencesForm";
import { discountLabel } from "../OrderSummary";
import { DayCell, LAST, STEPS, StepProgress, WEEKDAY_HEADS, dateWithDay, deadlineText, describePeriod, weekRange } from "../OrderParts";
import { DishDetails } from "./DishDetails";
import { LiveDaySheet, orderable, type DayPicks, type Pick } from "./LiveDaySheet";
import { LiveDiscountSelector, type DiscountOption } from "./LiveDiscountSelector";
import { SourceTag } from "./SourceTag";

type Basket = Record<string, DayPicks>;

interface Week {
  id: string;
  from: string;
  to: string;
  weekNumber: number;
  days: OrderableDay[];
}

/** The weeks from this one to the last orderable day; days outside the ordering window are closed. */
function liveWeeks(today: string, span: { first: string; last: string }): Week[] {
  const weeks: Week[] = [];
  for (let monday = mondayOf(today); monday <= span.last; monday = addDays(monday, 7)) {
    const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => ({
      date,
      deadline: addDays(date, -2),
      status: date < span.first ? ("lezarult" as const) : date > span.last ? ("kesobb" as const) : ("nyitott" as const),
    }));
    weeks.push({ id: monday, from: monday, to: addDays(monday, 6), weekNumber: isoWeekNumber(monday), days });
  }
  return weeks;
}

const SEVERITY_LABEL = { intolerancia: "intolerancia", allergia: "allergia", sulyos: "súlyos allergia" } as const;
const PREPAID = "elore_fizetett";
const REFERRAL = "edzoi_ajanlas";

/**
 * The real order (stage 4d) for a signed-in guest: from the approved diet and from the public menu,
 * one dish per meal, priced and checked by the server. The browser only says which meal it wants;
 * the binding price comes from the server before the order can be placed (approved plan, 7 screens).
 */
export function LiveOrderFlow({ ctx }: { ctx: OrderContext }) {
  const router = useRouter();
  const now = useNow();
  // The server's day until the browser's clock is known; a deadline passing while the page is open closes the day.
  const today = now ? todayIso(now) : ctx.today;
  const span = orderWindow(today);
  const weeks = useMemo(() => liveWeeks(today, orderWindow(today)), [today]);

  const [step, setStep] = useState(0);
  const [basket, setBasket] = useState<Basket>({});
  const [defaultSlots, setDefaultSlots] = useState<MealSlot[]>(MEAL_SLOTS.map((s) => s.id));
  const [delivery, setDelivery] = useState<DeliveryPreferences>(ctx.delivery);
  const [discount, setDiscount] = useState<DiscountChoice>("nincs");
  const [code, setCode] = useState("");
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [detail, setDetail] = useState<{ dish: Dish; when: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  // A refusal from the server (price changed, day closed, ...) is felt as well as read.
  useHaptic("warning", serverErrors.length > 0 ? serverErrors : null);
  const [server, setServer] = useState<QuoteResult | null>(null);
  const [acceptRisk, setAcceptRisk] = useState(false);
  const [severeAccepted, setSevereAccepted] = useState(false);
  const [pending, startPending] = useTransition();

  const taken = useMemo(() => new Set(ctx.taken), [ctx.taken]);
  const severe = ctx.allergies.some((a) => a.severity === "sulyos");
  // Every approved diet in the window (consecutive ones too): a day's meals come from the diet in force that day.
  const diets = ctx.diets;
  const diet = diets[0] ?? null;

  const dietMeal = (date: string, slot: MealSlot): Dish | undefined => dietOn(diets, date)?.meals[dayKeyOf(date)]?.[slot];
  const dishOf = (date: string, slot: MealSlot, pick: Pick | undefined): Dish | undefined =>
    pick?.source === "terv" ? dietMeal(date, slot) : pick?.source === "etlap" ? ctx.menu[slot].find((d) => d.recipeId === pick.recipeId) : undefined;
  const isOpen = (date: string) => date >= span.first && date <= span.last;
  /** Meals of a day already ordered (any order); full: every meal that could be ordered that day is ordered. */
  const ordered = (date: string) => orderedDay(date, taken, (slot) => orderable(dietMeal(date, slot)) || ctx.menu[slot].some(orderable));
  const fullyOrdered = (date: string) => ordered(date).full;
  const hasPlanDay = (date: string) => MEAL_SLOTS.some((s) => orderable(dietMeal(date, s.id)) && !taken.has(`${date}|${s.id}`));
  /** The diet's meals of a day the guest gets by tapping it (the usual meals, if orderable and not ordered yet). */
  const planPicks = (date: string, slots: MealSlot[]): DayPicks =>
    Object.fromEntries(slots.filter((s) => orderable(dietMeal(date, s)) && !taken.has(`${date}|${s}`)).map((s) => [s, { source: "terv" } as Pick]));

  // What is in the basket and can still be ordered right now.
  const chosenDates = Object.keys(basket).sort();
  const dates = chosenDates.filter((d) => isOpen(d) && Object.keys(basket[d]).length > 0);
  const closedChosen = chosenDates.filter((d) => !isOpen(d) && Object.keys(basket[d]).length > 0);
  const choices: LiveChoice[] = dates.flatMap((date) =>
    MEAL_SLOTS.flatMap(({ id: slot }) => {
      const pick = basket[date][slot];
      if (!pick || taken.has(`${date}|${slot}`) || !orderable(dishOf(date, slot, pick))) return [];
      return [{ date, slot, source: pick.source, recipeId: pick.source === "etlap" ? pick.recipeId : null }];
    }),
  );
  const lines: PricedLine[] = choices.map((c) => {
    const d = dishOf(c.date, c.slot, c.source === "terv" ? { source: "terv" } : { source: "etlap", recipeId: c.recipeId! })!;
    return { date: c.date, slot: c.slot, source: c.source, recipeId: d.recipeId, name: d.name, unitPrice: d.price!, ingredientCost: null };
  });

  const previewOf = (requested: string[]): LiveQuote =>
    quoteLive({
      lines,
      mode: delivery.mode,
      frequency: delivery.frequency,
      packaging: delivery.packaging,
      pricing: ctx.pricing,
      rules: ctx.rules,
      settings: ctx.settings,
      requested,
      codes: [],
      today,
    });
  const hasRule = (key: string) => ctx.rules.some((r) => r.id === key);
  const prepaidSaving = ONLINE_PREPAYMENT_AVAILABLE && hasRule(PREPAID) ? previewOf([PREPAID]).discountAmount : 0;
  const referralSaving = hasRule(REFERRAL) ? previewOf([REFERRAL]).discountAmount : 0;
  // The browser's estimate; the review shows the server's binding price.
  const preview = previewOf(discount === "elore_fizetett" ? [PREPAID] : discount === "edzoi_ajanlas" && code ? [REFERRAL] : []);
  const quote = step === LAST && server?.quote ? server.quote : preview;

  const request = () => ({
    choices,
    mode: delivery.mode,
    frequency: delivery.frequency,
    packaging: delivery.packaging,
    timeSlotId: delivery.timeSlotId,
    address: delivery.address,
    discount,
    code: discount === "edzoi_ajanlas" || discount === "kupon" ? code : "",
  });

  function update(fn: (prev: Basket) => Basket) {
    setBasket((prev) => fn(prev));
    setErrors({});
    setServer(null);
  }
  function setPick(date: string, slot: MealSlot, pick: Pick | null) {
    update((prev) => {
      const day = { ...(prev[date] ?? {}) };
      if (pick) day[slot] = pick;
      else delete day[slot];
      return { ...prev, [date]: day };
    });
  }
  function pressDay(date: string) {
    // A diet day is added with the usual meals; otherwise (or when already chosen) the day opens.
    if (!(date in basket) && diet && hasPlanDay(date)) {
      const picks = planPicks(date, defaultSlots);
      if (Object.keys(picks).length > 0) return update((prev) => ({ ...prev, [date]: picks }));
    }
    setOpenDay(date);
  }
  function closeDay() {
    // A day left without meals drops out of the order.
    if (openDay && Object.keys(basket[openDay] ?? {}).length === 0) update(({ [openDay]: _gone, ...rest }) => rest); // eslint-disable-line @typescript-eslint/no-unused-vars
    setOpenDay(null);
  }
  function setWeekDays(w: Week, pick: (date: string) => boolean) {
    update((prev) => {
      const next = Object.fromEntries(Object.entries(prev).filter(([d]) => !w.days.some((x) => x.date === d)));
      for (const d of w.days.map((x) => x.date).filter((d) => isOpen(d) && hasPlanDay(d) && pick(d))) next[d] = prev[d] ?? planPicks(d, defaultSlots);
      return next;
    });
  }
  function toggleDefaultSlot(slot: MealSlot) {
    const adding = !defaultSlots.includes(slot);
    setDefaultSlots(MEAL_SLOTS.map((s) => s.id).filter((id) => (id === slot ? adding : defaultSlots.includes(id))));
    update((prev) =>
      Object.fromEntries(
        Object.entries(prev).map(([d, picks]) => {
          const next = { ...picks };
          if (adding && !next[slot]) Object.assign(next, planPicks(d, [slot]));
          if (!adding && next[slot]?.source === "terv") delete next[slot];
          return [d, next];
        }),
      ),
    );
  }

  function goTo(next: number) {
    startTransition(() => {
      addTransitionType(next > step ? "nav-forward" : "nav-back");
      setStep(next);
      setErrors({});
      setServerErrors([]);
    });
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  const deliveryErrorKeys = ["postalCode", "city", "street", "timeSlot"];
  /** The errors with the delivery fields' ones replaced by what `value` has wrong now (none when it is right). */
  const withDeliveryErrors = (prev: Record<string, string>, value: DeliveryPreferences) => {
    const kept = Object.fromEntries(Object.entries(prev).filter(([k]) => !deliveryErrorKeys.includes(k)));
    const now = Object.entries(validateDeliveryPreferences(value)).filter(([k, v]) => v && deliveryErrorKeys.includes(k));
    return { ...kept, ...Object.fromEntries(now) } as Record<string, string>;
  };
  /** "Kész": closes the sheet, back to the order, only when the details are right; otherwise it marks what is wrong. */
  function finishDelivery() {
    const e = withDeliveryErrors(errors, delivery);
    setErrors(e);
    if (!deliveryErrorKeys.some((k) => e[k])) setDeliveryOpen(false);
    else haptic("warning");
  }

  function next() {
    if (step === 0) {
      const e: Record<string, string> = {};
      if (lines.length === 0) e.dates = "Válassz ki legalább egy étkezést.";
      else if (preview.minimumShortfall > 0)
        e.minimum = `A minimális kosárérték ${formatFt(ctx.pricing.minOrderValue)} (az ételek ára kedvezmény előtt). Még ${formatFt(preview.minimumShortfall)} hiányzik.`;
      setErrors(e);
      if (Object.keys(e).length === 0) goTo(1);
      else haptic("warning");
      return;
    }
    // Step 2: the delivery details here, then everything once more on the server, with its prices.
    const e = Object.fromEntries(Object.entries(validateDeliveryPreferences(delivery)).filter(([, v]) => v)) as Record<string, string>;
    if ((discount === "edzoi_ajanlas" || discount === "kupon") && !code.trim()) e.code = discount === "kupon" ? "Add meg a kuponkódot." : "Add meg az edződ ajánlói kódját.";
    setErrors(e);
    if (Object.keys(e).length > 0) {
      haptic("warning");
      if (deliveryErrorKeys.some((k) => e[k])) setDeliveryOpen(true);
      return;
    }
    startPending(async () => {
      const result = await quoteMyOrderAction(request());
      setServer(result);
      if (result.ok && result.quote) {
        setAcceptRisk(false);
        goTo(LAST);
      } else setServerErrors(result.errors);
    });
  }

  function place() {
    if (!server?.quote || !ctx.riskNotice) return;
    const e: Record<string, string> = {};
    if (!acceptRisk) e.risk = "A rendeléshez el kell fogadnod a kockázati tájékoztatót.";
    if (severe && !severeAccepted) e.severe = "Súlyos allergia esetén a külön megerősítés is szükséges.";
    setErrors(e);
    if (Object.keys(e).length > 0) return void haptic("warning");
    const expectedTotal = server.quote.total;
    startPending(async () => {
      const result = await placeMyOrderAction({ ...request(), riskNoticeId: ctx.riskNotice!.id, acceptRisk, acceptSevere: severeAccepted, expectedTotal });
      if (result.ok) {
        router.push(`/rendeleseim/${encodeURIComponent(result.number)}?leadva=1`);
        return;
      }
      setServerErrors(result.errors);
      // A changed price: the new binding price is shown and the guest places the order again.
      if (result.quote) setServer({ ok: true, errors: [], quote: result.quote, discountNote: null, checkedAt: new Date().toISOString() });
    });
  }

  const isDelivery = delivery.mode === "kiszallitas";
  const timeSlot = [...DELIVERY_TIME_SLOTS, ...PICKUP_TIME_SLOTS].find((s) => s.id === delivery.timeSlotId);
  const frequency = DELIVERY_FREQUENCIES.find((f) => f.id === delivery.frequency);
  const packaging = PACKAGING_OPTIONS.find((p) => p.id === delivery.packaging);
  const place_ = isDelivery
    ? `${delivery.address.postalCode} ${delivery.address.city}, ${delivery.address.street}`
    : `${RESTAURANT.name}, ${RESTAURANT.address}`;
  const orderedDates = [...new Set(lines.map((l) => l.date))];
  const periodLabel = describePeriod(orderedDates);
  const earliest = orderedDates[0];
  const deliveryErrors = deliveryErrorKeys.map((k) => errors[k]).filter(Boolean);

  const discountOptions: DiscountOption[] = [
    { id: "nincs", label: "Nincs kedvezmény", description: "Teljes áron rendelek." },
    ...(hasRule(PREPAID)
      ? [
          {
            id: "elore_fizetett" as const,
            label: `${ctx.rules.find((r) => r.id === PREPAID)!.label} · −${Math.round(ctx.rules.find((r) => r.id === PREPAID)!.value * 100)}%`,
            description: "Azokra a hetekre jár, amelyekben legalább 5 napra rendelsz.",
            saving: prepaidSaving || undefined,
            disabled: !ONLINE_PREPAYMENT_AVAILABLE
              ? PREPAID_UNAVAILABLE
              : prepaidSaving > 0
                ? null
                : "Azokra a hetekre jár, amelyekben legalább 5 napra rendelsz – ebben a rendelésben nincs ilyen hét.",
            note: "A kedvezmény feltétele a teljes összeg előre fizetése. Az online fizetés még nincs bekötve: a rendelés „fizetésre vár” állapotban rögzül, a kedvezmény a fizetéssel válik véglegessé.",
          },
        ]
      : []),
    ...(hasRule(REFERRAL)
      ? [
          {
            id: "edzoi_ajanlas" as const,
            label: `${ctx.rules.find((r) => r.id === REFERRAL)!.label} · −${Math.round(ctx.rules.find((r) => r.id === REFERRAL)!.value * 100)}%`,
            description: "A saját edződ ajánlói kódjával.",
            saving: referralSaving || undefined,
            disabled: ctx.trainerLinked ? null : "Akkor választható, ha egy edző meghívásával regisztráltál: csak a saját edződ kódja érvényes.",
            code: { label: "Az edződ ajánlói kódja", placeholder: "pl. SZABO-D-24" },
          },
        ]
      : []),
    { id: "kupon", label: "Kuponkód", description: "Ha kaptál kupont, itt add meg.", code: { label: "Kuponkód", placeholder: "pl. AGORA10" } },
  ];

  const primary =
    step < LAST
      ? { label: pending ? "Ellenőrzés…" : "Tovább", onClick: next, disabled: pending || lines.length === 0, icon: <ChevronRight className="size-[18px]" aria-hidden /> }
      : { label: pending ? "Rögzítés…" : "Rendelés leadása", onClick: place, disabled: pending || !server?.quote, icon: <Send className="size-[17px]" aria-hidden /> };
  const stepMap = { "nav-forward": "nav-forward", "nav-back": "nav-back", default: "none" };

  if (ctx.blockedReason) {
    return (
      <div role="status" className="max-w-2xl rounded-[var(--radius-control)] bg-brass-light px-4 py-3.5 type-body text-[#5f4718]">
        <p className="font-semibold">A rendelés most nem érhető el</p>
        <p className="mt-0.5">{ctx.blockedReason}</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-12 lg:grid-cols-[minmax(0,1fr)_340px]" data-live-order>
      <div className="min-w-0">
        <StepProgress step={step} onSelect={(i) => i !== step && i < LAST && goTo(i)} />

        <ViewTransition key={step} enter={stepMap} exit={stepMap} default="none">
          <div className="pt-8">
            <div className="mb-7 flex items-center gap-1">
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
              <h2 className="type-title text-ink">{STEPS[step].title}</h2>
            </div>

            {/* ------------------------------------------------------ 1. Napok */}
            {step === 0 && (
              <div className="flex flex-col gap-9">
                <p className="type-small -mt-3 leading-relaxed text-muted">
                  {diets.length > 1 ? (
                    <span data-diet-list>
                      Az étrendjeid az alapértelmezettek, mindegyik a maga időszakára:{" "}
                      {diets.map((d, i) => (
                        <span key={d.id}>
                          {i > 0 && ", "}
                          <span className="font-medium text-ink-soft">{d.title}</span> ({d.trainerName}, {formatDateShort(d.validFrom)} – {formatDateShort(d.validTo)})
                        </span>
                      ))}
                      . Egy napra koppintva az aznapi étrend étkezései kerülnek a kosárba. Bármelyik étkezést kérheted helyette az étlapról is.
                    </span>
                  ) : diet ? (
                    <>
                      <span className="font-medium text-ink-soft">{diet.title}</span> ({diet.trainerName}) az alapértelmezett: egy napra koppintva
                      annak étkezései kerülnek a kosárba. Bármelyik étkezést kérheted helyette az étlapról is.
                    </>
                  ) : (
                    <>Koppints egy napra, és étkezésenként válassz az étlapról. A ki nem választott étkezés kimarad a rendelésből.</>
                  )}
                </p>
                <p className="type-small -mt-6 leading-relaxed text-muted" data-allergy-line>
                  {ctx.allergies.length + ctx.dislikes.length > 0 ? (
                    <>
                      Szűrés a megadott adataid szerint:{" "}
                      <span className="text-ink-soft">
                        {[
                          ...ctx.allergies.map((a) => `${ALLERGEN_LABEL[a.allergen].split(" ")[0].toLowerCase()} (${SEVERITY_LABEL[a.severity]})`),
                          ...ctx.dislikes,
                        ].join(", ")}
                      </span>
                      .{" "}
                    </>
                  ) : (
                    <>Nem adtál meg allergiát vagy kerülendő alapanyagot. </>
                  )}
                  <Link href="/profil/allergiak" className="font-medium text-forest-800 hover:underline">
                    {ctx.allergies.length + ctx.dislikes.length > 0 ? "Módosítás" : "Megadom"}
                  </Link>
                </p>
                <section aria-label="Naptár">
                  <div className="grid grid-cols-7 gap-1.5 pb-1 sm:gap-2.5" aria-hidden>
                    {WEEKDAY_HEADS.map((h) => (
                      <span key={h} className="eyebrow text-center">
                        {h}
                      </span>
                    ))}
                  </div>
                  {weeks.map((w) => {
                    const planDays = w.days.filter((d) => d.status === "nyitott" && hasPlanDay(d.date)).map((d) => d.date);
                    const inWeek = planDays.filter((d) => d in basket).length;
                    return (
                      <div key={w.id} className="mt-4" data-week={w.id}>
                        <div className="mb-2.5 flex items-baseline justify-between gap-3">
                          <p className="type-small text-muted">
                            <span className="font-medium text-ink-soft">{w.weekNumber}. hét</span> · {weekRange(w.from, w.to)}
                          </p>
                          {/* Week shortcuts only with a diet: the menu has no preselected meals (approved plan, screen 1). */}
                          {diet && planDays.length > 0 && (
                            <div className="flex shrink-0 gap-1.5">
                              {inWeek > 0 ? (
                                <button type="button" data-haptic="select" className="press h-7 rounded-full bg-white px-3 text-[12.5px] font-medium text-ink-soft shadow-[inset_0_0_0_1px_var(--color-sand-200)] transition-colors hover:text-ink" onClick={() => setWeekDays(w, () => false)}>
                                  Hét törlése
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  data-haptic="select" className="press h-7 rounded-full bg-white px-3 text-[12.5px] font-medium text-ink-soft shadow-[inset_0_0_0_1px_var(--color-sand-200)] transition-colors hover:text-ink"
                                  onClick={() => setWeekDays(w, (d) => !["szombat", "vasarnap"].includes(dayKeyOf(d)))}
                                >
                                  Hétköznapok
                                </button>
                              )}
                              {inWeek < planDays.length && (
                                <button type="button" data-haptic="select" className="press h-7 rounded-full bg-forest-800 px-3 text-[12.5px] font-medium text-cream" onClick={() => setWeekDays(w, () => true)}>
                                  Teljes hét
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="grid grid-cols-7 justify-items-center gap-1.5 sm:gap-2.5">
                          {w.days.map((d) => {
                            const count = d.status === "nyitott" ? Object.keys(basket[d.date] ?? {}).length : 0;
                            return (
                              <DayCell
                                key={d.date}
                                day={d}
                                today={today}
                                chosen={count > 0}
                                mealCount={count}
                                ordered={d.status === "nyitott" ? ordered(d.date) : undefined}
                                onPress={() => pressDay(d.date)}
                              />
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                  {errors.dates && <p className="type-small mt-3 text-danger">{errors.dates}</p>}
                  {weeks.some((w) => w.days.some((d) => d.status === "nyitott" && fullyOrdered(d.date))) && (
                    <p className="type-small mt-4 flex items-start gap-2 leading-relaxed text-muted" data-ordered-legend>
                      <span aria-hidden className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-forest-800 text-cream">
                        <Check className="size-2.5" strokeWidth={3} />
                      </span>
                      <span>
                        <span className="font-medium text-ink-soft">Megrendelve:</span> ezekre a napokra már minden étkezést megrendeltél, újabb rendelés
                        nem adható le. A rendeléseidet a{" "}
                        <Link href="/rendeleseim" className="font-medium text-forest-800 hover:underline">
                          Rendeléseim
                        </Link>{" "}
                        oldalon látod.
                      </span>
                    </p>
                  )}
                  <p className="type-small mt-5 leading-relaxed text-muted">
                    {earliest && now ? (
                      <span className="font-medium text-ink-soft">
                        Határidő: {deadlineText(earliest)}
                        {daysUntilDeadline(earliest, now) === 0 && " – ma éjfélkor zárul"}.{" "}
                      </span>
                    ) : null}
                    {ORDER_DEADLINE_RULE} Legfeljebb 4 hétre előre rendelhetsz.
                  </p>
                </section>

                {closedChosen.length > 0 && (
                  <p role="status" className="rounded-[var(--radius-control)] bg-brass-light px-4 py-3 type-small text-[#5f4718]">
                    <span className="font-semibold">Lejárt a határidő.</span> Erre a napra már nem lehet rendelni, ezért kikerült a rendelésből:{" "}
                    {closedChosen.map(dateWithDay).join(", ")}.
                  </p>
                )}

                {diet && (
                  <fieldset>
                    <legend className="type-title flex w-full items-baseline justify-between gap-3 text-ink">
                      Étkezések minden napra
                      <span className="type-small font-sans text-muted tabular">{defaultSlots.length} / 5</span>
                    </legend>
                    <p className="type-small mt-1 text-muted">Az étrendből kért étkezések minden kiválasztott napra; napokra lebontva a napra koppintva szabhatod.</p>
                    <div className="mt-4 grid grid-cols-5 gap-2 sm:flex sm:gap-5">
                      {MEAL_SLOTS.map((s) => {
                        const on = defaultSlots.includes(s.id);
                        return (
                          <label key={s.id} data-haptic="select" className="press flex min-w-0 cursor-pointer flex-col items-center gap-1.5 rounded-2xl has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-forest-700 sm:w-16">
                            <input type="checkbox" name="slots" value={s.id} checked={on} onChange={() => toggleDefaultSlot(s.id)} className="sr-only" />
                            <span className="relative">
                              <MealImage
                                src={undefined}
                                alt=""
                                slot={s.id}
                                sizes="60px"
                                className={cn(
                                  "size-[52px] rounded-full transition-[opacity,box-shadow] duration-200 sm:size-[58px]",
                                  on ? "shadow-[0_0_0_2px_var(--color-cream),0_0_0_3.5px_var(--color-forest-800)]" : "opacity-50 shadow-[0_0_0_2px_var(--color-cream),0_0_0_3px_var(--color-sand-200)]",
                                )}
                              />
                              {on && (
                                <span aria-hidden className="absolute -bottom-px -right-px flex size-5 animate-pop items-center justify-center rounded-full bg-forest-800 text-cream shadow-[0_0_0_2px_var(--color-cream)]">
                                  <Check className="size-3" strokeWidth={2.6} />
                                </span>
                              )}
                            </span>
                            <span className={cn("text-[12.5px] font-medium leading-tight", on ? "text-ink" : "text-muted")}>{s.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                )}

                {dates.length > 0 && (
                  <section aria-labelledby="basket-title">
                    <div className="mb-1 flex items-baseline justify-between gap-3">
                      <h3 id="basket-title" className="type-title text-ink">
                        Kosár · {orderedDates.length} nap, {lines.length} adag
                      </h3>
                      <button type="button" onClick={() => update(() => ({}))} className="press type-small font-medium text-forest-800 hover:underline">
                        Ürítés
                      </button>
                    </div>
                    <ul>
                      {dates.map((date) => {
                        const dayLines = lines.filter((l) => l.date === date);
                        return (
                          <li key={date} className="border-b border-sand-200/70 last:border-0">
                            <button type="button" onClick={() => setOpenDay(date)} className="press flex w-full items-center gap-3 py-3 text-left">
                              <span className="min-w-0 flex-1">
                                <span className="type-body block font-medium text-ink">{dateWithDay(date).replace(/^./, (c) => c.toUpperCase())}</span>
                                <span className="type-small block text-muted">
                                  {dayLines.map((l) => `${slotLabel(l.slot)}${l.source === "etlap" ? " (étlap)" : ""}`).join(", ")}
                                </span>
                              </span>
                              <span className="type-small shrink-0 font-medium text-ink tabular">{formatFt(dayLines.reduce((s, l) => s + l.unitPrice, 0))}</span>
                              <ChevronRight className="size-4 shrink-0 text-sand-300" aria-hidden />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}
                {errors.minimum && <p className="type-small -mt-6 text-danger">{errors.minimum}</p>}

                <p className="type-small leading-relaxed text-muted">
                  Egy étkezéshez egy étel tartozhat. A minimális rendelési érték {formatFt(ctx.pricing.minOrderValue)} (az ételek ára, kedvezmény
                  előtt). Minden árat és kedvezményt a szerver számol az aktuális árazás szerint.
                </p>
              </div>
            )}

            {/* --------------------------------------- 2. Átvétel és kedvezmény */}
            {step === 1 && (
              <div className="flex flex-col gap-10">
                <section aria-labelledby="fulfilment-title">
                  <h3 id="fulfilment-title" className="eyebrow mb-2.5">
                    Átvétel
                  </h3>
                  <button type="button" onClick={() => setDeliveryOpen(true)} className="lift surface flex w-full items-center gap-4 p-[18px] text-left">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-forest-50 text-forest-800">
                      {isDelivery ? <Truck className="size-5" strokeWidth={1.5} aria-hidden /> : <Store className="size-5" strokeWidth={1.5} aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="type-body block font-medium text-ink">
                        {isDelivery ? "Kiszállítás" : "Személyes átvétel"} <span className="whitespace-nowrap tabular">· {timeSlot?.label ?? "nincs idősáv"}</span>
                      </span>
                      <span className="type-small mt-0.5 block truncate text-muted">{isDelivery && !delivery.address.street ? "Add meg a szállítási címet" : place_}</span>
                      <span className="type-small block text-muted">
                        {packaging?.label}
                        {orderedDates.length > 1 && frequency ? ` · ${frequency.label.toLowerCase()}` : ""}
                      </span>
                    </span>
                    <span className="type-small shrink-0 font-medium text-forest-800">Módosítás</span>
                  </button>
                  {deliveryErrors.length > 0 && <p className="type-small mt-2 text-danger">{deliveryErrors.join(" ")}</p>}
                  <p className="type-small mt-2.5 text-muted">A mentett beállításaidat töltöttük be; itt csak erre a rendelésre módosítod.</p>
                </section>

                <section aria-labelledby="discount-title">
                  <h3 id="discount-title" className="eyebrow mb-2">
                    Kedvezmény · egy választható
                  </h3>
                  <LiveDiscountSelector
                    options={discountOptions}
                    value={discount}
                    onChange={(id) => {
                      setDiscount(id);
                      setErrors({});
                      setServerErrors([]);
                      setServer(null);
                    }}
                    code={code}
                    onCodeChange={(c) => {
                      setCode(c);
                      setServerErrors([]);
                    }}
                    codeError={errors.code}
                  />
                </section>
                {serverErrors.length > 0 && <ErrorBox errors={serverErrors} />}
              </div>
            )}

            {/* --------------------------------------------------- 3. Áttekintés */}
            {step === LAST && server?.quote && (
              <div className="flex flex-col gap-9">
                <div>
                  <p className="eyebrow">{periodLabel}</p>
                  <p key={quote.total} className="animate-fade mt-2.5 tabular">
                    <span className="type-display text-[2.75rem] leading-none text-ink">{formatFt(quote.total).replace(/\s*Ft$/, "")}</span>{" "}
                    <span className="type-title text-muted">Ft</span>
                  </p>
                  <p className="type-small mt-2 text-muted">
                    {quote.mealCount} adag · {quote.dayCount} nap · {isDelivery ? "kiszállítás" : "személyes átvétel"} {timeSlot?.label ?? ""}
                  </p>
                </div>

                <dl>
                  {[
                    { label: isDelivery ? "Kiszállítás" : "Személyes átvétel", value: `${place_} · ${timeSlot?.label ?? "—"}` },
                    ...(quote.dayCount > 1 ? [{ label: "Gyakoriság", value: frequency?.label ?? "—" }] : []),
                    { label: "Csomagolás", value: packaging?.label ?? "—" },
                    {
                      label: "Kedvezmény",
                      value: quote.discounts.length === 0 ? "Nincs" : quote.discounts.map((d) => d.label).join(", ") + (discount !== "elore_fizetett" && code ? ` (${code})` : ""),
                    },
                  ].map((row) => (
                    <div key={row.label} className="flex items-start gap-4 border-b border-sand-200/70 py-3 first:pt-0 last:border-0">
                      <div className="min-w-0 flex-1">
                        <dt className="type-small text-muted">{row.label}</dt>
                        <dd className="type-body mt-0.5 text-ink">{row.value}</dd>
                      </div>
                      <button type="button" onClick={() => goTo(1)} className="press type-small shrink-0 pt-0.5 font-medium text-forest-800 hover:underline">
                        Módosítás
                      </button>
                    </div>
                  ))}
                </dl>
                {server.discountNote && <p className="type-small -mt-6 text-[#6b5326]">{server.discountNote}</p>}

                <section aria-labelledby="lines-title">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 id="lines-title" className="type-title text-ink">
                      Étkezések · {quote.mealCount} adag
                    </h3>
                    <button type="button" onClick={() => goTo(0)} className="press type-small shrink-0 font-medium text-forest-800 hover:underline">
                      Módosítás
                    </button>
                  </div>
                  <p className="type-small mt-1 text-muted">Minden tételnél látszik, honnan származik. Koppints egy étkezésre az allergénekért és az összetevőkért.</p>
                  <LiveReviewDays
                    lines={quote.lines}
                    onMeal={(l) => {
                      const d = dishOf(l.date, l.slot, l.source === "terv" ? { source: "terv" } : { source: "etlap", recipeId: l.recipeId! });
                      if (d) setDetail({ dish: d, when: dateWithDay(l.date) });
                    }}
                  />
                </section>

                <Totals quote={quote} isDelivery={isDelivery} />

                {/* Every allergy warning of the chosen meals, once more, before the risk notice: none is only in a sheet. */}
                {(() => {
                  const warned = sortLines(quote.lines)
                    .map((l) => ({ l, d: dishOf(l.date, l.slot, l.source === "terv" ? { source: "terv" } : { source: "etlap", recipeId: l.recipeId! }) }))
                    .filter((x) => (x.d?.warnings.length ?? 0) > 0);
                  if (warned.length === 0) return null;
                  return (
                    <section aria-labelledby="warn-title" className="rounded-[var(--radius-control)] bg-brass-light px-3.5 py-3 text-[#5f4718]" data-order-warnings>
                      <h3 id="warn-title" className="type-small flex items-center gap-2 font-semibold">
                        <TriangleAlert className="size-4 shrink-0 text-brass" strokeWidth={1.8} aria-hidden /> Allergiás figyelmeztetések a kiválasztott étkezésekhez
                      </h3>
                      <ul className="type-small mt-2 flex flex-col gap-1.5">
                        {warned.map(({ l, d }) => (
                          <li key={`${l.date}-${l.slot}`}>
                            <span className="font-medium">
                              {formatDateShort(l.date)} · {slotLabel(l.slot)}: {l.name}
                            </span>{" "}
                            – {d!.warnings.join(" · ")}
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })()}

                {/* The risk notice before every order (D14, approved plan screen 7); the severe-allergy confirmation separately. */}
                <section aria-labelledby="risk-title" className="flex flex-col gap-3">
                  <h3 id="risk-title" className="eyebrow">
                    Kockázati tájékoztató · {ctx.riskNotice?.version}
                  </h3>
                  <p className="type-small whitespace-pre-line leading-relaxed text-ink-soft">{ctx.riskNotice?.text}</p>
                  <label className="press flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] bg-sand-100 px-3.5 py-3 type-small text-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-forest-700">
                    <input type="checkbox" name="acceptRisk" checked={acceptRisk} onChange={(e) => setAcceptRisk(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-forest-800)]" />
                    <span>Elolvastam és elfogadom a kockázati tájékoztatót.</span>
                  </label>
                  {errors.risk && <p className="type-small text-danger">{errors.risk}</p>}
                  {severe && (
                    <>
                      <label className="press flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] bg-brass-light px-3.5 py-3 type-small text-[#5f4718] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-forest-700">
                        <input type="checkbox" name="acceptSevere" checked={severeAccepted} onChange={(e) => setSevereAccepted(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-forest-800)]" />
                        <span>
                          <b className="font-semibold">Súlyos allergia – külön megerősítés.</b> {ctx.riskNotice?.severeText}
                        </span>
                      </label>
                      {errors.severe && <p className="type-small text-danger">{errors.severe}</p>}
                    </>
                  )}
                </section>

                {serverErrors.length > 0 && <ErrorBox errors={serverErrors} />}

                <p id="order-place-note" className="type-small leading-relaxed text-muted">
                  A rendelés leadásakor a szerver mindent újra ellenőriz, és az itt látható árakkal rögzíti. Fizetés most nem történik: a rendelés
                  „fizetésre vár” állapotban kerül az AGORA-hoz.
                </p>
              </div>
            )}
          </div>
        </ViewTransition>

        <div aria-hidden className="h-24 lg:hidden" />
      </div>

      {/* Large screens: the summary beside the steps. */}
      <aside className="hidden lg:sticky lg:top-10 lg:block">
        <div className="surface p-6">
          <p className="eyebrow">Összesítő · {quote.mealCount} adag</p>
          <p className="type-title mt-1 text-ink">{periodLabel}</p>
          <div className="mt-4 border-t border-sand-200 pt-2">
            <Totals quote={quote} isDelivery={isDelivery} compact />
          </div>
          {quote.minimumShortfall > 0 && lines.length > 0 && (
            <p className="mt-3 rounded-[var(--radius-control)] bg-brass-light px-3.5 py-3 type-small text-[#5f4718]" role="status">
              Minimális rendelési érték: <strong className="font-semibold">{formatFt(ctx.pricing.minOrderValue)}</strong>. Még{" "}
              <strong className="font-semibold tabular">{formatFt(quote.minimumShortfall)}</strong> hiányzik.
            </p>
          )}
          <p className="type-small mt-3 text-muted">{step === LAST ? "A szerver által számolt végösszeg." : "Becsült összeg; a kódos kedvezményt a szerver ellenőrzi."}</p>
          <Button size="lg" className="mt-5 w-full" onClick={primary.onClick} disabled={primary.disabled}>
            {step === LAST && primary.icon}
            {primary.label}
            {step < LAST && primary.icon}
          </Button>
        </div>
      </aside>

      {/* Phones: total and the next step, within thumb reach. */}
      <div className="fixed inset-x-0 z-30 border-t border-sand-300/50 bg-cream/95 backdrop-blur-xl lg:hidden" style={{ bottom: "calc(63px + env(safe-area-inset-bottom))" }}>
        <div className="mx-auto flex max-w-[1120px] items-center gap-4 px-5 py-3">
          <div className="min-w-0 flex-1" aria-live="polite">
            <p className="type-title text-ink tabular">
              <Bump value={quote.total} className="origin-left">
                {formatFt(quote.total)}
              </Bump>
            </p>
            {quote.minimumShortfall > 0 && lines.length > 0 ? (
              <p className="type-small truncate font-medium text-brass-ink">Még {formatFt(quote.minimumShortfall)} a minimumig</p>
            ) : (
              <p className="type-small truncate text-muted">
                {quote.mealCount} adag · {orderedDates.length} nap
                {quote.discountAmount > 0 && <span className="text-brass-ink"> · −{formatFt(quote.discountAmount)}</span>}
              </p>
            )}
          </div>
          <Button onClick={primary.onClick} disabled={primary.disabled} className="shrink-0 px-5">
            {step === LAST && primary.icon}
            {step === LAST ? (pending ? "Rögzítés…" : "Leadás") : primary.label}
            {step < LAST && primary.icon}
          </Button>
        </div>
      </div>

      <LiveDaySheet
        key={openDay ?? "none"}
        date={openDay}
        deadline={openDay ? deadlineText(openDay) : ""}
        picks={openDay ? (basket[openDay] ?? {}) : {}}
        dietMeal={(slot) => (openDay ? dietMeal(openDay, slot) : undefined)}
        menu={ctx.menu}
        taken={(slot) => !!openDay && taken.has(`${openDay}|${slot}`)}
        severe={severe}
        severeText={ctx.riskNotice?.severeText ?? ""}
        severeAccepted={severeAccepted}
        onSevereAccepted={setSevereAccepted}
        onSet={(slot, pick) => openDay && setPick(openDay, slot, pick)}
        onRemoveDay={() => openDay && update(({ [openDay]: _gone, ...rest }) => rest)} // eslint-disable-line @typescript-eslint/no-unused-vars
        onClose={closeDay}
      />

      <Sheet
        open={deliveryOpen}
        onClose={() => setDeliveryOpen(false)}
        title="Átvétel"
        description="Csak erre a rendelésre módosítod."
        footer={
          <Button className="w-full" onClick={finishDelivery}>
            Kész
          </Button>
        }
      >
        <DeliveryPreferencesForm
          value={delivery}
          onChange={(v) => {
            setDelivery(v);
            setServer(null);
            setServerErrors([]);
            // Errors already shown follow the typing: a field that is right now is no longer marked.
            setErrors((prev) => (deliveryErrorKeys.some((k) => prev[k]) ? withDeliveryErrors(prev, v) : prev));
          }}
          errors={errors}
          showFrequency={orderedDates.length > 1}
          prices={{ deliveryFeePerDrop: ctx.pricing.deliveryFeePerDrop, packagingPerMeal: ctx.pricing.packagingPerMeal }}
        />
      </Sheet>

      <Sheet open={detail !== null} onClose={() => setDetail(null)} title={detail?.dish.name ?? ""} bare>
        {detail && <DishDetails dish={detail.dish} when={detail.when} />}
      </Sheet>
    </div>
  );
}

function ErrorBox({ errors }: { errors: string[] }) {
  return (
    <div role="alert" className="type-small rounded-[1.25rem] bg-brass-light px-4 py-3 text-[#5f4718]">
      <p className="font-semibold">A rendelés így nem adható le</p>
      <ul className="mt-1 list-disc pl-4">
        {errors.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
    </div>
  );
}

function Totals({ quote, isDelivery, compact = false }: { quote: LiveQuote; isDelivery: boolean; compact?: boolean }) {
  const rows: [string, string][] = [
    [`Ételek (${quote.mealCount} adag)`, formatFt(quote.mealsSubtotal)],
    ...(quote.packagingTotal > 0 ? [["Csomagolás", formatFt(quote.packagingTotal)] as [string, string]] : []),
    [isDelivery ? `Kiszállítás (${quote.dropCount} alkalom)` : "Személyes átvétel", quote.deliveryTotal ? formatFt(quote.deliveryTotal) : "Ingyenes"],
    ...quote.discounts.map((d) => [discountLabel(d, quote.mealsSubtotal), `−${formatFt(d.amount)}`] as [string, string]),
  ];
  return (
    <dl className={cn(compact ? "type-small" : "type-body border-t border-sand-200 pt-3")}>
      {rows.map(([label, value]) => (
        <div key={label} className={cn("flex items-baseline justify-between gap-4", compact ? "py-1.5" : "py-[7px]")}>
          <dt className="text-ink-soft">{label}</dt>
          <dd className={cn("shrink-0 font-medium tabular", value.startsWith("−") ? "text-brass-ink" : "text-ink")}>{value}</dd>
        </div>
      ))}
      <div className="mt-2 flex items-baseline justify-between gap-4 border-t border-sand-200 pt-3">
        <dt className="font-medium text-ink">Végösszeg</dt>
        <dd className={cn("whitespace-nowrap text-forest-800 tabular", compact ? "type-display" : "type-title")} data-total={quote.total}>
          <Bump value={quote.total} className="origin-right">
            {formatFt(quote.total)}
          </Bump>
        </dd>
      </div>
    </dl>
  );
}

/** Review: one line per day (a dot per meal), opened to show each meal with its source and price. */
function LiveReviewDays({ lines, onMeal }: { lines: PricedLine[]; onMeal: (line: PricedLine) => void }) {
  const sorted = sortLines(lines);
  const dates = [...new Set(sorted.map((l) => l.date))];
  return (
    <ul className="mt-3">
      {dates.map((date) => {
        const dayLines = sorted.filter((l) => l.date === date);
        return (
          <li key={date} className="border-b border-sand-200/70 last:border-0" data-review-day={date}>
            <details className="group" open={dates.length <= 2}>
              <summary className="press flex cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">
                  <span className="type-body block font-medium text-ink">
                    {dayLabel(dayKeyOf(date))}, {formatDateShort(date)}
                  </span>
                  <span className="type-small block text-muted">{dayLines.length} étkezés</span>
                </span>
                <span aria-hidden className="flex gap-1">
                  {dayLines.map((l) => (
                    <i key={l.slot} className="size-[9px] rounded-full" style={{ background: mealTone(l.slot) }} />
                  ))}
                </span>
                <span className="type-small w-[4.75rem] shrink-0 text-right font-medium text-ink tabular">{formatFt(dayLines.reduce((s, l) => s + l.unitPrice, 0))}</span>
                <ChevronRight className="size-4 shrink-0 text-sand-300 transition-transform duration-200 group-open:rotate-90" aria-hidden />
              </summary>
              <ul className="pb-3">
                {dayLines.map((line) => (
                  <li key={line.slot}>
                    <button type="button" onClick={() => onMeal(line)} className="press flex w-full items-center gap-3 rounded-2xl py-1.5 pl-1 pr-1 text-left hover:bg-sand-100/60">
                      <MealImage src={undefined} alt="" slot={line.slot} sizes="40px" className="size-10 shrink-0 rounded-xl" />
                      <span className="min-w-0 flex-1">
                        <span className="type-small flex items-center gap-2 text-muted">
                          {slotLabel(line.slot)} · 1 adag <SourceTag source={line.source} />
                        </span>
                        <span className="block type-body leading-snug text-ink">{line.name}</span>
                      </span>
                      <span className="type-small shrink-0 text-ink-soft tabular">{formatFt(line.unitPrice)}</span>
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
