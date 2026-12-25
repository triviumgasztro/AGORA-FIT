import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { setAiReviewSettings } from "@/server/dal/admin-ai";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, registerCustomer, type AuthUser } from "@/server/auth/core";
import * as ai from "@/server/dal/ai-plan";
import { approveAssessment, createAssessment, setRecipeStatus } from "@/server/dal/admin-kinalat";
import { addDays, todayIso } from "@/lib/ordering/calendar";
import { assessRisk, computeTargets, validateProfile, type DietStyle, type Goal, type ProfileInput, type Screening, type Sex } from "@/lib/ai-planner/targets";
import type { Allergen } from "@/server/db/schema";

/*
 * Pre-launch check (2026-12-22) of the self-service planner on the database, beyond ai-plan.test.ts:
 *  - a matrix of bodies × goals × meals per day × diet styles, extreme but valid bodies included: a plan is either
 *    within the tolerances, made only of approved dishes of the active MI catalogue and true to the diet style,
 *    or it is refused with a reason (and nothing inaccurate is saved); a risk profile gets no plan at all;
 *  - an independent allergen re-check of every generation, swap, meal and day re-plan, straight from the database
 *    (ingredients' recorded allergens, the recipes' and ingredients' „nyomokban” records, the assessments);
 *  - a severe allergy: no dish at all without an approved assessment, and only the assessed dishes with one;
 *  - a recipe withdrawn after the plan was made: flagged, never offered again, never chosen by a re-plan.
 * The formula and the safety rules are the approved ones; this file only checks them.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = todayIso(Date.now());
const u = {} as Record<"admin" | "admin2" | "g1" | "g2" | "g3", AuthUser>;
const noRisk: Screening = { pregnancy: false, chronicDisease: false, eatingDisorder: false, medicalDiet: false, recentSurgery: false, anaphylaxis: false };

const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const asGuest = (user: AuthUser, q: SQL) => withContext(conn.db, contextOf(user), async (tx) => (await tx.execute(q)).rows as Record<string, unknown>[]);

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}

async function selfGuest(email: string, goal: Goal) {
  const r = await registerCustomer(conn.db, {
    lastName: "Mátrix",
    firstName: "Vendég",
    email,
    phone: "+36 30 123 4567",
    password: PASSWORD,
    passwordConfirm: PASSWORD,
    trainerCode: "",
    acceptTerms: true,
    acceptHealthData: true,
    path: "onallo",
    acceptAiPlanning: true,
    goal,
  });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return login(email);
}

const profileOf = (o: Partial<ProfileInput>): ProfileInput => ({
  sex: "no",
  age: 35,
  heightCm: 170,
  weightKg: 70,
  targetWeightKg: null,
  goal: "tartas",
  pace: "lassu",
  activity: "mersekelt",
  workType: "ulo",
  // 3 a week: the level the answers support for "mérsékelten aktív" (0025); with 2 the targets would wait for review.
  // The trainings do not enter the formula, so the targets are the same as before.
  trainingPerWeek: 3,
  trainingType: "ero",
  mealsPerDay: 3,
  dietStyle: "mindenevo",
  likedCategories: [],
  ...o,
});

/** The guest's current AI draft, if any. */
const draftOf = async (user: AuthUser) => (await ai.getAiStatus(conn.db, user, today)).draftId;

/**
 * Every meal of the diet that breaks a rule, checked from the database alone (not through the planner's pool):
 * an unapproved or inactive recipe or one outside the active MI catalogue, a line from another recipe, a contained
 * allergen of the guest, a severe allergen without the recipe's approved assessment (app_recipe_severe_ok),
 * a meat or fish ingredient against the diet style.
 */
async function violations(dietId: number, customerEmail: string, style: DietStyle) {
  return sys(sql`
    with g as (
      select c.id as customer_id from customers c join users us on us.id = c.user_id where us.email = ${customerEmail}
    ), al as (
      select ca.allergen, ca.severity from customer_allergies ca join g on g.customer_id = ca.customer_id
    )
    select m.id, m.day::text as day, m.slot::text as slot, r.name,
      case
        when r.id is null then 'nincs recept'
        when not (r.status = 'jovahagyva' and r.active) then 'nem jóváhagyott vagy inaktív recept'
        when not exists (select 1 from catalog_recipes cr join catalogs k on k.id = cr.catalog_id
                         where cr.recipe_id = r.id and k.kind = 'mi' and k.active) then 'nincs az aktív MI-kínálatban'
        when exists (select 1 from diet_meal_items x join recipe_items ri on ri.id = x.recipe_item_id
                     where x.meal_id = m.id and ri.recipe_id <> m.recipe_id) then 'idegen receptsor'
        when exists (select 1 from diet_meal_items x join ingredients i on i.id = x.ingredient_id join al on al.allergen = any(i.allergens)
                     where x.meal_id = m.id) then 'a vendég allergénjét tartalmazza'
        when exists (select 1 from diet_meal_items x join ingredients i on i.id = x.ingredient_id
                     where x.meal_id = m.id and i.allergens is null) and exists (select 1 from al) then 'hiányzó allergénadat'
        when exists (select 1 from al where al.severity = 'sulyos' and not app_recipe_severe_ok(r.id, al.allergen)) then 'súlyos allergia jóváhagyott értékelés nélkül'
        when ${style} <> 'mindenevo' and exists (select 1 from diet_meal_items x join ingredients i on i.id = x.ingredient_id
                     where x.meal_id = m.id and i.category = 'Hús') then 'hús a vegetáriánus/pescetáriánus étrendben'
        when ${style} = 'vegetarianus' and exists (select 1 from diet_meal_items x join ingredients i on i.id = x.ingredient_id
                     where x.meal_id = m.id and i.category = 'Hal') then 'hal a vegetáriánus étrendben'
      end as problem
    from diet_meals m left join recipes r on r.id = m.recipe_id
    where m.diet_id = ${dietId}
  `).then((rows) => rows.filter((x) => x.problem !== null));
}

/** The allergens (contained + „nyomokban”) of every meal in the diet, from the database. */
async function mealAllergens(dietId: number) {
  const rows = await sys(sql`
    select m.id,
      coalesce((select array_agg(distinct a) from diet_meal_items x join ingredients i on i.id = x.ingredient_id, unnest(i.allergens) a where x.meal_id = m.id), '{}') as contains,
      coalesce((select array_agg(distinct cc.allergen) from (
          select rc.allergen from recipe_cross_contact rc where rc.recipe_id = m.recipe_id and rc.risk = 'nyomokban'
          union select ic.allergen from diet_meal_items x join ingredient_cross_contact ic on ic.ingredient_id = x.ingredient_id where x.meal_id = m.id
        ) cc), '{}') as traces
    from diet_meals m where m.diet_id = ${dietId}`);
  const arr = (v: unknown) => (Array.isArray(v) ? v : String(v).replace(/[{}]/g, "").split(",").filter(Boolean)) as Allergen[];
  return rows.map((r) => ({ id: Number(r.id), contains: arr(r.contains), traces: arr(r.traces) }));
}

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.admin = await login("admin@example.hu");
  u.admin2 = await login("admin2@example.hu");
  u.g1 = await selfGuest("mi.matrix1@teszt.hu", "tartas");
  u.g2 = await selfGuest("mi.matrix2@teszt.hu", "fogyas");
  u.g3 = await selfGuest("mi.matrix3@teszt.hu", "izomepites");
  // TESZTADAT, nem üzleti érték: ez a fájl a tervezés működését vizsgálja, ezért minden célértéket az automatikus
  // tartományba enged. A célérték-felülvizsgálatot (0025) az ai-target-review.test.ts vizsgálja.
  const range = await setAiReviewSettings(conn.db, u.admin, 1, 100_000, "tesztadat – a tervezés működésének vizsgálatához");
  if (!range.ok) throw new Error(range.error);
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

/* ------------------------------------------------------------------------------------------------ the matrix */

const BODIES: { label: string; sex: Sex; age: number; heightCm: number; weightKg: number }[] = [
  { label: "fiatal nő", sex: "no", age: 24, heightCm: 160, weightKg: 56 },
  { label: "középkorú férfi", sex: "ferfi", age: 45, heightCm: 182, weightKg: 95 },
  { label: "idős, nemét nem adja meg", sex: "nem_adom_meg", age: 72, heightCm: 168, weightKg: 70 },
  { label: "határérték: 18 éves, 230 cm, 200 kg (BMI 37,8)", sex: "ferfi", age: 18, heightCm: 230, weightKg: 200 },
  { label: "határérték: 100 éves, 150 cm, 45 kg", sex: "no", age: 100, heightCm: 150, weightKg: 45 },
  { label: "határérték: 120 cm, 30 kg (BMI 20,8)", sex: "no", age: 30, heightCm: 120, weightKg: 30 },
];
const GOALS: { goal: Goal; pace: "lassu" | "kozepes"; target: (w: number) => number | null }[] = [
  { goal: "fogyas", pace: "lassu", target: (w) => Math.round(w * 0.92) },
  { goal: "fogyas", pace: "kozepes", target: (w) => Math.round(w * 0.9) },
  { goal: "tartas", pace: "lassu", target: () => null },
  { goal: "izomepites", pace: "lassu", target: (w) => w + 4 },
];
const STYLES: DietStyle[] = ["mindenevo", "pescetarianus", "vegetarianus"];

describe("MI-tervező mátrix az adatbázison", () => {
  it(
    "testtípus × cél × étkezésszám × étrendi irány: pontos terv csak jóváhagyott MI-ételekből, vagy indokolt elutasítás; kockázatnál nincs terv",
    async () => {
      const report: string[] = [];
      const planned = new Set<string>();
      let k = 0;
      for (const body of BODIES) {
        for (const g of GOALS) {
          const meals = ([3, 4, 5] as const)[k % 3];
          const style = STYLES[k % 3];
          k++;
          const p = profileOf({ ...body, goal: g.goal, pace: g.pace, targetWeightKg: g.target(body.weightKg), mealsPerDay: meals, dietStyle: style });
          const label = `${body.label} · ${g.goal}/${g.pace} · ${meals} étkezés · ${style}`;
          const saved = await ai.saveAiProfile(conn.db, u.g1, p, noRisk);
          const risk = assessRisk(p, noRisk);
          const targets = computeTargets(p);
          if (!saved.ok) {
            // Refused at saving, never silently: an invalid answer (e.g. a target weight under 30 kg), or a target that
            // cannot be computed safely.
            const invalid = validateProfile(p);
            if (Object.keys(invalid).length) expect(saved.errors, label).toEqual(invalid);
            else {
              expect(targets.ok, label).toBe(false);
              expect(saved.errors.form, label).toMatch(/szénhidrát/);
            }
            report.push(`${label}: nem menthető – ${Object.values(saved.errors).join(" ")}`);
            continue;
          }
          const before = await draftOf(u.g1);
          const beforeMeals = before ? JSON.stringify(await sys(sql`select id, recipe_id from diet_meals where diet_id = ${before} order by id`)) : null;
          const r = await ai.generatePlan(conn.db, u.g1, { weeks: 1 });
          if (saved.risk) {
            expect(risk.risk, label).toBe(true);
            expect(r.ok, `${label}: kockázatnál nincs terv`).toBe(false);
            if (!r.ok) expect(r.error).toMatch(/nem készítünk automatikus étrendet/);
            report.push(`${label}: kockázat – ${saved.reasons[0]}`);
            continue;
          }
          expect(saved.targets.kcal, label).toBe(targets.ok ? targets.targets.kcal : -1);
          if (!r.ok) {
            // Refused with a reason, recorded for the admin; the earlier draft is untouched.
            expect(r.error, label).toBeTruthy();
            const after = await draftOf(u.g1);
            expect(after, label).toBe(before);
            if (before) expect(JSON.stringify(await sys(sql`select id, recipe_id from diet_meals where diet_id = ${before} order by id`)), label).toBe(beforeMeals);
            const [fail] = await sys(sql`select ok, reason from ai_generations g join customers c on c.id = g.customer_id join users us on us.id = c.user_id
              where us.email = 'mi.matrix1@teszt.hu' order by g.id desc limit 1`);
            expect(fail, label).toMatchObject({ ok: false });
            report.push(`${label}: indokolt elutasítás – ${r.error}`);
            continue;
          }
          const plan = (await ai.getAiPlan(conn.db, u.g1, r.value))!;
          expect(plan.days, label).toHaveLength(7);
          for (const day of plan.days) {
            expect(day.meals, `${label} ${day.day}`).toHaveLength(meals);
            expect(day.check.ok, `${label} ${day.day}: ${day.check.problems.join("; ")}`).toBe(true);
            for (const m of day.meals) expect(m.blocked, `${label} ${m.name}`).toBeNull();
          }
          expect(await violations(r.value, "mi.matrix1@teszt.hu", style), label).toEqual([]);
          planned.add(g.goal);
          report.push(`${label}: terv (${plan.targets.kcal} kcal, ${plan.targets.protein} g fehérje)`);
        }
      }
      // Every goal gets plans somewhere on the matrix; what the demo catalogue cannot serve is refused with a reason.
      console.info(`MI-mátrix az adatbázison:\n  ${report.join("\n  ")}`);
      // Losing and gaining get plans on the demo catalogue. Its known gaps (documented in docs/vegso-indulas-elotti-allapot.md,
      // not a code fault): no vegetarian lunch, and dishes too rich in protein for many maintenance targets – both are
      // refused with the reason above, never planned inaccurately.
      expect(planned.has("fogyas") && planned.has("izomepites")).toBe(true);
    },
    300_000,
  );

  it("kockázati profil (kiskorú, 40 feletti BMI, szűrőkérdés) nem kap tervet, és a meglévő piszkozata lezárul", async () => {
    const ok = await ai.saveAiProfile(conn.db, u.g2, profileOf({ goal: "fogyas", targetWeightKg: 66, weightKg: 72 }), noRisk);
    expect(ok).toMatchObject({ ok: true, risk: false });
    const draft = await ai.generatePlan(conn.db, u.g2, { weeks: 1 });
    expect(draft.ok).toBe(true);
    for (const [why, p, s] of [
      ["kiskorú", profileOf({ age: 16 }), noRisk],
      ["BMI 40 felett", profileOf({ weightKg: 130, heightCm: 175 }), noRisk],
      ["evészavar", profileOf({}), { ...noRisk, eatingDisorder: true }],
      ["túl nagy fogyás", profileOf({ goal: "fogyas", weightKg: 100, targetWeightKg: 70, heightCm: 180 }), noRisk],
    ] as const) {
      const r = await ai.saveAiProfile(conn.db, u.g2, p, s);
      expect(r, why).toMatchObject({ ok: true, risk: true });
      const g = await ai.generatePlan(conn.db, u.g2, { weeks: 1 });
      expect(g.ok, why).toBe(false);
    }
    // The first risk closed the draft; no AI diet of this guest is open now.
    const open = await sys(sql`select d.id from diets d join customers c on c.id = d.customer_id join users us on us.id = c.user_id
      where us.email = 'mi.matrix2@teszt.hu' and d.source = 'ai' and d.status in ('piszkozat', 'jovahagyva')`);
    expect(open).toEqual([]);
  });

  it("érvénytelen és szélsőséges bemenet: semmi nem mentődik (NaN, végtelen, negatív, tört életkor, tartományon kívül)", async () => {
    const before = await sys(sql`select updated_at from ai_profiles p join customers c on c.id = p.customer_id join users us on us.id = c.user_id
      where us.email = 'mi.matrix1@teszt.hu'`);
    for (const bad of [
      { age: Number.NaN },
      { age: 13 },
      { age: 101 },
      { age: 35.5 },
      { heightCm: 119 },
      { heightCm: 231 },
      { heightCm: Number.POSITIVE_INFINITY },
      { weightKg: 29.9 },
      { weightKg: 300.1 },
      { weightKg: -70 },
      { targetWeightKg: 0 },
      { trainingPerWeek: 15 },
      { trainingPerWeek: -1 },
      { mealsPerDay: 6 },
      { mealsPerDay: 2 },
      { goal: "fogyas" as Goal, targetWeightKg: 75 },
      { goal: "izomepites" as Goal, targetWeightKg: 60 },
      { sex: "x" as Sex },
      { dietStyle: "vegan" as DietStyle },
      { dislikedRecipes: [1.5] },
      { sports: "x".repeat(201) },
    ] as Partial<ProfileInput>[]) {
      const r = await ai.saveAiProfile(conn.db, u.g1, profileOf(bad), noRisk);
      expect(r.ok, JSON.stringify(bad)).toBe(false);
    }
    const after = await sys(sql`select updated_at from ai_profiles p join customers c on c.id = p.customer_id join users us on us.id = c.user_id
      where us.email = 'mi.matrix1@teszt.hu'`);
    expect(after).toEqual(before);
  });
});

/* ----------------------------------------------------------------------------- allergens on every path */

describe("allergén-újraellenőrzés minden tervezési úton", () => {
  it("allergia és nyomokban: generálás, csere, étkezés- és napújratervezés sosem ad ütköző ételt", async () => {
    // A fish allergy and a nut allergy (contained → never; a „nyomokban” record → a warning only, as in ordering).
    await asGuest(
      u.g3,
      sql`insert into customer_allergies (customer_id, allergen, severity) values (app_customer_id(), 'hal', 'allergia'), (app_customer_id(), 'diofelek', 'allergia')`,
    );
    // The first profile of the matrix that the demo catalogue can serve without fish and nuts (deterministic data;
    // the others are refused with a reason, see the matrix above).
    let gen: Awaited<ReturnType<typeof ai.generatePlan>> = { ok: false, error: "nincs" };
    const tried: string[] = [];
    for (const body of BODIES.slice(0, 4))
      for (const goal of ["fogyas", "izomepites"] as Goal[])
        for (const meals of [3, 4] as const) {
          if (gen.ok) break;
          const target = goal === "fogyas" ? Math.round(body.weightKg * 0.92) : body.weightKg + 4;
          const saved = await ai.saveAiProfile(conn.db, u.g3, profileOf({ ...body, goal, targetWeightKg: target, mealsPerDay: meals }), noRisk);
          if (!saved.ok || saved.risk) continue;
          gen = await ai.generatePlan(conn.db, u.g3, { weeks: 1 });
          tried.push(`${body.label}/${goal}/${meals}: ${gen.ok ? "terv" : gen.error}`);
        }
    expect(gen, tried.join("\n")).toMatchObject({ ok: true });
    if (!gen.ok) return;
    const dietId = gen.value;
    const check = async (step: string) => {
      expect(await violations(dietId, "mi.matrix3@teszt.hu", "mindenevo"), step).toEqual([]);
      for (const m of await mealAllergens(dietId)) {
        expect(m.contains, `${step}: étkezés ${m.id}`).not.toContain("hal");
        expect(m.contains, `${step}: étkezés ${m.id}`).not.toContain("diofelek");
      }
      const plan = (await ai.getAiPlan(conn.db, u.g3, dietId))!;
      for (const opts of Object.values(plan.options)) for (const o of opts!) expect(o.allergens.filter((a) => a === "hal" || a === "diofelek"), `${step}: ${o.name}`).toEqual([]);
      return plan;
    };
    let plan = await check("generálás");
    // Every offered swap is safe and accepted; a clashing dish is refused.
    const lunch = plan.days[0].meals.find((m) => m.slot === "ebed")!;
    for (const o of plan.options.ebed ?? []) expect((await ai.swapMeal(conn.db, u.g3, lunch.id, o.recipeId)).ok, o.name).toBe(true);
    await check("csere");
    const [fish] = await sys(sql`select r.id from recipes r join catalog_recipes cr on cr.recipe_id = r.id join catalogs k on k.id = cr.catalog_id and k.kind = 'mi'
      where exists (select 1 from recipe_items ri join ingredients i on i.id = ri.ingredient_id where ri.recipe_id = r.id and 'hal' = any(i.allergens)) limit 1`);
    if (fish) {
      const r = await ai.swapMeal(conn.db, u.g3, lunch.id, Number(fish.id));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/nem választható/);
    }
    // Meal and day re-plans, repeatedly (each uses a new seed).
    plan = (await ai.getAiPlan(conn.db, u.g3, dietId))!;
    for (const m of plan.days.flatMap((d) => d.meals).filter((_, i) => i % 4 === 0)) await ai.regenerateMeal(conn.db, u.g3, m.id);
    await check("étkezés újratervezése");
    for (const day of ["hetfo", "szerda", "pentek", "vasarnap"]) await ai.regenerateDay(conn.db, u.g3, dietId, day);
    plan = await check("nap újratervezése");
    // A „nyomokban” record for the guest's plain (non-severe) allergen is shown as a warning, not hidden – checked
    // against the database's own records.
    const traces = new Map((await mealAllergens(dietId)).map((m) => [m.id, m.traces]));
    for (const m of plan.days.flatMap((d) => d.meals)) {
      const db = traces.get(m.id) ?? [];
      for (const a of ["hal", "diofelek"] as Allergen[]) if (db.includes(a)) expect(m.warnings.join(" "), m.name).toMatch(/Nyomokban tartalmazhat/);
    }
  }, 120_000);

  it("súlyos allergia: jóváhagyott kockázatértékelés nélkül egyetlen étel sem; értékeléssel csak az értékelt ételek", async () => {
    // g2 is a risk profile now; a fresh, plannable profile first.
    expect(await ai.saveAiProfile(conn.db, u.g2, profileOf({ ...BODIES[0], goal: "fogyas", targetWeightKg: 52, mealsPerDay: 3 }), noRisk)).toMatchObject({
      ok: true,
      risk: false,
    });
    await asGuest(u.g2, sql`insert into customer_allergies (customer_id, allergen, severity) values (app_customer_id(), 'mustar', 'sulyos')`);
    const none = await ai.generatePlan(conn.db, u.g2, { weeks: 1 });
    expect(none.ok).toBe(false);
    const status = await ai.getAiStatus(conn.db, u.g2, today);
    expect(status.draftId).toBeNull();

    // Two admins assess and approve every mustard-free MI dish (four eyes): only those may be planned.
    const free = await sys(sql`select distinct r.id from recipes r join catalog_recipes cr on cr.recipe_id = r.id join catalogs k on k.id = cr.catalog_id
      where k.kind = 'mi' and k.active and r.status = 'jovahagyva' and r.active
        and not exists (select 1 from recipe_items ri join ingredients i on i.id = ri.ingredient_id where ri.recipe_id = r.id and 'mustar' = any(coalesce(i.allergens, '{mustar}')))
      order by r.id`);
    const assessed: number[] = [];
    for (const [i, row] of free.entries()) {
      if (i % 5 === 4) continue; // some left unassessed on purpose
      const a = await createAssessment(conn.db, u.admin, Number(row.id), {
        allergen: "mustar",
        hazards: "Közös előkészítő felület a mustáros ételekkel.",
        measures: "Külön eszközök és felület, mustár nélküli műszak.",
        residualRisk: "Alacsony, dokumentált tisztítás után.",
        documents: [],
      });
      expect(a.ok).toBe(true);
      if (!a.ok) continue;
      expect((await approveAssessment(conn.db, u.admin2, a.value, { orderable: true, validUntil: addDays(today, 90) }, today)).ok).toBe(true);
      assessed.push(Number(row.id));
    }
    const gen = await ai.generatePlan(conn.db, u.g2, { weeks: 1 });
    expect(gen, gen.ok ? "" : gen.error).toMatchObject({ ok: true });
    if (!gen.ok) return;
    const used = await sys(sql`select distinct recipe_id from diet_meals where diet_id = ${gen.value}`);
    for (const r of used) expect(assessed, `recept ${r.recipe_id}`).toContain(Number(r.recipe_id));
    expect(await violations(gen.value, "mi.matrix2@teszt.hu", "mindenevo")).toEqual([]);
    const plan = (await ai.getAiPlan(conn.db, u.g2, gen.value))!;
    for (const m of plan.days.flatMap((d) => d.meals)) expect(m.warnings.join(" ")).toMatch(/Súlyos allergia \(mustár\): jóváhagyott kockázatértékelés alapján/);
    // An unassessed dish is neither offered nor accepted as a swap.
    const unassessed = free.map((x) => Number(x.id)).filter((id) => !assessed.includes(id));
    for (const opts of Object.values(plan.options)) for (const o of opts!) expect(unassessed).not.toContain(o.recipeId);
    const meal = plan.days[0].meals[0];
    const other = await sys(sql`select id from recipes where id = any(${`{${unassessed.join(",") || 0}}`}::int[]) and slot = ${meal.slot}::meal_slot limit 1`);
    if (other[0]) expect((await ai.swapMeal(conn.db, u.g2, meal.id, Number(other[0].id))).ok).toBe(false);
  }, 120_000);
});

/* ------------------------------------------------------------------------------- withdrawn recipe */

describe("visszavont recept a kész tervben", () => {
  it("megjelölve, nem kínált, újratervezés sem választja; jóváhagyás után újra választható", async () => {
    expect(await ai.saveAiProfile(conn.db, u.g1, profileOf({ ...BODIES[0], goal: "fogyas", targetWeightKg: 52, mealsPerDay: 3 }), noRisk)).toMatchObject({
      ok: true,
    });
    const gen = await ai.generatePlan(conn.db, u.g1, { weeks: 1 });
    expect(gen, gen.ok ? "" : gen.error).toMatchObject({ ok: true });
    if (!gen.ok) return;
    const plan = (await ai.getAiPlan(conn.db, u.g1, gen.value))!;
    const victim = plan.days[0].meals.find((m) => m.slot === "ebed")!;
    const rid = victim.recipeId!;
    expect((await setRecipeStatus(conn.db, u.admin, rid, "archivalt")).ok).toBe(true);

    const after = (await ai.getAiPlan(conn.db, u.g1, gen.value))!;
    const flagged = after.days.flatMap((d) => d.meals).filter((m) => m.recipeId === rid);
    expect(flagged.length).toBeGreaterThan(0);
    for (const m of flagged) expect(m.blocked).toBeTruthy();
    expect(Object.values(after.options).flat().map((o) => o!.recipeId)).not.toContain(rid);
    expect((await ai.swapMeal(conn.db, u.g1, plan.days[1].meals.find((m) => m.slot === "ebed")!.id, rid)).ok).toBe(false);
    // Nor can it be published with the withdrawn dish in it.
    expect((await ai.activatePlan(conn.db, u.g1, gen.value)).ok).toBe(false);
    // Re-planning the flagged meals replaces the dish; no re-plan picks it.
    for (const m of flagged) await ai.regenerateMeal(conn.db, u.g1, m.id);
    for (const day of ["kedd", "csutortok", "szombat"]) await ai.regenerateDay(conn.db, u.g1, gen.value, day);
    const used = await sys(sql`select count(*)::int as n from diet_meals where diet_id = ${gen.value} and recipe_id = ${rid}`);
    expect(used[0].n).toBe(0);
    expect(await violations(gen.value, "mi.matrix1@teszt.hu", "mindenevo")).toEqual([]);
    // Approved again: offered again.
    expect((await setRecipeStatus(conn.db, u.admin, rid, "jovahagyva")).ok).toBe(true);
    const again = (await ai.getAiPlan(conn.db, u.g1, gen.value))!;
    expect(Object.values(again.options).flat().map((o) => o!.recipeId)).toContain(rid);
  }, 120_000);
});
