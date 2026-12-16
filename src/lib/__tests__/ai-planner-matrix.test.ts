import { describe, expect, it } from "vitest";
import { foods } from "@/data/foods";
import { DAYS, PORTION_FACTORS } from "@/lib/diet-editor";
import { INGREDIENT_DATA, RECIPES } from "@/server/db/demo";
import { ACTIVITY_FACTOR, assessRisk, bmiOf, computeTargets, slotsFor, type Activity, type Goal, type ProfileInput, type Sex } from "../ai-planner/targets";
import { mealWithinRules, planWeek, validateDay, type Candidate } from "../ai-planner/plan";

/*
 * Audit 2026-12-16: the planner over a whole grid of bodies and goals, not only the documented examples.
 * It checks the formula's own promises (it does not change it): the goal's adjustment and its caps, the
 * floors, protein per kilogram by goal, the macros adding up to the energy, the goals' order; and that a
 * plan, when one is made, keeps every day within the tolerance and every portion within its recipe's range.
 */

const SEXES: Sex[] = ["no", "ferfi", "nem_adom_meg"];
const WEIGHTS = [52, 68, 85, 104, 125];
const HEIGHTS = [155, 170, 185, 198];
const AGES = [21, 40, 63];
const ACTIVITIES: Activity[] = ["ulo", "mersekelt", "nagyon_aktiv"];
const GOALS: { goal: Goal; pace: "lassu" | "kozepes" }[] = [
  { goal: "fogyas", pace: "lassu" },
  { goal: "fogyas", pace: "kozepes" },
  { goal: "tartas", pace: "lassu" },
  { goal: "izomepites", pace: "lassu" },
];
const FLOOR: Record<Sex, number> = { ferfi: 1500, no: 1200, nem_adom_meg: 1350 };
const PROTEIN_PER_KG: Record<Goal, number> = { fogyas: 1.8, tartas: 1.4, izomepites: 2.0 };

const base = (o: Partial<ProfileInput>): ProfileInput => ({
  sex: "no",
  age: 35,
  heightCm: 170,
  weightKg: 70,
  targetWeightKg: null,
  goal: "tartas",
  pace: "lassu",
  activity: "mersekelt",
  workType: "ulo",
  trainingPerWeek: 2,
  trainingType: "ero",
  mealsPerDay: 3,
  dietStyle: "mindenevo",
  likedCategories: [],
  ...o,
});

function* grid() {
  for (const sex of SEXES)
    for (const weightKg of WEIGHTS)
      for (const heightCm of HEIGHTS)
        for (const age of AGES)
          for (const activity of ACTIVITIES)
            for (const g of GOALS) yield base({ sex, weightKg, heightCm, age, activity, goal: g.goal, pace: g.pace });
}

/** The demo MI catalogue as planner candidates (as in ai-planner.test.ts). */
function demoPools() {
  let id = 0;
  const cands: Candidate[] = RECIPES.filter((r) => !r.draft && r.mi).map((r) => {
    const rid = ++id;
    return {
      recipeId: rid,
      name: r.name,
      slot: r.slot,
      categories: r.lines.map(([s]) => INGREDIENT_DATA[s].category),
      items: r.lines.map(([slug, amount, min, max], i) => ({
        recipeItemId: rid * 100 + i,
        ingredientId: rid * 100 + i,
        base: amount,
        min: min ?? amount,
        max: max ?? amount,
        per100: foods[slug].per100,
      })),
    };
  });
  const pools: Record<string, Candidate[]> = {};
  for (const c of cands) (pools[c.slot] ??= []).push(c);
  return { pools, map: new Map(cands.map((c) => [c.recipeId, c])) };
}

describe("MI-célértékek a testméretek és célok teljes rácsán", () => {
  it("minden kombinációban: cél szerinti korrekció a korláttal, alsó határ, fehérje/kg, makrók = energia, legalább 100 g szénhidrát", () => {
    let computed = 0;
    let refused = 0;
    for (const p of grid()) {
      const r = computeTargets(p);
      if (!r.ok) {
        refused++;
        expect(r.reason).toMatch(/szénhidrát/);
        continue;
      }
      computed++;
      const t = r.targets;
      const bmr = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + { ferfi: 5, no: -161, nem_adom_meg: -78 }[p.sex];
      const tdee = bmr * ACTIVITY_FACTOR[p.activity];
      const floor = Math.max(FLOOR[p.sex], bmr);
      const label = `${p.sex} ${p.weightKg} kg ${p.heightCm} cm ${p.age} év ${p.activity} ${p.goal}/${p.pace}`;

      expect(t.kcal % 10, label).toBe(0);
      expect(t.kcal, `${label}: alsó határ`).toBeGreaterThanOrEqual(Math.round(floor / 10) * 10 - 10);
      if (p.goal === "tartas") expect(Math.abs(t.kcal - Math.max(tdee, floor)), label).toBeLessThanOrEqual(5);
      if (p.goal === "fogyas") {
        expect(t.kcal, `${label}: nem több a fenntartónál`).toBeLessThanOrEqual(Math.max(tdee, floor) + 5);
        expect(tdee - t.kcal, `${label}: legfeljebb 500 kcal hiány`).toBeLessThanOrEqual(505);
        expect(tdee - t.kcal, `${label}: legfeljebb a fenntartó ${p.pace === "kozepes" ? 20 : 15}%-a`).toBeLessThanOrEqual(tdee * (p.pace === "kozepes" ? 0.2 : 0.15) + 5);
      }
      if (p.goal === "izomepites") {
        expect(t.kcal, label).toBeGreaterThanOrEqual(Math.max(tdee, floor) - 5);
        expect(t.kcal - Math.max(tdee, floor), `${label}: legfeljebb +300 kcal`).toBeLessThanOrEqual(305);
      }

      const ideal = 25 * (p.heightCm / 100) ** 2;
      const ref = bmiOf(p.weightKg, p.heightCm) > 30 ? ideal + 0.4 * (p.weightKg - ideal) : p.weightKg;
      expect(Math.abs(t.protein - PROTEIN_PER_KG[p.goal] * ref), `${label}: fehérje/kg`).toBeLessThanOrEqual(0.5);
      expect(t.fat, `${label}: zsír legalább 0,6 g/kg`).toBeGreaterThanOrEqual(Math.round(0.6 * ref) - 0.5);
      expect(t.carbs, label).toBeGreaterThanOrEqual(100);
      // The macros give the energy (each gram rounded: at most ±8,5 kcal).
      expect(Math.abs(t.protein * 4 + t.carbs * 4 + t.fat * 9 - t.kcal), `${label}: makrók összege`).toBeLessThanOrEqual(9);
    }
    // The grid is mostly computable; the refused ones are the small-energy, high-protein corners.
    expect(computed).toBeGreaterThan(refused * 5);
  });

  it("ugyanarra a testre: fogyás ≤ tartás ≤ izomépítés energiában; fehérje: tartás < fogyás < izomépítés", () => {
    for (const p of grid()) {
      if (p.goal !== "tartas") continue;
      const of = (goal: Goal, pace: "lassu" | "kozepes" = "lassu") => computeTargets({ ...p, goal, pace });
      const [loss, fast, keep, gain] = [of("fogyas"), of("fogyas", "kozepes"), of("tartas"), of("izomepites")];
      if (!loss.ok || !fast.ok || !keep.ok || !gain.ok) continue;
      expect(fast.targets.kcal).toBeLessThanOrEqual(loss.targets.kcal);
      expect(loss.targets.kcal).toBeLessThanOrEqual(keep.targets.kcal);
      expect(keep.targets.kcal).toBeLessThanOrEqual(gain.targets.kcal);
      expect(keep.targets.protein).toBeLessThan(loss.targets.protein);
      expect(loss.targets.protein).toBeLessThan(gain.targets.protein);
    }
  });

  it("kockázat: 18,5 alatti vagy 40 feletti BMI-nél nincs automatikus terv", () => {
    for (const p of grid()) {
      const bmi = bmiOf(p.weightKg, p.heightCm);
      const risk = assessRisk(p, { pregnancy: false, chronicDisease: false, eatingDisorder: false, medicalDiet: false, recentSurgery: false, anaphylaxis: false });
      if (bmi < 18.5 || bmi >= 40) expect(risk.risk, `BMI ${bmi.toFixed(1)}`).toBe(true);
    }
  });
});

describe("MI-tervező a rácson: ha tervet ad, az pontos", () => {
  it("3, 4 és 5 étkezésnél minden nap a tűréshatáron belül, minden adag a recept tartományában – vagy nincs terv, indokkal", () => {
    const { pools, map } = demoPools();
    let planned = 0;
    let declined = 0;
    let i = 0;
    let k = 0;
    const goalsPlanned = new Set<string>();
    for (const p of grid()) {
      if (i++ % 37 !== 0) continue; // a spread sample of the grid (37 is prime, so every goal and body type comes up)
      const risk = assessRisk(p, { pregnancy: false, chronicDisease: false, eatingDisorder: false, medicalDiet: false, recentSurgery: false, anaphylaxis: false });
      const r = computeTargets(p);
      if (risk.risk || !r.ok) continue;
      const meals = [3, 4, 5][k++ % 3];
      const week = planWeek(DAYS, slotsFor(meals), pools, r.targets, { likedCategories: [] }, i);
      if (!week.ok) {
        declined++;
        expect(week.reason).toBeTruthy();
        continue;
      }
      planned++;
      goalsPlanned.add(p.goal);
      for (const d of week.days) {
        expect(validateDay(d.meals, map, r.targets).ok).toBe(true);
        for (const m of d.meals) {
          expect(PORTION_FACTORS).toContain(m.portionFactor);
          expect(map.has(m.recipeId)).toBe(true);
          expect(mealWithinRules(map.get(m.recipeId)!, m)).toBeNull();
        }
      }
    }
    expect(goalsPlanned).toEqual(new Set(["fogyas", "tartas", "izomepites"]));
    // Reported in the audit: how much of the grid the demo catalogue can serve.
    console.info(`MI-rács: ${planned} terv, ${declined} indokolt elutasítás`);
  }, 120_000);
});
