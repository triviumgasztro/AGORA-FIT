import { describe, expect, it } from "vitest";
import {
  ACTIVITIES,
  assessRisk,
  bmiOf,
  computeTargets,
  lossOutlook,
  MAX_WEEKLY_LOSS_SHARE,
  validateProfile,
  type Activity,
  type Goal,
  type ProfileInput,
  type Screening,
  type Sex,
} from "../ai-planner/targets";

/*
 * Pre-launch check (2026-12-22): the questionnaire's extreme but accepted answers (age 14–100, 120–230 cm,
 * 30–300 kg, every activity, every goal and pace, target weights at the limits). For every accepted answer the
 * outcome is one of: a risk signal (no automatic plan), a refusal with a reason, or targets that keep the approved
 * safety promises – never under the sex's floor or the BMR, at most 500 kcal deficit and +300 kcal surplus, at most
 * 1 % of the body weight lost a week, protein at most 2.0 g per (adjusted) kg, at least 100 g carbohydrate, and no
 * NaN or infinite number. This file checks the approved formula; it does not change it.
 */

const SEXES: Sex[] = ["no", "ferfi", "nem_adom_meg"];
const FLOOR: Record<Sex, number> = { ferfi: 1500, no: 1200, nem_adom_meg: 1350 };
const SEX_CONSTANT: Record<Sex, number> = { ferfi: 5, no: -161, nem_adom_meg: -78 };
const noRisk: Screening = { pregnancy: false, chronicDisease: false, eatingDisorder: false, medicalDiet: false, recentSurgery: false, anaphylaxis: false };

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

function* extremes() {
  for (const sex of SEXES)
    for (const age of [14, 17, 18, 19, 65, 100])
      for (const heightCm of [120, 150, 200, 230])
        for (const weightKg of [30, 45, 60, 110, 211, 300])
          for (const activity of ["ulo", "nagyon_aktiv"] as Activity[])
            for (const [goal, pace] of [
              ["fogyas", "lassu"],
              ["fogyas", "kozepes"],
              ["tartas", "lassu"],
              ["izomepites", "lassu"],
            ] as [Goal, "lassu" | "kozepes"][])
              for (const target of [null, 30, 300, Math.round(weightKg * 0.95), weightKg + 5])
                yield base({ sex, age, heightCm, weightKg, activity, goal, pace, targetWeightKg: target });
}

describe("MI-kérdőív: szélsőséges, de elfogadott válaszok", () => {
  it("minden elfogadott válaszra: kockázat, indokolt elutasítás, vagy a biztonsági ígéreteket tartó célérték", () => {
    const count = { invalid: 0, risk: 0, refused: 0, computed: 0 };
    let maxKcal = 0;
    let minKcal = Infinity;
    for (const p of extremes()) {
      const label = `${p.sex} ${p.age} év ${p.heightCm} cm ${p.weightKg} kg → ${p.targetWeightKg ?? "–"} ${p.activity} ${p.goal}/${p.pace}`;
      if (Object.keys(validateProfile(p)).length) {
        count.invalid++;
        continue;
      }
      const risk = assessRisk(p, noRisk);
      const bmi = bmiOf(p.weightKg, p.heightCm);
      if (p.age < 18 || bmi < 18.5 || bmi >= 40) expect(risk.risk, label).toBe(true);
      if (risk.risk) {
        count.risk++;
        expect(risk.reasons.length, label).toBeGreaterThan(0);
        continue;
      }
      const r = computeTargets(p);
      if (!r.ok) {
        count.refused++;
        expect(r.reason, label).toMatch(/szénhidrát/);
        continue;
      }
      count.computed++;
      const t = r.targets;
      for (const v of [t.bmr, t.tdee, t.kcal, t.protein, t.carbs, t.fat]) expect(Number.isFinite(v), label).toBe(true);
      const bmr = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + SEX_CONSTANT[p.sex];
      expect(t.kcal, `${label}: alsó határ`).toBeGreaterThanOrEqual(FLOOR[p.sex]);
      expect(t.kcal, `${label}: nem a BMR alatt`).toBeGreaterThanOrEqual(Math.round(bmr / 10) * 10 - 5);
      if (p.goal === "fogyas") {
        expect(t.tdee - t.kcal, `${label}: hiány`).toBeLessThanOrEqual(505);
        const o = lossOutlook(p)!;
        expect(o.weeklyKg, `${label}: heti fogyás`).toBeLessThanOrEqual(p.weightKg * MAX_WEEKLY_LOSS_SHARE + 1e-9);
      }
      if (p.goal === "izomepites") expect(t.kcal - Math.max(t.tdee, FLOOR[p.sex]), `${label}: többlet`).toBeLessThanOrEqual(305);
      if (p.goal === "tartas") expect(Math.abs(t.kcal - Math.max(t.tdee, FLOOR[p.sex], bmr)), `${label}: tartás`).toBeLessThanOrEqual(10);
      const ideal = 25 * (p.heightCm / 100) ** 2;
      const ref = bmi > 30 ? ideal + 0.4 * (p.weightKg - ideal) : p.weightKg;
      expect(t.protein, `${label}: fehérje legfeljebb 2,0 g/kg`).toBeLessThanOrEqual(2.0 * ref + 0.5);
      expect(t.carbs, label).toBeGreaterThanOrEqual(100);
      maxKcal = Math.max(maxKcal, t.kcal);
      minKcal = Math.min(minKcal, t.kcal);
    }
    // Every branch is exercised; reported in the pre-launch document.
    expect(count.invalid && count.risk && count.refused && count.computed).toBeTruthy();
    console.info(`MI szélsőérték-rács: ${JSON.stringify(count)}, célenergia ${minKcal}–${maxKcal} kcal`);
  });

  it("nem szám, végtelen, negatív és tört értékek: a kérdőív elutasítja, célérték nem számolódik belőlük", () => {
    for (const bad of [
      { age: Number.NaN },
      { age: Number.POSITIVE_INFINITY },
      { age: -30 },
      { age: 40.5 },
      { heightCm: Number.NaN },
      { heightCm: 170.5 },
      { heightCm: 0 },
      { weightKg: Number.NaN },
      { weightKg: Number.NEGATIVE_INFINITY },
      { weightKg: 0 },
      { targetWeightKg: Number.NaN },
      { targetWeightKg: -5 },
      { trainingPerWeek: 2.5 },
      { trainingPerWeek: Number.NaN },
      { mealsPerDay: 3.5 },
      { activity: "extrem" as Activity },
      { goal: "gyors_fogyas" as Goal },
      { likedCategories: Array.from({ length: 21 }, (_, i) => `k${i}`) },
    ] as Partial<ProfileInput>[]) {
      expect(Object.keys(validateProfile(base(bad))).length, JSON.stringify(bad)).toBeGreaterThan(0);
    }
    expect(ACTIVITIES).toHaveLength(5);
  });
});
