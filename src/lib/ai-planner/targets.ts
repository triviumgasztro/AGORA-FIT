/*
 * Self-service (MI) diet planning, part 1: the questionnaire, the health screening and the daily targets
 * (docs/4-szakasz-terv.md 3.5 and 4.2; docs/ai-etrendtervezes.md).
 *
 * Fixed, versioned formulas – no machine learning, no external service. Every number the planner aims
 * at comes from here, and the version is stored next to the result, so a plan can always be explained.
 */

import type { Slot } from "@/lib/diet-editor";

/** Raise when a formula, a factor or a limit below changes. Stored with the computed targets. */
export const FORMULA_VERSION = "mi-celertek-2026-12-v1";
/** Raise when the questions (or the screening) change. Stored with the risk flag. */
export const QUESTIONNAIRE_VERSION = "mi-kerdoiv-2026-12-v2";

export const SEXES = ["no", "ferfi", "nem_adom_meg"] as const;
export const GOALS = ["fogyas", "tartas", "izomepites"] as const;
export const PACES = ["lassu", "kozepes"] as const;
export const ACTIVITIES = ["ulo", "enyhe", "mersekelt", "aktiv", "nagyon_aktiv"] as const;
export const WORK_TYPES = ["ulo", "allo", "fizikai", "vegyes"] as const;
export const TRAINING_TYPES = ["nincs", "ero", "allokepesseg", "vegyes"] as const;
export const DIET_STYLES = ["mindenevo", "pescetarianus", "vegetarianus"] as const;
export const MEALS_PER_DAY = [3, 4, 5] as const;

export type Sex = (typeof SEXES)[number];
export type Goal = (typeof GOALS)[number];
export type Pace = (typeof PACES)[number];
export type Activity = (typeof ACTIVITIES)[number];
export type WorkType = (typeof WORK_TYPES)[number];
export type TrainingType = (typeof TRAINING_TYPES)[number];
export type DietStyle = (typeof DIET_STYLES)[number];

export const SEX_LABEL: Record<Sex, string> = { no: "Nő", ferfi: "Férfi", nem_adom_meg: "Nem adom meg" };
export const GOAL_LABEL: Record<Goal, string> = { fogyas: "Fogyás", tartas: "Testsúly megtartása", izomepites: "Izomtömeg-növelés" };
export const PACE_LABEL: Record<Pace, string> = { lassu: "Lassú, fenntartható", kozepes: "Közepes" };
export const ACTIVITY_LABEL: Record<Activity, string> = {
  ulo: "Ülő életmód, alig mozgok",
  enyhe: "Enyhén aktív (heti 1–3 könnyű mozgás)",
  mersekelt: "Mérsékelten aktív (heti 3–5 edzés)",
  aktiv: "Aktív (heti 6–7 edzés vagy fizikai munka)",
  nagyon_aktiv: "Nagyon aktív (napi kemény edzés és fizikai munka)",
};
export const WORK_LABEL: Record<WorkType, string> = { ulo: "Ülőmunka", allo: "Álló munka", fizikai: "Fizikai munka", vegyes: "Vegyes (ülés és járkálás)" };
export const TRAINING_LABEL: Record<TrainingType, string> = { nincs: "Nem edzek", ero: "Erősítő", allokepesseg: "Állóképességi (futás, kerékpár…)", vegyes: "Vegyes" };
export const DIET_STYLE_LABEL: Record<DietStyle, string> = { mindenevo: "Mindenevő", pescetarianus: "Hal igen, hús nem", vegetarianus: "Vegetáriánus (hús és hal nélkül)" };

/** The ingredient categories (admin data) that make a dish meat or fish – used for the diet style. */
export const MEAT_CATEGORIES = ["Hús"];
export const FISH_CATEGORIES = ["Hal"];

export interface ProfileInput {
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  targetWeightKg: number | null;
  goal: Goal;
  pace: Pace;
  activity: Activity;
  workType: WorkType;
  trainingPerWeek: number;
  trainingType: TrainingType;
  mealsPerDay: number;
  dietStyle: DietStyle;
  likedCategories: string[];
  /** The sports the guest does, in their own words (informative only). */
  sports?: string;
  /** Dishes of the MI catalogue the guest does not like (recipe ids): never planned. */
  dislikedRecipes?: number[];
}

/**
 * The health screening (3.5): yes/no questions, no free text. The answers are not stored – only whether
 * they raised a risk. `anaphylaxis` does not raise a risk: it asks for the severe-allergy marking instead.
 */
export interface Screening {
  pregnancy: boolean;
  chronicDisease: boolean;
  eatingDisorder: boolean;
  medicalDiet: boolean;
  recentSurgery: boolean;
  anaphylaxis: boolean;
}

export const SCREENING_QUESTIONS: { key: keyof Screening; text: string }[] = [
  { key: "pregnancy", text: "Várandós vagy, vagy szoptatsz?" },
  { key: "chronicDisease", text: "Van cukorbetegséged, vese-, máj-, pajzsmirigy- vagy szív- és érrendszeri betegséged?" },
  { key: "eatingDisorder", text: "Volt vagy van evészavarod?" },
  { key: "medicalDiet", text: "Orvos által előírt diétát követsz, vagy szedsz a táplálkozást befolyásoló gyógyszert?" },
  { key: "recentSurgery", text: "Volt az elmúlt hónapokban műtéted vagy súlyos betegséged?" },
  { key: "anaphylaxis", text: "Volt már anafilaxiás (életveszélyes) allergiás reakciód?" },
];

export type ProfileErrors = Partial<Record<keyof ProfileInput | "form", string>>;

const isInt = (n: number) => Number.isInteger(n);
const inRange = (n: number, lo: number, hi: number) => Number.isFinite(n) && n >= lo && n <= hi;

export function validateProfile(p: ProfileInput): ProfileErrors {
  const e: ProfileErrors = {};
  if (!SEXES.includes(p.sex)) e.sex = "Válassz a lehetőségek közül.";
  if (!isInt(p.age) || !inRange(p.age, 14, 100)) e.age = "Az életkor 14 és 100 év közötti egész szám legyen.";
  if (!isInt(p.heightCm) || !inRange(p.heightCm, 120, 230)) e.heightCm = "A testmagasság 120 és 230 cm között legyen.";
  if (!inRange(p.weightKg, 30, 300)) e.weightKg = "A testsúly 30 és 300 kg között legyen.";
  if (p.targetWeightKg !== null && !inRange(p.targetWeightKg, 30, 300)) e.targetWeightKg = "A célsúly 30 és 300 kg között legyen.";
  if (!GOALS.includes(p.goal)) e.goal = "Válassz célt.";
  if (!PACES.includes(p.pace)) e.pace = "Válassz tempót.";
  if (!ACTIVITIES.includes(p.activity)) e.activity = "Válaszd ki a napi aktivitásodat.";
  if (!WORK_TYPES.includes(p.workType)) e.workType = "Válaszd ki a munkád jellegét.";
  if (!isInt(p.trainingPerWeek) || !inRange(p.trainingPerWeek, 0, 14)) e.trainingPerWeek = "Heti 0 és 14 közötti edzésszámot adj meg.";
  if (!TRAINING_TYPES.includes(p.trainingType)) e.trainingType = "Válaszd ki az edzés típusát.";
  if (!(MEALS_PER_DAY as readonly number[]).includes(p.mealsPerDay)) e.mealsPerDay = "Napi 3, 4 vagy 5 étkezést választhatsz.";
  if (!DIET_STYLES.includes(p.dietStyle)) e.dietStyle = "Válassz étrendi irányt.";
  if (p.likedCategories.length > 20 || p.likedCategories.some((c) => typeof c !== "string" || c.length > 40)) e.likedCategories = "Hibás kedvelt kategóriák.";
  if (p.sports !== undefined && (typeof p.sports !== "string" || p.sports.length > 200)) e.sports = "A sportokat legfeljebb 200 karakterben írd le.";
  if (p.dislikedRecipes !== undefined && (p.dislikedRecipes.length > 50 || !p.dislikedRecipes.every((id) => Number.isInteger(id) && id > 0)))
    e.dislikedRecipes = "Hibás ételválasztás.";
  if (!e.weightKg && !e.targetWeightKg && p.targetWeightKg !== null) {
    if (p.goal === "fogyas" && p.targetWeightKg >= p.weightKg) e.targetWeightKg = "Fogyásnál a célsúly legyen kisebb a jelenlegi testsúlynál.";
    if (p.goal === "izomepites" && p.targetWeightKg < p.weightKg) e.targetWeightKg = "Izomtömeg-növelésnél a célsúly ne legyen kisebb a jelenlegi testsúlynál.";
  }
  return e;
}

export const bmiOf = (weightKg: number, heightCm: number) => weightKg / (heightCm / 100) ** 2;

export interface RiskResult {
  risk: boolean;
  /** Shown to the guest once, never stored. */
  reasons: string[];
  /** Anaphylaxis: the guest must mark the allergen as severe before a plan is made. */
  needsSevereMarking: boolean;
}

/** Hungarian number for the guest: at most one decimal, decimal comma. */
const hu = (n: number, digits = 1) => n.toLocaleString("hu-HU", { maximumFractionDigits: digits });

/** About 7 700 kcal per kilogram of body weight lost: the usual estimate for the expected pace. */
const KCAL_PER_KG = 7700;
/** The fastest weekly loss accepted without supervision: 1 % of the body weight a week. */
export const MAX_WEEKLY_LOSS_SHARE = 0.01;

export interface LossOutlook {
  /** The daily energy deficit of the targets (kcal). */
  deficit: number;
  /** The expected loss per week from that deficit (kg). */
  weeklyKg: number;
  /** Weeks to the target weight at that pace; null without a target weight. */
  weeks: number | null;
}

/**
 * A weight-loss goal's expected pace and duration, from the targets' own deficit (TDEE − daily kcal).
 * The deficit is capped (at most 500 kcal a day, never under the floor), so a larger goal only takes
 * longer: it never makes the pace faster. Informative, and the base of the pace check in assessRisk.
 * `stored`: the targets saved with the profile (the hub shows those); otherwise they are computed.
 */
export function lossOutlook(p: ProfileInput, stored?: { tdee: number; kcal: number }): LossOutlook | null {
  if (p.goal !== "fogyas") return null;
  let t = stored;
  if (!t) {
    const c = computeTargets(p);
    if (!c.ok) return null;
    t = c.targets;
  }
  const deficit = Math.max(0, t.tdee - t.kcal);
  const weeklyKg = (deficit * 7) / KCAL_PER_KG;
  const weeks = p.targetWeightKg !== null && weeklyKg > 0 ? Math.ceil((p.weightKg - p.targetWeightKg) / weeklyKg) : null;
  return { deficit, weeklyKg, weeks };
}

/**
 * Risk signals (3.5): any screening answer (but anaphylaxis), a minor, a BMI below 18.5 or from 40, or an
 * unrealistic goal: a target weight under BMI 18.5, a loss of more than a fifth of the body weight, or a
 * pace faster than 1 % of the body weight a week. Each reason names the numbers that raised it.
 * On risk no personalised plan is made automatically.
 */
export function assessRisk(p: ProfileInput, s: Screening): RiskResult {
  const reasons: string[] = [];
  if (s.pregnancy || s.chronicDisease || s.eatingDisorder || s.medicalDiet || s.recentSurgery) {
    reasons.push("Az egészségügyi kérdésekre adott válaszod alapján az étrendedet orvossal vagy dietetikussal érdemes egyeztetni.");
  }
  if (p.age < 18) reasons.push("18 év alatt nem készítünk automatikus étrendet.");
  const bmi = bmiOf(p.weightKg, p.heightCm);
  if (bmi < 18.5) reasons.push(`A testtömegindexed (BMI ${hu(bmi)}) alacsony, ezért automatikus étrendet nem készítünk.`);
  if (bmi >= 40) reasons.push(`A testtömegindexed (BMI ${hu(bmi)}) 40 vagy több, ezért az étrendedet orvossal érdemes egyeztetni.`);
  if (p.targetWeightKg !== null) {
    const targetBmi = bmiOf(p.targetWeightKg, p.heightCm);
    if (targetBmi < 18.5) reasons.push(`A célsúlyod (${hu(p.targetWeightKg)} kg, BMI ${hu(targetBmi)}) a normál tartomány alatt van.`);
    if (p.targetWeightKg < p.weightKg * 0.8) {
      const share = Math.round((100 * (p.weightKg - p.targetWeightKg)) / p.weightKg);
      reasons.push(
        `A kitűzött fogyás a jelenlegi testsúlyod ${share}%-a (${hu(p.weightKg)} → ${hu(p.targetWeightKg)} kg). A testsúly ötödénél nagyobb fogyást orvosi felügyelettel érdemes megtervezni.`,
      );
    }
  }
  const outlook = lossOutlook(p);
  if (outlook && outlook.weeklyKg > p.weightKg * MAX_WEEKLY_LOSS_SHARE) {
    reasons.push(`A tervezett fogyási ütem (heti kb. ${hu(outlook.weeklyKg, 2)} kg) gyorsabb a testsúlyod heti 1%-ánál.`);
  }
  return { risk: reasons.length > 0, reasons, needsSevereMarking: s.anaphylaxis };
}

/** Activity factors (4.2). */
export const ACTIVITY_FACTOR: Record<Activity, number> = { ulo: 1.2, enyhe: 1.375, mersekelt: 1.55, aktiv: 1.725, nagyon_aktiv: 1.9 };

/**
 * A suggested activity level from the work and the weekly trainings – shown as a hint next to the
 * question; the formula uses the level the guest chooses.
 */
export function suggestedActivity(work: WorkType, trainingsPerWeek: number): Activity {
  const level = (work === "ulo" ? 0 : work === "fizikai" ? 2 : 1) + (trainingsPerWeek === 0 ? 0 : trainingsPerWeek <= 2 ? 1 : trainingsPerWeek <= 5 ? 2 : 3);
  return ACTIVITIES[Math.min(4, level)];
}

/**
 * Is the chosen activity level supported by the guest's own answers (work, weekly trainings)? A higher level than the
 * suggestion is accepted, but not automatically: the targets then wait for a person's review (0025). The database has
 * the same rule (app_ai_supported_level); a test compares the two for every answer.
 */
export function activitySupported(activity: Activity, work: WorkType, trainingsPerWeek: number): boolean {
  return ACTIVITIES.indexOf(activity) <= ACTIVITIES.indexOf(suggestedActivity(work, trainingsPerWeek));
}

/** The professional review of the targets (0025): set by the database, decided by an admin. */
export type TargetReviewStatus = "nem_kell" | "felulvizsgalatra_var" | "jovahagyva" | "elutasitva";

/** Why the targets wait for a person (the database stores the codes). No health limit is invented here. */
export const TARGET_REVIEW_REASON: Record<string, string> = {
  tartomany_nincs_beallitva:
    "Az automatikusan elfogadható napi energiatartományt még nem rögzítették, ezért minden célértéket szakember néz át.",
  energia_felso_hatar_felett: "A napi energiacél magasabb az automatikusan elfogadható tartománynál.",
  energia_also_hatar_alatt: "A napi energiacél alacsonyabb az automatikusan elfogadható tartománynál.",
  aktivitas_nem_alatamasztott: "A választott aktivitási szint magasabb annál, amit a munkád jellege és a heti edzésszámod alátámaszt.",
};

export const TARGET_REVIEW_LABEL: Record<TargetReviewStatus, string> = {
  nem_kell: "Automatikusan elfogadva",
  felulvizsgalatra_var: "Szakmai ellenőrzésre vár",
  jovahagyva: "Szakember jóváhagyta",
  elutasitva: "Szakember nem hagyta jóvá",
};

const SEX_CONSTANT: Record<Sex, number> = { ferfi: 5, no: -161, nem_adom_meg: -78 };
const KCAL_FLOOR: Record<Sex, number> = { ferfi: 1500, no: 1200, nem_adom_meg: 1350 };
const PROTEIN_PER_KG: Record<Goal, number> = { fogyas: 1.8, tartas: 1.4, izomepites: 2.0 };
const PROTEIN_MAX_PER_KG = 2.2;
const FAT_SHARE = 0.275;
const FAT_SHARE_MIN = 0.25;
const FAT_MIN_PER_KG = 0.6;
const CARBS_MIN = 100;

export interface Targets {
  bmr: number;
  tdee: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  formulaVersion: string;
}

export type TargetResult = { ok: true; targets: Targets } | { ok: false; reason: string };

/**
 * The daily targets (4.2): Mifflin–St Jeor BMR × activity factor, the goal's adjustment with its cap,
 * a floor (never under the sex's floor or the BMR), protein by goal per kg (adjusted weight above BMI 30),
 * fat 27.5 % of the energy (at least 0.6 g/kg), carbohydrate the rest – at least 100 g, or no plan.
 */
export function computeTargets(p: ProfileInput): TargetResult {
  const bmr = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + SEX_CONSTANT[p.sex];
  const tdee = bmr * ACTIVITY_FACTOR[p.activity];
  let kcal = tdee;
  if (p.goal === "fogyas") kcal = tdee - Math.min(tdee * (p.pace === "kozepes" ? 0.2 : 0.15), 500);
  if (p.goal === "izomepites") kcal = tdee + Math.min(tdee * 0.1, 300);
  kcal = Math.max(kcal, KCAL_FLOOR[p.sex], bmr);
  kcal = Math.round(kcal / 10) * 10;

  const h2 = (p.heightCm / 100) ** 2;
  const ideal = 25 * h2;
  const refWeight = bmiOf(p.weightKg, p.heightCm) > 30 ? ideal + 0.4 * (p.weightKg - ideal) : p.weightKg;
  const protein = Math.round(Math.min(PROTEIN_PER_KG[p.goal], PROTEIN_MAX_PER_KG) * refWeight);
  let fat = Math.round(Math.max((kcal * FAT_SHARE) / 9, FAT_MIN_PER_KG * refWeight));
  let carbs = Math.round((kcal - protein * 4 - fat * 9) / 4);
  if (carbs < CARBS_MIN) {
    fat = Math.round(Math.max((kcal * FAT_SHARE_MIN) / 9, FAT_MIN_PER_KG * refWeight));
    carbs = Math.round((kcal - protein * 4 - fat * 9) / 4);
  }
  if (carbs < CARBS_MIN) {
    return { ok: false, reason: "A megadott adatokból nem számolható biztonságos célérték (túl kevés szénhidrát maradna). Kérd szakember segítségét." };
  }
  return { ok: true, targets: { bmr: Math.round(bmr), tdee: Math.round(tdee), kcal, protein, carbs, fat, formulaVersion: FORMULA_VERSION } };
}

/** The share of the day's energy per meal (4.2); fewer meals share it proportionally. */
export const SLOT_SHARE: Record<Slot, number> = { reggeli: 25, tizorai: 10, ebed: 30, uzsonna: 10, vacsora: 25 };

/** The meals of the day for 3, 4 or 5 meals. */
export function slotsFor(mealsPerDay: number): Slot[] {
  if (mealsPerDay >= 5) return ["reggeli", "tizorai", "ebed", "uzsonna", "vacsora"];
  if (mealsPerDay === 4) return ["reggeli", "ebed", "uzsonna", "vacsora"];
  return ["reggeli", "ebed", "vacsora"];
}

export function slotShares(slots: Slot[]): Record<string, number> {
  const total = slots.reduce((s, x) => s + SLOT_SHARE[x], 0);
  return Object.fromEntries(slots.map((x) => [x, SLOT_SHARE[x] / total]));
}

/** Tolerances of a generated day (4.3): energy ±5 %, protein ±10 %, fat and carbohydrate ±15 %. */
export const TOLERANCE = { kcal: 0.05, protein: 0.1, carbs: 0.15, fat: 0.15 } as const;
