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
};

export const SOURCE_LABEL_HU = { terv: "Étrend", etlap: "Étlap" } as const;

export const FULFILMENT_LABEL = { kiszallitas: "Kiszállítás", szemelyes_atvetel: "Személyes átvétel" } as const;
