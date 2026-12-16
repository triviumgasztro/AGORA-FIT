/** Shared domain types for AGORA FIT. */

import type { MealSafety } from "@/server/dal/meal-safety";

export type MealSlot = "reggeli" | "tizorai" | "ebed" | "uzsonna" | "vacsora";

export type DayKey =
  | "hetfo"
  | "kedd"
  | "szerda"
  | "csutortok"
  | "pentek"
  | "szombat"
  | "vasarnap";

export interface Nutrition {
  kcal: number;
  protein: number; // g
  carbs: number; // g
  fat: number; // g
}

/** A food in the nutrition catalogue, values per 100 g (or 100 ml). */
export interface Food {
  id: string;
  name: string;
  unit: "g" | "ml";
  per100: Nutrition;
  /** Weight of one piece, when the trainer prescribes in pieces (e.g. eggs). */
  pieceWeight?: number;
}

/**
 * One prescribed line of a meal: an exact food and quantity, as written in the
 * trainer's diet. These values must never be substituted or altered.
 */
export interface PrescribedItem {
  foodId: string;
  amount: number; // in the food's unit (g / ml)
  pieces?: number; // when prescribed by piece
  preparation?: string;
  /** Name and values from the database (diets stored there); without it the sample catalogue is used. */
  food?: Food;
}

export interface Meal {
  id: string;
  slot: MealSlot;
  name: string;
  items: PrescribedItem[];
  /** Optional path of a real dish photo, e.g. /images/meals/zabkasa.jpg */
  image?: string;
  /**
   * Allergens, „nyomokban” risks and the guest's verdict, from the same rule the order flow, the trainer's
   * editor and the kitchen use (server/dal/meal-safety). Diets from the database always carry it.
   */
  safety?: MealSafety;
}

export interface DayPlan {
  day: DayKey;
  meals: Meal[];
}

export interface DietPlan {
  id: string;
  title: string;
  trainerName: string;
  trainerTitle: string;
  validFrom: string; // ISO date
  validTo: string; // ISO date
  dailyTarget: Nutrition;
  status: "jovahagyva" | "ellenorzes_alatt" | "feldolgozasra_var";
  days: DayPlan[];
  /** Set for the guest's own (MI-planned) diet: it is edited in the planner, not uploaded. */
  selfPlanned?: boolean;
}

export type FulfilmentMode = "kiszallitas" | "szemelyes_atvetel";
export type DeliveryFrequency = "naponta" | "ketnaponta" | "hetente_ketszer";
export type PackagingId = "komposztalhato" | "visszavalthato";
export type DiscountId = "nincs" | "elore_fizetett" | "edzoi_ajanlas";

export interface DeliveryPreferences {
  mode: FulfilmentMode;
  address: {
    postalCode: string;
    city: string;
    street: string;
    note: string;
  };
  timeSlotId: string;
  frequency: DeliveryFrequency;
  packaging: PackagingId;
}

