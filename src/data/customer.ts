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

/** The next ordering window. */
export const ORDER_DEADLINE_TEXT = "csütörtök 12:00";
