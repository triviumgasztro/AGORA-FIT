/*
 * What the guest, the admin and the kitchen see of an order's state, from the database's values.
 * One place, so every screen calls a state the same.
 */

export const ORDER_STATUS_LABEL: Record<string, string> = {
  leadva: "Új – feldolgozásra vár",
  visszaigazolva: "Visszaigazolva",
  elokeszites: "Előkészítés alatt",
  elkeszult: "Elkészült",
  atadasra_var: "Átadásra vár",
  teljesitve: "Kiszállítva / átadva",
  lemondva: "Lemondva",
};

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  fizetesre_var: "Fizetésre vár",
  fizetve: "Fizetve",
  visszateritesre_var: "Visszatérítésre vár",
  visszateritve: "Visszatérítve",
};

export const ITEM_STATUS_LABEL: Record<string, string> = {
  aktiv: "Aktív",
  lemondva: "Lemondva",
  allergia_utkozes: "Allergiaütközés – egyeztetés szükséges",
  recept_visszavonva: "Recept visszavonva – egyeztetés szükséges",
};

export const SOURCE_LABEL_HU = { terv: "Étrend", etlap: "Étlap" } as const;

export const FULFILMENT_LABEL = { kiszallitas: "Kiszállítás", szemelyes_atvetel: "Személyes átvétel" } as const;

export const FREQUENCY_LABEL = { naponta: "Naponta", ketnaponta: "Kétnaponta", hetente_ketszer: "Hetente kétszer" } as const;

export const PACKAGING_LABEL = { komposztalhato: "Komposztálható papírdoboz", visszavalthato: "Visszaváltható üvegdoboz" } as const;

/** Badge colour of an order state on the staff screens. */
export const ORDER_STATUS_TONE: Record<string, "neutral" | "good" | "warn" | "bad"> = {
  leadva: "warn",
  visszaigazolva: "neutral",
  elokeszites: "neutral",
  elkeszult: "good",
  atadasra_var: "good",
  teljesitve: "good",
  lemondva: "bad",
};
