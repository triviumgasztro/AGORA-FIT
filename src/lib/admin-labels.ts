import type { Allergen } from "@/server/db/schema";

/** The 14 allergens (EU 1169/2011, Annex II), as AGORA's staff calls them. */
export const ALLERGEN_LABEL: Record<Allergen, string> = {
  gluten: "Glutén (gabonafélék)",
  rakfelek: "Rákfélék",
  tojas: "Tojás",
  hal: "Hal",
  foldimogyoro: "Földimogyoró",
  szoja: "Szója",
  tej: "Tej (laktóz is)",
  diofelek: "Diófélék",
  zeller: "Zeller",
  mustar: "Mustár",
  szezammag: "Szezámmag",
  kendioxid: "Kén-dioxid, szulfitok",
  csillagfurt: "Csillagfürt",
  puhatestuek: "Puhatestűek",
};

export const SLOT_LABEL = { reggeli: "Reggeli", tizorai: "Tízórai", ebed: "Ebéd", uzsonna: "Uzsonna", vacsora: "Vacsora" } as const;

export const RECIPE_STATUS = {
  piszkozat: { label: "Piszkozat", tone: "warn" },
  jovahagyva: { label: "Jóváhagyva", tone: "good" },
  archivalt: { label: "Archivált", tone: "neutral" },
} as const;

export const CATALOG_KIND = { altalanos: "Általános (edzőknek)", mi: "MI-kínálat", etlap: "Étlap" } as const;

export const RISK_LABEL = { nyomokban: "Nyomokban tartalmazhat", nem_azonositott: "Nem azonosítottunk kockázatot" } as const;
export const SOURCE_LABEL = { alapanyag_dokumentacio: "Alapanyag-dokumentáció", konyhai_folyamat: "Konyhai folyamat" } as const;

export const huf = (n: number | null | undefined) => (n === null || n === undefined ? "–" : `${n.toLocaleString("hu-HU")} Ft`);
export const dec = (n: number | null | undefined, digits = 1) =>
  n === null || n === undefined ? "" : n.toLocaleString("hu-HU", { maximumFractionDigits: digits, useGrouping: false });
export const day = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString("hu-HU", { year: "numeric", month: "2-digit", day: "2-digit" }) : "–";

/* Stage 4c: the trainer's screens. */
export const SEVERITY_LABEL = { intolerancia: "intolerancia", allergia: "allergia", sulyos: "súlyos allergia" } as const;
export const DIET_STATUS: Record<string, { label: string; tone: "neutral" | "good" | "warn" | "bad" }> = {
  piszkozat: { label: "Piszkozat – a vendég nem látja", tone: "warn" },
  jovahagyva: { label: "Közzétéve", tone: "good" },
  lejart: { label: "Archivált", tone: "neutral" },
  ellenorzes_alatt: { label: "Ellenőrzés alatt", tone: "warn" },
  feldolgozasra_var: { label: "Feldolgozásra vár", tone: "warn" },
};
export const DIET_SOURCE = { edzo: "edző", ai: "MI", admin: "AGORA", feltoltes: "feltöltött" } as const;
export { ORDER_STATUS_LABEL } from "./order-labels";

/**
 * The database's allergen messages name allergens by their key ("tartalmazza: diofelek, tej"; "Súlyos allergia
 * (foldimogyoro)"): this puts the readable names in their place for the admin's screens. Other words stay.
 */
export function allergenWords(text: string): string {
  return text.replace(/\b[a-z]+\b/g, (w) => (w in ALLERGEN_LABEL ? ALLERGEN_LABEL[w as Allergen].toLowerCase() : w));
}
