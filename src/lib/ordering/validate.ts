import { currentDiet } from "@/data/meal-plan";
import { DELIVERY_TIME_SLOTS, PICKUP_TIME_SLOTS } from "@/data/ordering";
import { quoteOrder, type OrderInput } from "@/lib/pricing";
import { formatFt } from "@/lib/format";
import { dateStatus, MIN_ORDER_VALUE } from "./rules";
import { isIsoDate, todayIso } from "./calendar";
import { ONLINE_PREPAYMENT_AVAILABLE, PREPAID_UNAVAILABLE } from "./prepayment";

export const TRAINER_CODE_RE = /^[A-Z0-9-]{4,20}$/;

export type OrderErrorKey = "dates" | "slots" | "minimum" | "discount" | "trainerCode" | "timeSlot";

/**
 * Checks an order against the business rules. Used in the browser for
 * immediate feedback and again on the server, with the server's own clock.
 */
export function validateOrder(
  input: OrderInput & { timeSlotId: string; trainerCode?: string },
  now: Date | number,
): Partial<Record<OrderErrorKey, string>> {
  const errors: Partial<Record<OrderErrorKey, string>> = {};
  const dates = [...new Set(input.items.map((i) => i.date))];

  if (input.items.length === 0) {
    errors.slots = "A kosár üres: válassz ki legalább egy étkezést.";
  } else if (!dates.every(isIsoDate)) {
    errors.dates = "Hibás dátum a rendelésben.";
  } else {
    const closed = dates.filter((d) => dateStatus(d, now, currentDiet) !== "nyitott");
    if (closed.length > 0) {
      errors.dates =
        "A kiválasztott napok közül van, amelyikre már lejárt a rendelési határidő, még nem nyílt meg a rendelés, vagy nincs rá érvényes étrend.";
    }
  }

  const quote = quoteOrder(input, todayIso(now));
  if (!errors.dates && !errors.slots && quote.minimumShortfall > 0) {
    errors.minimum = `A minimális kosárérték ${formatFt(MIN_ORDER_VALUE)}. Még ${formatFt(quote.minimumShortfall)} értékben válassz étkezést.`;
  }

  if (input.discount === "elore_fizetett" && !ONLINE_PREPAYMENT_AVAILABLE) {
    errors.discount = PREPAID_UNAVAILABLE;
  } else if (input.discount === "elore_fizetett" && !errors.slots && quote.discounts.length === 0) {
    errors.discount =
      quote.notAppliedDiscounts[0]?.reason === "A rendelés nem felel meg a kedvezmény feltételeinek."
        ? "Az előre fizetett heti kedvezmény azokra a hetekre jár, amelyekben legalább 5 napra rendelsz."
        : (quote.notAppliedDiscounts[0]?.reason ?? "Ez a kedvezmény erre a rendelésre nem érvényes.");
  }
  if (input.discount === "edzoi_ajanlas" && !TRAINER_CODE_RE.test(input.trainerCode ?? "")) {
    errors.trainerCode = "Adj meg egy érvényes ajánlói kódot (4–20 karakter: betű, szám, kötőjel).";
  }

  const slots = input.mode === "kiszallitas" ? DELIVERY_TIME_SLOTS : PICKUP_TIME_SLOTS;
  const slot = slots.find((s) => s.id === input.timeSlotId);
  if (!slot || !slot.available) errors.timeSlot = "Válassz egy szabad idősávot.";

  return errors;
}
