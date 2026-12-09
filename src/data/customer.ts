import type { DeliveryPreferences } from "@/lib/types";

/** SAMPLE DATA – logged-in customer for the frontend preview. */
export const customer = {
  firstName: "Eszter",
  lastName: "Kovács",
  email: "kovacs.eszter@example.hu",
  phone: "+36 30 123 4567",
  memberSince: "2026-09-02",
};

export const customerFullName = `${customer.lastName} ${customer.firstName}`;

/** The fixed "today" of the preview, so the sample data stays consistent. */
export const PREVIEW_TODAY = { iso: "2026-12-07", day: "hetfo" as const };

export const savedDeliveryPreferences: DeliveryPreferences = {
  mode: "kiszallitas",
  address: {
    postalCode: "1137",
    city: "Budapest",
    street: "Pozsonyi út 24., 3. emelet 12.",
    note: "Kapucsengő: 312. Kérem, hívjanak érkezés előtt.",
  },
  timeSlotId: "reggel-6-8",
  frequency: "ketnaponta",
  packaging: "komposztalhato",
};

/** SAMPLE DATA – the customer's current order for this week. */
export const currentOrder = {
  id: "AF-2026-0412",
  weekFrom: "2026-12-07",
  weekTo: "2026-12-13",
  status: "Folyamatban",
  nextDelivery: {
    date: "2026-12-07",
    weekday: "Hétfő",
    window: "6:00 – 8:00",
    covers: "Hétfő és kedd – 10 étkezés",
  },
  mealsCount: 35,
  discount: "elore_fizetett" as const,
};

/** SAMPLE DATA – previously uploaded diets. */
export const uploadedDiets = [
  {
    id: "d3",
    fileName: "Kovacs_Eszter_etrend_2fazis.pdf",
    title: "Szálkásító étrend – 2. fázis",
    trainer: "Szabó Dániel",
    uploadedAt: "2026-12-01",
    status: "jovahagyva" as const,
  },
  {
    id: "d2",
    fileName: "etrend_1fazis_november.pdf",
    title: "Szálkásító étrend – 1. fázis",
    trainer: "Szabó Dániel",
    uploadedAt: "2026-11-02",
    status: "lejart" as const,
  },
];

export type OrderStatus = "folyamatban" | "teljesitve" | "lemondva";
export type PaymentStatus = "fizetve" | "fizetesre_var" | "visszateritesre_var" | "visszateritve";

export interface PastOrder {
  id: string;
  placedAt: string;
  from: string;
  to: string;
  type: "napi" | "heti";
  meals: number;
  mode: "kiszallitas" | "szemelyes_atvetel";
  discount: "nincs" | "elore_fizetett" | "edzoi_ajanlas";
  total: number;
  status: OrderStatus;
  payment: PaymentStatus;
  paymentMethod: string;
}

/**
 * SAMPLE DATA – order history with payment status. Real orders and payment
 * states will come from the database and the payment provider.
 */
export const orderHistory: PastOrder[] = [
  {
    id: "AF-2026-0412",
    placedAt: "2026-12-04",
    from: "2026-12-07",
    to: "2026-12-13",
    type: "heti",
    meals: 35,
    mode: "kiszallitas",
    discount: "elore_fizetett",
    total: 75465,
    status: "folyamatban",
    payment: "fizetve",
    paymentMethod: "Bankkártya",
  },
  {
    id: "AF-2026-0405",
    placedAt: "2026-12-02",
    from: "2026-12-05",
    to: "2026-12-05",
    type: "napi",
    meals: 3,
    mode: "szemelyes_atvetel",
    discount: "edzoi_ajanlas",
    total: 7173,
    status: "teljesitve",
    payment: "fizetve",
    paymentMethod: "Átvételkor, bankkártyával",
  },
  {
    id: "AF-2026-0391",
    placedAt: "2026-11-27",
    from: "2026-11-30",
    to: "2026-12-06",
    type: "heti",
    meals: 25,
    mode: "kiszallitas",
    discount: "nincs",
    total: 58310,
    status: "teljesitve",
    payment: "fizetve",
    paymentMethod: "Banki átutalás",
  },
  {
    id: "AF-2026-0377",
    placedAt: "2026-11-20",
    from: "2026-11-23",
    to: "2026-11-29",
    type: "heti",
    meals: 35,
    mode: "kiszallitas",
    discount: "elore_fizetett",
    total: 75465,
    status: "teljesitve",
    payment: "fizetve",
    paymentMethod: "Bankkártya",
  },
  {
    id: "AF-2026-0362",
    placedAt: "2026-11-14",
    from: "2026-11-18",
    to: "2026-11-18",
    type: "napi",
    meals: 5,
    mode: "kiszallitas",
    discount: "nincs",
    total: 12340,
    status: "lemondva",
    payment: "visszateritve",
    paymentMethod: "Bankkártya",
  },
];
