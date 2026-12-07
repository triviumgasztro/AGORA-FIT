import { currentDiet } from "@/data/meal-plan";
import { DELIVERY_TIME_SLOTS, PICKUP_TIME_SLOTS } from "@/data/ordering";
import { isDiscountAllowed, quoteOrder, type OrderInput } from "@/lib/pricing";
import { formatFt } from "@/lib/format";
import { dateStatus, MIN_ORDER_VALUE } from "./rules";
import { isIsoDate, mondayOf } from "./calendar";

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

  if (input.dates.length === 0 || !input.dates.every(isIsoDate)) {
    errors.dates = input.orderType === "napi" ? "Válassz egy napot." : "Válassz ki legalább egy napot.";
  } else if (input.orderType === "napi" && input.dates.length !== 1) {
    errors.dates = "Napi rendelésnél egy napot választhatsz.";
  } else if (input.orderType === "heti" && new Set(input.dates.map(mondayOf)).size !== 1) {
    errors.dates = "Heti rendelésnél a napok ugyanarra a hétre essenek.";
  } else {
    const closed = input.dates.filter((d) => dateStatus(d, now, currentDiet) !== "nyitott");
    if (closed.length > 0) {
      errors.dates = "A kiválasztott napok közül van, amelyikre már lejárt a rendelési határidő, vagy nincs rá érvényes étrend.";
    }
  }

  if (input.slots.length === 0) errors.slots = "Válassz ki legalább egy étkezést.";

  const quote = quoteOrder(input);
  if (!errors.slots && !errors.dates && quote.lines.length === 0) errors.slots = "A kosár üres: válassz ki legalább egy étkezést.";
  if (!errors.dates && !errors.slots && quote.minimumShortfall > 0) {
    errors.minimum = `A minimális rendelési érték ${formatFt(MIN_ORDER_VALUE)}. Még ${formatFt(quote.minimumShortfall)} értékben válassz étkezést.`;
  }

  if (!isDiscountAllowed(input.discount, input.orderType)) {
    errors.discount = "Az előre fizetett kedvezmény csak heti rendelésre érvényes.";
  }
  if (input.discount === "edzoi_ajanlas" && !TRAINER_CODE_RE.test(input.trainerCode ?? "")) {
    errors.trainerCode = "Adj meg egy érvényes ajánlói kódot (4–20 karakter: betű, szám, kötőjel).";
  }

  const slots = input.mode === "kiszallitas" ? DELIVERY_TIME_SLOTS : PICKUP_TIME_SLOTS;
  const slot = slots.find((s) => s.id === input.timeSlotId);
  if (!slot || !slot.available) errors.timeSlot = "Válassz egy szabad idősávot.";

  return errors;
}
