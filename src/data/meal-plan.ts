import type { DayKey, DayPlan, DietPlan, Meal, MealSlot, PrescribedItem } from "@/lib/types";
import { MEAL_PHOTOS } from "./meal-photos";

/* ------------------------------------------------------------------ */
/* Labels                                                              */
/* ------------------------------------------------------------------ */

export const MEAL_SLOTS: { id: MealSlot; label: string; time: string }[] = [
  { id: "reggeli", label: "Reggeli", time: "7:30" },
  { id: "tizorai", label: "Tízórai", time: "10:30" },
  { id: "ebed", label: "Ebéd", time: "13:00" },
  { id: "uzsonna", label: "Uzsonna", time: "16:00" },
  { id: "vacsora", label: "Vacsora", time: "19:00" },
];

export const DAYS: { id: DayKey; label: string; short: string }[] = [
  { id: "hetfo", label: "Hétfő", short: "H" },
  { id: "kedd", label: "Kedd", short: "K" },
  { id: "szerda", label: "Szerda", short: "Sze" },
  { id: "csutortok", label: "Csütörtök", short: "Cs" },
  { id: "pentek", label: "Péntek", short: "P" },
  { id: "szombat", label: "Szombat", short: "Szo" },
  { id: "vasarnap", label: "Vasárnap", short: "V" },
];

export function slotLabel(slot: MealSlot): string {
  return MEAL_SLOTS.find((s) => s.id === slot)?.label ?? slot;
}

export function dayLabel(day: DayKey): string {
  return DAYS.find((d) => d.id === day)?.label ?? day;
}

export function isDayKey(value: string): value is DayKey {
  return DAYS.some((d) => d.id === value);
}

/* ------------------------------------------------------------------ */
/* Sample diet                                                         */
/* ------------------------------------------------------------------ */

type Line = [foodId: string, amount: number, pieces?: number];

function meal(day: DayKey, slot: MealSlot, name: string, lines: Line[]): Meal {
  const items: PrescribedItem[] = lines.map(([foodId, amount, pieces]) => ({
    foodId,
    amount,
    ...(pieces ? { pieces } : {}),
  }));
  const id = `${day}-${slot}`;
  const image = MEAL_PHOTOS[id];
  return { id, slot, name, items, ...(image ? { image } : {}) };
}

function day(id: DayKey, meals: [MealSlot, string, Line[]][]): DayPlan {
  return { day: id, meals: meals.map(([slot, name, lines]) => meal(id, slot, name, lines)) };
}

/**
 * SAMPLE DATA – a diet as a personal trainer would prescribe it. Every food
 * and quantity is shown to the customer and prepared exactly as written.
 */
export const currentDiet: DietPlan = {
  id: "etrend-2026-12",
  title: "Szálkásító étrend – 2. fázis",
  trainerName: "Szabó Dániel",
  trainerTitle: "Személyi edző",
  validFrom: "2026-12-07",
  validTo: "2027-01-03",
  dailyTarget: { kcal: 1700, protein: 140, carbs: 175, fat: 50 },
  status: "jovahagyva",
  days: [
    day("hetfo", [
      ["reggeli", "Áfonyás zabkása dióval", [["zabpehely", 60], ["sovany_tej", 250], ["afonya", 80], ["dio", 10]]],
      ["tizorai", "Görög joghurt almával", [["gorog_joghurt", 150], ["alma", 150]]],
      ["ebed", "Grillezett csirkemell barna rizzsel és brokkolival", [["csirkemell", 150], ["barna_rizs", 150], ["brokkoli", 150], ["olivaolaj", 5]]],
      ["uzsonna", "Sovány túró eperrel", [["sovany_turo", 150], ["eper", 100]]],
      ["vacsora", "Sült lazac édesburgonyával és zöldbabbal", [["lazac", 120], ["edesburgonya", 150], ["zoldbab", 150]]],
    ]),
    day("kedd", [
      ["reggeli", "Spenótos fehérjeomlett teljes kiőrlésű pirítóssal", [["tojasfeherje", 200], ["tojas", 55, 1], ["spenot", 80], ["teljes_kiorlesu_kenyer", 60], ["olivaolaj", 5]]],
      ["tizorai", "Rizsszelet mogyoróvajjal és banánnal", [["rizsgaleta", 18, 2], ["mogyorovaj", 15], ["banan", 100]]],
      ["ebed", "Sovány marhapörkölt bulgurral", [["marhahus", 150], ["bulgur", 180], ["kovaszos_uborka", 80]]],
      ["uzsonna", "Hummusz zöldséghasábokkal", [["hummusz", 50], ["sargarepa", 100], ["zeller", 80]]],
      ["vacsora", "Pulykamell grillezett zöldségekkel és quinoával", [["pulykamell", 150], ["grill_zoldseg", 200], ["quinoa", 120], ["olivaolaj", 5]]],
    ]),
    day("szerda", [
      ["reggeli", "Túrókrém rozskenyérrel és kaliforniai paprikával", [["sovany_turo", 150], ["rozskenyer", 70], ["paprika", 100]]],
      ["tizorai", "Alma mandulával", [["mandula", 20], ["alma", 150]]],
      ["ebed", "Paprikás csirke teljes kiőrlésű tésztával", [["csirkecomb", 160], ["teljes_kiorlesu_teszta", 180], ["vegyes_salata", 100]]],
      ["uzsonna", "Cottage cheese uborkával", [["cottage_cheese", 150], ["uborka", 120]]],
      ["vacsora", "Tonhalsaláta csicseriborsóval", [["tonhal", 120], ["csicseriborso", 100], ["vegyes_salata", 150], ["paradicsom", 100], ["olivaolaj", 5]]],
    ]),
    day("csutortok", [
      ["reggeli", "Banános zabkása mogyoróvajjal", [["zabpehely", 60], ["sovany_tej", 250], ["banan", 80], ["mogyorovaj", 10]]],
      ["tizorai", "Görög joghurt áfonyával és mézzel", [["gorog_joghurt", 170], ["afonya", 80], ["mez", 10]]],
      ["ebed", "Sült tőkehal quinoával és párolt brokkolival", [["tokehal", 170], ["quinoa", 150], ["brokkoli", 150], ["olivaolaj", 5]]],
      ["uzsonna", "Rizsszelet pulykasonkával és paradicsommal", [["rizsgaleta", 18, 2], ["pulykasonka", 60], ["paradicsom", 100]]],
      ["vacsora", "Lecsó tojással, rozskenyérrel", [["lecso", 250], ["tojas", 110, 2], ["rozskenyer", 50]]],
    ]),
    day("pentek", [
      ["reggeli", "Avokádós-tojásos pirítós", [["teljes_kiorlesu_kenyer", 70], ["avokado", 50], ["tojas", 110, 2], ["paradicsom", 80]]],
      ["tizorai", "Sovány túró fahéjas almával", [["sovany_turo", 150], ["alma", 120]]],
      ["ebed", "Grillezett pulykamell sült édesburgonyával", [["pulykamell", 160], ["edesburgonya", 200], ["vegyes_salata", 100], ["olivaolaj", 5]]],
      ["uzsonna", "Hummusz rozskenyérrel és uborkával", [["hummusz", 50], ["rozskenyer", 30], ["uborka", 100]]],
      ["vacsora", "Lazac bulgurral és zöldbabbal", [["lazac", 120], ["bulgur", 120], ["zoldbab", 150]]],
    ]),
    day("szombat", [
      ["reggeli", "Túrós-áfonyás zabkása", [["zabpehely", 50], ["sovany_tej", 200], ["sovany_turo", 100], ["afonya", 80]]],
      ["tizorai", "Banán mandulával", [["banan", 120], ["mandula", 15]]],
      ["ebed", "Lencsefőzelék sült csirkemellel", [["lencse", 200], ["csirkemell", 130], ["rozskenyer", 30]]],
      ["uzsonna", "Cottage cheese eperrel", [["cottage_cheese", 150], ["eper", 120]]],
      ["vacsora", "Csirkemell-saláta avokádóval", [["csirkemell", 140], ["vegyes_salata", 150], ["avokado", 50], ["paradicsom", 100], ["olivaolaj", 5]]],
    ]),
    day("vasarnap", [
      ["reggeli", "Spenótos rántotta rozskenyérrel", [["tojas", 165, 3], ["spenot", 80], ["rozskenyer", 60]]],
      ["tizorai", "Görög joghurt dióval és áfonyával", [["gorog_joghurt", 150], ["dio", 10], ["afonya", 50]]],
      ["ebed", "Rozmaringos csirkecomb főtt burgonyával és zöldbabbal", [["csirkecomb", 160], ["burgonya", 200], ["zoldbab", 150]]],
      ["uzsonna", "Alma mandulával", [["alma", 150], ["mandula", 15]]],
      ["vacsora", "Tőkehal grillezett zöldségekkel és quinoával", [["tokehal", 170], ["grill_zoldseg", 200], ["quinoa", 120], ["olivaolaj", 5]]],
    ]),
  ],
};

export function getDayPlan(dayKey: DayKey): DayPlan {
  const plan = currentDiet.days.find((d) => d.day === dayKey);
  if (!plan) throw new Error(`Nincs étrend ehhez a naphoz: ${dayKey}`);
  return plan;
}
