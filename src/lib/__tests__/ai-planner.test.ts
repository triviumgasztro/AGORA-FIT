import { describe, expect, it } from "vitest";
import { foods } from "@/data/foods";
import { DAYS, PORTION_FACTORS, ZERO, addNutrition } from "@/lib/diet-editor";
import { INGREDIENT_DATA, RECIPES } from "@/server/db/demo";
import {
  assessRisk,
  computeTargets,
  FORMULA_VERSION,
  lossOutlook,
  MAX_WEEKLY_LOSS_SHARE,
  slotsFor,
  slotShares,
  validateProfile,
  type ProfileInput,
  type Screening,
} from "../ai-planner/targets";
import { checkDay, fitMeal, mealNutrition, mealWithinRules, planDay, planWeek, portionItems, validateDay, type Candidate } from "../ai-planner/plan";

const profile: ProfileInput = {
  sex: "no",
  age: 32,
  heightCm: 168,
  weightKg: 70,
  targetWeightKg: 64,
  goal: "fogyas",
  pace: "lassu",
  activity: "mersekelt",
  workType: "ulo",
  trainingPerWeek: 3,
  trainingType: "ero",
  mealsPerDay: 3,
  dietStyle: "mindenevo",
  likedCategories: [],
};
const noRisk: Screening = { pregnancy: false, chronicDisease: false, eatingDisorder: false, medicalDiet: false, recentSurgery: false, anaphylaxis: false };

/** The demo MI catalogue (the same recipes the Preview database gets), as planner candidates. */
function demoPools(all = false) {
  let id = 0;
  const cands: Candidate[] = RECIPES.filter((r) => !r.draft && (all || r.mi)).map((r) => {
    const rid = ++id;
    return {
      recipeId: rid,
      name: r.name,
      slot: r.slot,
      categories: r.lines.map(([s]) => INGREDIENT_DATA[s].category),
      items: r.lines.map(([slug, base, min, max], i) => ({
        recipeItemId: rid * 100 + i,
        ingredientId: rid * 100 + i,
        base,
        min: min ?? base,
        max: max ?? base,
        per100: foods[slug].per100,
      })),
    };
  });
  const pools: Record<string, Candidate[]> = {};
  for (const c of cands) (pools[c.slot] ??= []).push(c);
  return { cands, pools, map: new Map(cands.map((c) => [c.recipeId, c])) };
}

describe("MI-kérdőív és célértékek (4.2)", () => {
  it("Mifflin–St Jeor, aktivitási szorzó, fogyási levonás és makrók", () => {
    const r = computeTargets(profile);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // BMR = 10·70 + 6,25·168 − 5·32 − 161 = 1429; TDEE = 1429 · 1,55 = 2214,95; −15% (332) → 1882,7 → 1880.
    expect(r.targets.bmr).toBe(1429);
    expect(r.targets.tdee).toBe(2215);
    expect(r.targets.kcal).toBe(1880);
    expect(r.targets.protein).toBe(126); // 1,8 g/kg
    expect(r.targets.fat).toBe(57); // 27,5% energia
    expect(r.targets.carbs).toBe(Math.round((1880 - 126 * 4 - 57 * 9) / 4));
    expect(r.targets.formulaVersion).toBe(FORMULA_VERSION);
  });

  it("a fogyás levonása legfeljebb napi 500 kcal, és soha nem megy a BMR, illetve a minimum alá", () => {
    const big = computeTargets({ ...profile, sex: "ferfi", weightKg: 120, heightCm: 190, activity: "nagyon_aktiv", pace: "kozepes" });
    expect(big.ok && big.targets.tdee - big.targets.kcal).toBeLessThanOrEqual(505);
    const small = computeTargets({ ...profile, weightKg: 50, heightCm: 155, age: 60, activity: "ulo", pace: "kozepes" });
    expect(small.ok && small.targets.kcal).toBeGreaterThanOrEqual(1200);
    expect(small.ok && small.targets.kcal).toBeGreaterThanOrEqual(small.ok ? small.targets.bmr - 5 : 0);
  });

  it("izomépítésnél legfeljebb +300 kcal, 2,0 g/kg fehérje", () => {
    const r = computeTargets({ ...profile, sex: "ferfi", weightKg: 80, heightCm: 182, goal: "izomepites", targetWeightKg: null });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.targets.kcal - r.targets.tdee).toBeLessThanOrEqual(305);
    expect(r.targets.protein).toBe(160);
  });

  it("30 feletti BMI-nél korrigált testsúllyal számol fehérjét", () => {
    const r = computeTargets({ ...profile, weightKg: 110, targetWeightKg: 95 });
    expect(r.ok && r.targets.protein).toBeLessThan(1.8 * 110);
  });

  it("érvénytelen vagy ellentmondásos válaszokat elutasít", () => {
    expect(validateProfile({ ...profile, age: 7 }).age).toBeTruthy();
    expect(validateProfile({ ...profile, heightCm: 300 }).heightCm).toBeTruthy();
    expect(validateProfile({ ...profile, targetWeightKg: 75 }).targetWeightKg).toBeTruthy();
    expect(validateProfile({ ...profile, mealsPerDay: 6 }).mealsPerDay).toBeTruthy();
    expect(validateProfile(profile)).toEqual({});
  });

  it("kockázati jelzés: szűrőkérdés, kiskorú, szélsőséges BMI vagy irreális cél – anafilaxia nem, azt súlyos allergiaként kell jelölni", () => {
    expect(assessRisk(profile, noRisk).risk).toBe(false);
    expect(assessRisk(profile, { ...noRisk, pregnancy: true }).risk).toBe(true);
    expect(assessRisk(profile, { ...noRisk, eatingDisorder: true }).risk).toBe(true);
    expect(assessRisk({ ...profile, age: 16 }, noRisk).risk).toBe(true);
    expect(assessRisk({ ...profile, weightKg: 50 }, noRisk).risk).toBe(true); // BMI 17,7
    expect(assessRisk({ ...profile, weightKg: 120, heightCm: 170, targetWeightKg: 100 }, noRisk).risk).toBe(true); // BMI 41,5
    expect(assessRisk({ ...profile, targetWeightKg: 50 }, noRisk).risk).toBe(true); // cél-BMI 17,7
    const ana = assessRisk(profile, { ...noRisk, anaphylaxis: true });
    expect(ana.risk).toBe(false);
    expect(ana.needsSevereMarking).toBe(true);
  });

  it("85 → 75 kg önmagában nem kockázat: a döntés a teljes profilból jön (BMI, cél-BMI, arány, ütem, szűrés, életkor)", () => {
    const base: ProfileInput = { ...profile, weightKg: 85, targetWeightKg: 75 };
    let checked = 0;
    for (const sex of ["no", "ferfi", "nem_adom_meg"] as const)
      for (let heightCm = 150; heightCm <= 200; heightCm += 5)
        for (const age of [18, 30, 45, 65])
          for (const pace of ["lassu", "kozepes"] as const)
            for (const activity of ["ulo", "mersekelt", "nagyon_aktiv"] as const) {
              const r = assessRisk({ ...base, sex, heightCm, age, pace, activity }, noRisk);
              expect(r.reasons, `${sex} ${heightCm} cm ${age} év ${pace} ${activity}`).toEqual([]);
              checked++;
            }
    expect(checked).toBe(3 * 11 * 4 * 2 * 3);
    // The same goal is stopped only by another part of the profile – and the reason says which, with its numbers.
    expect(assessRisk({ ...base, heightCm: 145 }, noRisk).reasons).toEqual(["A testtömegindexed (BMI 40,4) 40 vagy több, ezért az étrendedet orvossal érdemes egyeztetni."]);
    expect(assessRisk({ ...base, heightCm: 205 }, noRisk).reasons).toEqual(["A célsúlyod (75 kg, BMI 17,8) a normál tartomány alatt van."]);
    expect(assessRisk({ ...base, age: 17 }, noRisk).risk).toBe(true);
    expect(assessRisk(base, { ...noRisk, chronicDisease: true }).risk).toBe(true);
  });

  it("a ténylegesen kockázatos célok továbbra is blokkolva: a testsúly ötödénél nagyobb fogyás, normál alatti célsúly", () => {
    expect(assessRisk({ ...profile, heightCm: 180, weightKg: 100, targetWeightKg: 75 }, noRisk).reasons).toEqual([
      "A kitűzött fogyás a jelenlegi testsúlyod 25%-a (100 → 75 kg). A testsúly ötödénél nagyobb fogyást orvosi felügyelettel érdemes megtervezni.",
    ]);
    // Exactly a fifth is still accepted; a little more is not.
    expect(assessRisk({ ...profile, heightCm: 180, weightKg: 100, targetWeightKg: 80 }, noRisk).risk).toBe(false);
    expect(assessRisk({ ...profile, heightCm: 180, weightKg: 100, targetWeightKg: 79.5 }, noRisk).risk).toBe(true);
    expect(assessRisk({ ...profile, heightCm: 170, weightKg: 60, targetWeightKg: 52 }, noRisk).reasons).toEqual(["A célsúlyod (52 kg, BMI 18) a normál tartomány alatt van."]);
  });

  it("várható ütem és időtartam: a napi hiány legfeljebb 500 kcal, így heti ~0,45 kg fölé nem megy; a nagyobb cél csak hosszabb", () => {
    const man: ProfileInput = { ...profile, sex: "ferfi", age: 35, heightCm: 178, weightKg: 85, targetWeightKg: 75, pace: "kozepes", activity: "enyhe" };
    const t = computeTargets(man);
    if (!t.ok) throw new Error(t.reason);
    const o = lossOutlook(man)!;
    expect(o.deficit).toBe(t.targets.tdee - t.targets.kcal);
    expect(o.weeklyKg).toBeCloseTo((o.deficit * 7) / 7700, 9);
    expect(o.weeks).toBe(Math.ceil(10 / o.weeklyKg));
    expect(lossOutlook({ ...man, targetWeightKg: 65 })!.weeklyKg).toBeCloseTo(o.weeklyKg, 9); // twice the goal: same pace, longer
    expect(lossOutlook({ ...man, goal: "tartas", targetWeightKg: null })).toBeNull();
    expect(lossOutlook(man, { tdee: 2500, kcal: 2000 })).toEqual({ deficit: 500, weeklyKg: 500 / 1100, weeks: Math.ceil(10 / (500 / 1100)) });
    // Over every valid adult profile shape the formula's pace stays within 1 % of the body weight a week.
    for (const sex of ["no", "ferfi"] as const)
      for (let weightKg = 50; weightKg <= 150; weightKg += 10)
        for (const heightCm of [155, 170, 185])
          for (const activity of ["ulo", "nagyon_aktiv"] as const) {
            const out = lossOutlook({ ...man, sex, weightKg, heightCm, activity, pace: "kozepes", targetWeightKg: null });
            if (out) expect(out.weeklyKg).toBeLessThanOrEqual(weightKg * MAX_WEEKLY_LOSS_SHARE);
          }
  });

  it("étkezések és arányok 3, 4 és 5 étkezésnél", () => {
    expect(slotsFor(3)).toEqual(["reggeli", "ebed", "vacsora"]);
    expect(slotsFor(4)).toEqual(["reggeli", "ebed", "uzsonna", "vacsora"]);
    for (const n of [3, 4, 5]) {
      const sum = Object.values(slotShares(slotsFor(n))).reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 9);
    }
  });
});

describe("MI-tervező: választás, hangolás, független ellenőrzés (4.3)", () => {
  const targets = (p: ProfileInput) => {
    const r = computeTargets(p);
    if (!r.ok) throw new Error(r.reason);
    return r.targets;
  };

  it("a demó MI-kínálatból hétnapos tervet készít, minden nap a tűréshatáron belül", () => {
    const { pools, map } = demoPools();
    const t = targets(profile);
    const week = planWeek(DAYS, slotsFor(3), pools, t, { likedCategories: [] }, 42);
    expect(week.ok).toBe(true);
    expect(week.days).toHaveLength(7);
    for (const d of week.days) {
      expect(d.meals.map((m) => m.slot)).toEqual(["reggeli", "ebed", "vacsora"]);
      // Independent re-check from scratch.
      expect(validateDay(d.meals, map, t).ok).toBe(true);
      for (const m of d.meals) {
        expect(PORTION_FACTORS).toContain(m.portionFactor);
        expect(mealWithinRules(map.get(m.recipeId)!, m)).toBeNull();
      }
    }
  });

  it("ugyanarra a bemenetre ugyanazt a tervet adja (determinisztikus)", () => {
    const { pools } = demoPools();
    const t = targets(profile);
    const a = planWeek(DAYS, slotsFor(4), pools, t, { likedCategories: [] }, 7);
    const b = planWeek(DAYS, slotsFor(4), pools, t, { likedCategories: [] }, 7);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("csak a kapott (biztonságos) ételek közül választ – nem talál ki ételt vagy összetevőt", () => {
    const { pools, cands } = demoPools();
    const ids = new Set(cands.map((c) => c.recipeId));
    const itemIds = new Set(cands.flatMap((c) => c.items.map((i) => i.recipeItemId)));
    const week = planWeek(DAYS, slotsFor(5), pools, targets(profile), { likedCategories: [] }, 1);
    for (const m of week.days.flatMap((d) => d.meals)) {
      expect(ids.has(m.recipeId)).toBe(true);
      for (const i of m.items) expect(itemIds.has(i.recipeItemId)).toBe(true);
    }
  });

  it("változatosság: ugyanaz az ebéd nem kerül két egymást követő napra, és több különböző ételt használ", () => {
    const { pools } = demoPools(true);
    const week = planWeek(DAYS, slotsFor(3), pools, targets(profile), { likedCategories: [] }, 3);
    expect(week.ok).toBe(true);
    const lunches = week.days.map((d) => d.meals.find((m) => m.slot === "ebed")!.recipeId);
    for (let i = 1; i < lunches.length; i++) expect(lunches[i]).not.toBe(lunches[i - 1]);
    expect(new Set(lunches).size).toBeGreaterThanOrEqual(2);
  });

  it("a heti korlátot (legfeljebb kétszer) betartja, ha a célértékek így is elérhetők", () => {
    // Six interchangeable lunches with identical nutrition: every combination passes, so variety decides.
    const base = demoPools().pools.ebed[0];
    const lunches = Array.from({ length: 6 }, (_, k) => ({ ...base, recipeId: 900 + k, name: `Ebéd ${k}`, items: base.items.map((i) => ({ ...i, recipeItemId: i.recipeItemId + 9000 + k * 10 })) }));
    const { pools } = demoPools();
    const week = planWeek(DAYS, slotsFor(3), { ...pools, ebed: lunches }, targets(profile), { likedCategories: [] }, 11);
    const uses = new Map<number, number>();
    for (const d of week.days) {
      const r = d.meals.find((m) => m.slot === "ebed")!.recipeId;
      uses.set(r, (uses.get(r) ?? 0) + 1);
    }
    expect(Math.max(...uses.values())).toBeLessThanOrEqual(2);
  });

  it("ha egy étkezéshez nincs biztonságos étel, nem készít tervet, és megmondja, miért", () => {
    const { pools } = demoPools();
    const r = planDay("hetfo", slotsFor(3), { ...pools, vacsora: [] }, targets(profile), { uses: new Map(), previous: {} }, { likedCategories: [] }, 1);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/vacsora/);
  });

  it("ha a célértékek a kínálatból nem érhetők el, nem ad pontatlan tervet (sikertelen)", () => {
    const { pools } = demoPools();
    // Very few calories with a protein-rich catalogue: cannot be met within the tolerances.
    const r = planDay("hetfo", slotsFor(3), pools, { kcal: 1200, protein: 40, carbs: 200, fat: 30 }, { uses: new Map(), previous: {} }, { likedCategories: [] }, 1);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/nem érhetők el/);
  });

  it("a tűréshatár-ellenőrzés: energia ±5%, fehérje ±10%, szénhidrát és zsír ±15%", () => {
    const t = { kcal: 2000, protein: 100, carbs: 250, fat: 70 };
    expect(checkDay({ kcal: 2099, protein: 109, carbs: 287, fat: 80 }, t).ok).toBe(true);
    expect(checkDay({ kcal: 2101, protein: 100, carbs: 250, fat: 70 }, t).problems[0]).toMatch(/energia/);
    expect(checkDay({ kcal: 2000, protein: 111, carbs: 250, fat: 70 }, t).problems[0]).toMatch(/fehérje/);
  });

  it("adagváltás: minden mennyiség a recept tartományán belül marad", () => {
    const { cands } = demoPools();
    for (const c of cands) {
      for (const f of PORTION_FACTORS) expect(mealWithinRules(c, { recipeId: c.recipeId, slot: c.slot, portionFactor: f, items: portionItems(c, f) })).toBeNull();
    }
  });

  it("a tartományon kívüli mennyiséget, a nem választható adagot és az idegen összetevőt az ellenőrző elutasítja", () => {
    const { cands } = demoPools();
    const c = cands[0];
    const items = portionItems(c, 1);
    expect(mealWithinRules(c, { recipeId: c.recipeId, slot: c.slot, portionFactor: 1, items: [{ ...items[0], amount: c.items[0].max + 1 }, ...items.slice(1)] })).toMatch(/tartományon/);
    expect(mealWithinRules(c, { recipeId: c.recipeId, slot: c.slot, portionFactor: 1.1, items })).toMatch(/adag/);
    expect(mealWithinRules(c, { recipeId: c.recipeId, slot: c.slot, portionFactor: 1, items: [{ ...items[0], ingredientId: -1 }, ...items.slice(1)] })).toMatch(/Ismeretlen/);
  });

  it("csere: az új ételt a nap többi étkezéséhez igazítja", () => {
    const { pools } = demoPools();
    const t = targets(profile);
    const day = planDay("kedd", slotsFor(3), pools, t, { uses: new Map(), previous: {} }, { likedCategories: [] }, 5);
    expect(day.ok).toBe(true);
    const lunch = day.meals.find((m) => m.slot === "ebed")!;
    const other = pools.ebed.find((c) => c.recipeId !== lunch.recipeId)!;
    const rest = day.meals
      .filter((m) => m.slot !== "ebed")
      .reduce((s, m) => addNutrition(s, mealNutrition(pools[m.slot].find((c) => c.recipeId === m.recipeId)!, m.items)), ZERO);
    const fitted = fitMeal(other, rest, t, { ...t, kcal: t.kcal * slotShares(slotsFor(3)).ebed });
    expect(mealWithinRules(other, { recipeId: other.recipeId, slot: "ebed", ...fitted })).toBeNull();
    const total = addNutrition(rest, mealNutrition(other, fitted.items));
    expect(Math.abs(total.kcal - t.kcal) / t.kcal).toBeLessThan(0.08);
  });
});
