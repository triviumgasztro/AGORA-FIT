import type { Food } from "@/lib/types";

/**
 * Nutrition catalogue – approximate reference values per 100 g / 100 ml
 * (ready-to-eat state). SAMPLE DATA for the frontend phase; in production this
 * comes from a verified nutrition database maintained by the restaurant.
 */
const catalogue: Food[] = [
  { id: "zabpehely", name: "Zabpehely", unit: "g", per100: { kcal: 372, protein: 13.5, carbs: 58.7, fat: 7 } },
  { id: "sovany_tej", name: "Sovány tej (1,5%)", unit: "ml", per100: { kcal: 47, protein: 3.4, carbs: 4.8, fat: 1.5 } },
  { id: "afonya", name: "Áfonya", unit: "g", per100: { kcal: 57, protein: 0.7, carbs: 14.5, fat: 0.3 } },
  { id: "dio", name: "Dióbél", unit: "g", per100: { kcal: 654, protein: 15.2, carbs: 13.7, fat: 65.2 } },
  { id: "mandula", name: "Mandula", unit: "g", per100: { kcal: 579, protein: 21.2, carbs: 21.6, fat: 49.9 } },
  { id: "tojasfeherje", name: "Tojásfehérje", unit: "g", per100: { kcal: 52, protein: 10.9, carbs: 0.7, fat: 0.2 } },
  { id: "tojas", name: "Tojás (M)", unit: "g", pieceWeight: 55, per100: { kcal: 143, protein: 12.6, carbs: 0.7, fat: 9.5 } },
  { id: "spenot", name: "Bébispenót", unit: "g", per100: { kcal: 23, protein: 2.9, carbs: 3.6, fat: 0.4 } },
  { id: "teljes_kiorlesu_kenyer", name: "Teljes kiőrlésű kenyér", unit: "g", per100: { kcal: 247, protein: 13, carbs: 41, fat: 3.4 } },
  { id: "rozskenyer", name: "Rozskenyér", unit: "g", per100: { kcal: 259, protein: 8.5, carbs: 48, fat: 3.3 } },
  { id: "sovany_turo", name: "Sovány túró", unit: "g", per100: { kcal: 79, protein: 16, carbs: 2.5, fat: 0.5 } },
  { id: "gorog_joghurt", name: "Görög joghurt (2%)", unit: "g", per100: { kcal: 73, protein: 9.9, carbs: 3.9, fat: 2 } },
  { id: "cottage_cheese", name: "Cottage cheese", unit: "g", per100: { kcal: 98, protein: 11, carbs: 3.4, fat: 4.3 } },
  { id: "pulykasonka", name: "Pulykasonka", unit: "g", per100: { kcal: 104, protein: 17, carbs: 2, fat: 3 } },
  { id: "alma", name: "Alma", unit: "g", per100: { kcal: 52, protein: 0.3, carbs: 13.8, fat: 0.2 } },
  { id: "banan", name: "Banán", unit: "g", per100: { kcal: 89, protein: 1.1, carbs: 22.8, fat: 0.3 } },
  { id: "eper", name: "Eper", unit: "g", per100: { kcal: 32, protein: 0.7, carbs: 7.7, fat: 0.3 } },
  { id: "avokado", name: "Avokádó", unit: "g", per100: { kcal: 160, protein: 2, carbs: 8.5, fat: 14.7 } },
  { id: "mez", name: "Akácméz", unit: "g", per100: { kcal: 304, protein: 0.3, carbs: 82, fat: 0 } },
  { id: "rizsgaleta", name: "Puffasztott rizsszelet", unit: "g", pieceWeight: 9, per100: { kcal: 387, protein: 8, carbs: 81.5, fat: 2.8 } },
  { id: "mogyorovaj", name: "Mogyoróvaj (100%)", unit: "g", per100: { kcal: 588, protein: 25, carbs: 20, fat: 50 } },
  { id: "hummusz", name: "Hummusz", unit: "g", per100: { kcal: 166, protein: 7.9, carbs: 14.3, fat: 9.6 } },
  { id: "csirkemell", name: "Csirkemell", unit: "g", per100: { kcal: 165, protein: 31, carbs: 0, fat: 3.6 } },
  { id: "csirkecomb", name: "Csirkecomb, bőr nélkül", unit: "g", per100: { kcal: 170, protein: 26, carbs: 0, fat: 7.4 } },
  { id: "pulykamell", name: "Pulykamell", unit: "g", per100: { kcal: 135, protein: 29, carbs: 0, fat: 1.7 } },
  { id: "marhahus", name: "Sovány marhahús", unit: "g", per100: { kcal: 180, protein: 27, carbs: 2, fat: 7 } },
  { id: "lazac", name: "Lazacfilé", unit: "g", per100: { kcal: 206, protein: 22, carbs: 0, fat: 12.4 } },
  { id: "tokehal", name: "Tőkehalfilé", unit: "g", per100: { kcal: 105, protein: 23, carbs: 0, fat: 0.9 } },
  { id: "tonhal", name: "Tonhal, saját lében", unit: "g", per100: { kcal: 116, protein: 26, carbs: 0, fat: 1 } },
  { id: "barna_rizs", name: "Barna rizs (főtt)", unit: "g", per100: { kcal: 123, protein: 2.7, carbs: 25.6, fat: 1 } },
  { id: "bulgur", name: "Bulgur (főtt)", unit: "g", per100: { kcal: 83, protein: 3.1, carbs: 18.6, fat: 0.2 } },
  { id: "quinoa", name: "Quinoa (főtt)", unit: "g", per100: { kcal: 120, protein: 4.4, carbs: 21.3, fat: 1.9 } },
  { id: "teljes_kiorlesu_teszta", name: "Teljes kiőrlésű tészta (főtt)", unit: "g", per100: { kcal: 149, protein: 6, carbs: 30, fat: 1.7 } },
  { id: "burgonya", name: "Burgonya (főtt)", unit: "g", per100: { kcal: 87, protein: 1.9, carbs: 20, fat: 0.1 } },
  { id: "edesburgonya", name: "Édesburgonya (sült)", unit: "g", per100: { kcal: 90, protein: 2, carbs: 20.7, fat: 0.2 } },
  { id: "lencse", name: "Lencse (főtt)", unit: "g", per100: { kcal: 116, protein: 9, carbs: 20, fat: 0.4 } },
  { id: "csicseriborso", name: "Csicseriborsó (főtt)", unit: "g", per100: { kcal: 164, protein: 8.9, carbs: 27.4, fat: 2.6 } },
  { id: "brokkoli", name: "Brokkoli (párolt)", unit: "g", per100: { kcal: 35, protein: 2.4, carbs: 7.2, fat: 0.4 } },
  { id: "zoldbab", name: "Zöldbab (párolt)", unit: "g", per100: { kcal: 35, protein: 1.9, carbs: 7.9, fat: 0.3 } },
  { id: "grill_zoldseg", name: "Grillezett zöldségek (cukkini, padlizsán, paprika)", unit: "g", per100: { kcal: 30, protein: 1.2, carbs: 5.5, fat: 0.3 } },
  { id: "lecso", name: "Lecsó (paprika, paradicsom, hagyma)", unit: "g", per100: { kcal: 45, protein: 1.3, carbs: 6.5, fat: 1.5 } },
  { id: "vegyes_salata", name: "Vegyes zöldsaláta", unit: "g", per100: { kcal: 17, protein: 1.2, carbs: 3, fat: 0.2 } },
  { id: "paradicsom", name: "Paradicsom", unit: "g", per100: { kcal: 18, protein: 0.9, carbs: 3.9, fat: 0.2 } },
  { id: "paprika", name: "Kaliforniai paprika", unit: "g", per100: { kcal: 26, protein: 1, carbs: 6, fat: 0.3 } },
  { id: "uborka", name: "Kígyóuborka", unit: "g", per100: { kcal: 15, protein: 0.7, carbs: 3.6, fat: 0.1 } },
  { id: "kovaszos_uborka", name: "Kovászos uborka", unit: "g", per100: { kcal: 12, protein: 0.5, carbs: 2.2, fat: 0.2 } },
  { id: "sargarepa", name: "Sárgarépa", unit: "g", per100: { kcal: 41, protein: 0.9, carbs: 9.6, fat: 0.2 } },
  { id: "zeller", name: "Szárzeller", unit: "g", per100: { kcal: 16, protein: 0.7, carbs: 3, fat: 0.2 } },
  { id: "olivaolaj", name: "Extra szűz olívaolaj", unit: "g", per100: { kcal: 884, protein: 0, carbs: 0, fat: 100 } },
];

export const foods: Record<string, Food> = Object.fromEntries(
  catalogue.map((food) => [food.id, food]),
);

export function getFood(id: string): Food {
  const food = foods[id];
  if (!food) throw new Error(`Ismeretlen élelmiszer: ${id}`);
  return food;
}

/** The food of a prescribed line: the database's data when the diet came from there, else the catalogue. */
export function foodOf(item: { foodId: string; food?: Food }): Food {
  return item.food ?? getFood(item.foodId);
}
