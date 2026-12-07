import type { DeliveryFrequency, DiscountId, MealSlot, PackagingId } from "@/lib/types";
import { PREPAID_WEEKLY_RULE, TRAINER_REFERRAL_RULE } from "./discounts";

/*
 * SAMPLE CONFIGURATION – prices, slots and options for the frontend preview.
 * Final values are to be confirmed by AGORA Étterem és Kávézó.
 */

/** Price of one prepared meal by meal slot (HUF, gross). */
export const MEAL_PRICES: Record<MealSlot, number> = {
  reggeli: 2290,
  tizorai: 1190,
  ebed: 3490,
  uzsonna: 1190,
  vacsora: 3190,
};

export const DELIVERY_FEE_PER_DROP = 990;

export const RESTAURANT = {
  name: "AGORA Étterem és Kávézó",
  // Placeholder address – replace with the restaurant's real address.
  address: "1052 Budapest, Minta utca 1.",
  pickupHours: "Hétfő–vasárnap 7:00 – 20:00",
};

export interface TimeSlot {
  id: string;
  label: string;
  period: string;
  /** SAMPLE – real availability will come from the kitchen's capacity planning. */
  available: boolean;
}

export const DELIVERY_TIME_SLOTS: TimeSlot[] = [
  { id: "reggel-6-8", label: "6:00 – 8:00", period: "Reggel", available: true },
  { id: "reggel-8-10", label: "8:00 – 10:00", period: "Délelőtt", available: true },
  { id: "este-17-19", label: "17:00 – 19:00", period: "Este", available: true },
  { id: "este-19-21", label: "19:00 – 21:00", period: "Este", available: false },
];

export const PICKUP_TIME_SLOTS: TimeSlot[] = [
  { id: "atvetel-7-9", label: "7:00 – 9:00", period: "Reggel", available: true },
  { id: "atvetel-11-14", label: "11:00 – 14:00", period: "Napközben", available: true },
  { id: "atvetel-17-20", label: "17:00 – 20:00", period: "Este", available: true },
];

export const DELIVERY_FREQUENCIES: {
  id: DeliveryFrequency;
  label: string;
  description: string;
}[] = [
  {
    id: "naponta",
    label: "Naponta",
    description: "Minden nap frissen, az aznapi étkezésekkel.",
  },
  {
    id: "ketnaponta",
    label: "Kétnaponta",
    description: "Egy alkalommal két nap étkezéseit hozzuk.",
  },
  {
    id: "hetente_ketszer",
    label: "Hetente kétszer",
    description: "Hétfőn és csütörtökön, a következő napok adagjaival.",
  },
];

export const PACKAGING_OPTIONS: {
  id: PackagingId;
  label: string;
  description: string;
  pricePerMeal: number;
}[] = [
  {
    id: "komposztalhato",
    label: "Komposztálható papírdoboz",
    description: "Egyszer használatos, lebomló csomagolás.",
    pricePerMeal: 0,
  },
  {
    id: "visszavalthato",
    label: "Visszaváltható üvegdoboz",
    description: "Mikrózható, sütőálló üveg. A dobozokat a következő szállításkor visszavesszük.",
    pricePerMeal: 150,
  },
];

export const DISCOUNTS: {
  id: DiscountId;
  label: string;
  description: string;
  rate: number;
}[] = [
  {
    id: "nincs",
    label: "Nem kérek kedvezményt",
    description: "Teljes áron rendelek.",
    rate: 0,
  },
  {
    id: "elore_fizetett",
    label: "Előre fizetett heti rendelés",
    description: `Előre fizetve, azokra a hetekre, amelyekben legalább ${PREPAID_WEEKLY_RULE.conditions?.minDaysPerWeek ?? 1} napra rendelsz.`,
    rate: PREPAID_WEEKLY_RULE.value,
  },
  {
    id: "edzoi_ajanlas",
    label: "Személyi edzői ajánlás",
    description: "Személyi edződ ajánlására érkeztél, az ajánlói kóddal.",
    rate: TRAINER_REFERRAL_RULE.value,
  },
];
