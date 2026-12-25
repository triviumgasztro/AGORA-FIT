import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext, type DbContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { ensureDemoMiCatalog, seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, registerCustomer, type AuthUser, type RegistrationInput } from "@/server/auth/core";
import * as ai from "@/server/dal/ai-plan";
import { getOrderContext, getMyOrderDetail, placeMyOrder, quoteMyOrder, type OrderRequest } from "@/server/dal/orders";
import { getMyActiveDiet } from "@/server/dal/customer";
import * as A from "@/server/dal/admin-orders";
import * as T from "@/server/dal/trainer-diets";
import * as K from "@/server/dal/admin-kinalat";
import * as AI from "@/server/dal/admin-ai";
import { getOnboarding } from "@/server/dal/onboarding";
import { sendInvite } from "@/server/dal/trainer";
import { addDays, dayKeyOf, todayIso } from "@/lib/ordering/calendar";
import type { ProfileInput, Screening } from "@/lib/ai-planner/targets";
import type { MealSlot } from "@/lib/types";

/*
 * Self-service (MI) diet planning, end to end on the demo data: registration with the path, the
 * questionnaire, generation, editing, activation and ordering through the existing order flow – the
 * server's checks and, with raw SQL in the guests' own contexts, the database's (drizzle/0011).
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = todayIso(Date.now());
const d = (n: number) => addDays(today, n);
const u = {} as Record<"self" | "other" | "order" | "bence" | "reka" | "admin" | "trainer" | "kata", AuthUser>;

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}

const raw = (ctx: DbContext, q: SQL) =>
  withContext(conn.db, ctx, async (tx) => (await tx.execute(q)).rows as Record<string, unknown>[]).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
  });
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];

const reg = (email: string, over: Partial<RegistrationInput> = {}): RegistrationInput => ({
  lastName: "Teszt",
  firstName: "Önálló",
  email,
  phone: "+36 30 123 4567",
  password: PASSWORD,
  passwordConfirm: PASSWORD,
  trainerCode: "",
  acceptTerms: true,
  acceptHealthData: true,
  ...over,
});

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
  likedCategories: ["Hal"],
};
const noRisk: Screening = { pregnancy: false, chronicDisease: false, eatingDisorder: false, medicalDiet: false, recentSurgery: false, anaphylaxis: false };

const order = (over: Partial<OrderRequest> = {}): OrderRequest => ({
  choices: [],
  mode: "szemelyes_atvetel",
  frequency: "naponta",
  packaging: "komposztalhato",
  timeSlotId: "atvetel-17-20",
  address: { postalCode: "", city: "", street: "", note: "" },
  discount: "nincs",
  code: "",
  ...over,
});
const fromPlan = (date: string, ...slots: MealSlot[]) => slots.map((slot) => ({ date, slot, source: "terv" as const, recipeId: null }));

async function place(user: AuthUser, req: OrderRequest) {
  const ctx = await getOrderContext(conn.db, user);
  const q = await quoteMyOrder(conn.db, user, req);
  return placeMyOrder(conn.db, user, { ...req, riskNoticeId: ctx.riskNotice?.id ?? 0, acceptRisk: true, acceptSevere: false, expectedTotal: q.quote?.total ?? 0 });
}

let dietId = 0;

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.bence = await login("toth.bence@example.hu");
  u.reka = await login("nagy.reka@example.hu");
  u.admin = await login("admin@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
  u.kata = await login("molnar.kata@example.hu");
  // TESZTADAT, nem üzleti érték: ez a fájl a tervezés működését vizsgálja, ezért minden célértéket az automatikus
  // tartományba enged. A célérték-felülvizsgálatot (0025) az ai-target-review.test.ts vizsgálja.
  const range = await AI.setAiReviewSettings(conn.db, u.admin, 1, 100_000, "tesztadat – a tervezés működésének vizsgálatához");
  if (!range.ok) throw new Error(range.error);
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

const customerOf = async (email: string) =>
  (
    await sys(sql`select c.id, c.path::text as path, c.trainer_id, c.trainer_code_id, c.requested_trainer_name, c.ai_goal
      from customers c join users us on us.id = c.user_id where us.email = ${email}`)
  )[0];

describe("1. regisztráció a három út egyikével", () => {
  it("B) saját étrend: cél és hozzájárulás kell; a cél rögzül, és a kérdőív kötelező (nem kerülhető meg)", async () => {
    const missing = await registerCustomer(conn.db, reg("onallo.nincs@teszt.hu", { path: "onallo", goal: "fogyas" }));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors.acceptAiPlanning).toBeTruthy();
    const noGoal = await registerCustomer(conn.db, reg("onallo.nincs@teszt.hu", { path: "onallo", acceptAiPlanning: true }));
    expect(noGoal.ok).toBe(false);
    if (!noGoal.ok) expect(noGoal.errors.goal).toBe("Válaszd ki a célodat.");

    const r = await registerCustomer(conn.db, reg("onallo@teszt.hu", { path: "onallo", acceptAiPlanning: true, goal: "fogyas" }));
    expect(r).toMatchObject({ ok: true, linked: false });
    u.self = await login("onallo@teszt.hu");
    expect(await customerOf("onallo@teszt.hu")).toMatchObject({ path: "onallo", trainer_id: null, ai_goal: "fogyas", requested_trainer_name: null });
    const consents = await sys(sql`select k.kind::text as kind from consents k join users us on us.id = k.user_id where us.email = 'onallo@teszt.hu' order by kind`);
    expect(consents.map((x) => x.kind)).toContain("mi_tervezes");
    // Until the questionnaire is saved, the guest screens send the guest to it; the questionnaire starts from the goal.
    expect(await getOnboarding(conn.db, u.self)).toMatchObject({ path: "onallo", hasTrainer: false, needsQuestionnaire: true });
    expect((await ai.getAiStatus(conn.db, u.self, today)).startGoal).toBe("fogyas");
  });

  it("A) edzői út: az edző neve kötelező; kód és meghívó nélkül nem kapcsolunk össze – csak feljegyezzük a nevet", async () => {
    const noName = await registerCustomer(conn.db, reg("edzoi.nev@teszt.hu", { path: "edzoi" }));
    expect(noName.ok).toBe(false);
    if (!noName.ok) expect(noName.errors.trainerName).toBe("Add meg a személyi edződ nevét.");

    // The name of an existing trainer alone links no one.
    const r = await registerCustomer(conn.db, reg("edzoi.nev@teszt.hu", { path: "edzoi", trainerName: "Szabó Dániel" }));
    expect(r).toMatchObject({ ok: true, linked: false });
    expect(await customerOf("edzoi.nev@teszt.hu")).toMatchObject({ path: "edzoi", trainer_id: null, requested_trainer_name: "Szabó Dániel", ai_goal: null });
    const guest = await login("edzoi.nev@teszt.hu");
    expect(await getOnboarding(conn.db, guest)).toMatchObject({ path: "edzoi", hasTrainer: false, requestedTrainerName: "Szabó Dániel", needsQuestionnaire: false });
    // No trainer sees the guest, and the guest cannot pick the planner's trainer-free questionnaire as a trainer path.
    for (const tr of [u.trainer, u.kata]) {
      expect(await raw(contextOf(tr), sql`select id from customers where id = ${(await customerOf("edzoi.nev@teszt.hu")).id}`)).toHaveLength(0);
    }
  });

  it("A) edzői út: kóddal, illetve az edző meghívója alapján összekapcsolja – csak a meghívó edzővel; más edző nem látja", async () => {
    const withCode = await registerCustomer(conn.db, reg("edzoi.kod@teszt.hu", { path: "edzoi", trainerName: "Molnár Kata", trainerCode: "molnar-k-25" }));
    expect(withCode).toMatchObject({ ok: true, linked: true });
    const [kata] = await sys(sql`select t.id from trainers t join users us on us.id = t.user_id where us.email = 'molnar.kata@example.hu'`);
    const [szabo] = await sys(sql`select t.id from trainers t join users us on us.id = t.user_id where us.email = 'szabo.daniel@example.hu'`);
    expect(await customerOf("edzoi.kod@teszt.hu")).toMatchObject({ path: "edzoi", trainer_id: kata.id });

    // Invited by one trainer: linked to that trainer, whatever name was typed (the invitation is the trainer's own act).
    expect((await sendInvite(conn.db, u.trainer, "meghivott@teszt.hu", "https://preview.example.hu")).ok).toBe(true);
    const invited = await registerCustomer(conn.db, reg("Meghivott@Teszt.hu", { path: "edzoi", trainerName: "Dani" }));
    expect(invited).toMatchObject({ ok: true, linked: true });
    const c = await customerOf("meghivott@teszt.hu");
    expect(c).toMatchObject({ path: "edzoi", trainer_id: szabo.id, requested_trainer_name: "Dani" });
    expect(c.trainer_code_id).not.toBeNull();
    const [hist] = await sys(sql`select source::text as source, reason, to_trainer_id from customer_trainer_history where customer_id = ${c.id}`);
    expect(hist).toEqual({ source: "kod", reason: "Regisztráció edzői meghívó alapján", to_trainer_id: szabo.id });
    // The inviting trainer sees the guest; the other trainer does not.
    expect(await raw(contextOf(u.trainer), sql`select id from customers where id = ${c.id}`)).toHaveLength(1);
    expect(await raw(contextOf(u.kata), sql`select id from customers where id = ${c.id}`)).toHaveLength(0);

    // Invited by two trainers: only the one whose name the guest gave (accents, case and word order do not matter).
    for (const tr of [u.trainer, u.kata]) {
      expect((await sendInvite(conn.db, tr, "ket.meghivo@teszt.hu", "https://preview.example.hu")).ok).toBe(true);
      expect((await sendInvite(conn.db, tr, "harom.meghivo@teszt.hu", "https://preview.example.hu")).ok).toBe(true);
    }
    expect(await registerCustomer(conn.db, reg("ket.meghivo@teszt.hu", { path: "edzoi", trainerName: "kata molnar" }))).toMatchObject({ ok: true, linked: true });
    expect(await customerOf("ket.meghivo@teszt.hu")).toMatchObject({ trainer_id: kata.id });
    expect(await registerCustomer(conn.db, reg("harom.meghivo@teszt.hu", { path: "edzoi", trainerName: "Kovács Péter" }))).toMatchObject({ ok: true, linked: false });
    expect(await customerOf("harom.meghivo@teszt.hu")).toMatchObject({ trainer_id: null, requested_trainer_name: "Kovács Péter" });

    // An invitation does not link a guest who chose another path.
    expect((await sendInvite(conn.db, u.trainer, "mas.ut@teszt.hu", "https://preview.example.hu")).ok).toBe(true);
    expect(await registerCustomer(conn.db, reg("mas.ut@teszt.hu", { path: "rendeles" }))).toMatchObject({ ok: true, linked: false });
    expect(await customerOf("mas.ut@teszt.hu")).toMatchObject({ path: "rendeles", trainer_id: null });
  });

  it("C) csak rendelés: nincs kérdőív, nincs MI-hozzájárulás; a második önálló vendég", async () => {
    expect(await registerCustomer(conn.db, reg("csakrendel@teszt.hu", { path: "rendeles" }))).toMatchObject({ ok: true, linked: false });
    u.order = await login("csakrendel@teszt.hu");
    expect(await customerOf("csakrendel@teszt.hu")).toMatchObject({ path: "rendeles", trainer_id: null, ai_goal: null });
    expect(await getOnboarding(conn.db, u.order)).toMatchObject({ path: "rendeles", needsQuestionnaire: false });
    const consents = await sys(sql`select k.kind::text as kind from consents k join users us on us.id = k.user_id where us.email = 'csakrendel@teszt.hu'`);
    expect(consents.map((x) => x.kind)).not.toContain("mi_tervezes");

    expect((await registerCustomer(conn.db, reg("masik.onallo@teszt.hu", { path: "onallo", acceptAiPlanning: true, goal: "izomepites" }))).ok).toBe(true);
    u.other = await login("masik.onallo@teszt.hu");
  });
});

describe("2. kérdőív, kockázatszűrés", () => {
  it("érvénytelen válasz: hibaüzenet, semmi nem mentődik", async () => {
    const r = await ai.saveAiProfile(conn.db, u.self, { ...profile, heightCm: 20 }, noRisk);
    expect(r.ok).toBe(false);
    expect(await sys(sql`select 1 from ai_profiles`)).toHaveLength(0);
  });

  it("kockázat esetén nincs automatikus terv; a szűrő válaszai nem tárolódnak, csak a jelzés", async () => {
    const r = await ai.saveAiProfile(conn.db, u.other, profile, { ...noRisk, eatingDisorder: true });
    expect(r).toMatchObject({ ok: true, risk: true });
    const [row] = await sys(sql`select * from ai_profiles`);
    expect(row.risk_flag).toBe(true);
    expect(row.target_kcal).toBe(0);
    expect(Object.keys(row).join(" ")).not.toMatch(/eating|pregnan|disease|surgery|anaphyl/);
    const gen = await ai.generatePlan(conn.db, u.other, { weeks: 1 });
    expect(gen.ok).toBe(false);
    if (!gen.ok) expect(gen.error).toMatch(/nem készítünk automatikus/);
    // The database agrees: no AI diet for a guest with a risk flag, even with raw SQL.
    await expect(
      raw(contextOf(u.other), sql`insert into diets (customer_id, title, valid_from, valid_to, status, source) values (app_customer_id(), 'x', ${d(2)}, ${d(8)}, 'piszkozat', 'ai')`),
    ).rejects.toThrow(/row-level security|sorszint/);
  });

  it("anafilaxia után előbb súlyos allergiát kell jelölni", async () => {
    const r = await ai.saveAiProfile(conn.db, u.self, profile, { ...noRisk, anaphylaxis: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.form).toMatch(/súlyosként/);
  });

  it("a kitöltött kérdőív célértékeket ad, verzióval; az állapot szerint tervezhet", async () => {
    const r = await ai.saveAiProfile(conn.db, u.self, profile, noRisk);
    expect(r).toMatchObject({ ok: true, risk: false, targets: { kcal: 1880, protein: 126 } });
    const s = await ai.getAiStatus(conn.db, u.self, today);
    expect(s).toMatchObject({ path: "onallo", hasTrainer: false, consent: true, allowed: true, draftId: null, activeId: null });
    expect(s.profile?.formulaVersion).toMatch(/^mi-celertek/);
    expect(s.categories).toContain("Hal");
  });

  it("edzőhöz kapcsolt vendég nem tölthet ki MI-kérdőívet és nem válthat utat", async () => {
    const r = await ai.saveAiProfile(conn.db, u.bence, profile, noRisk);
    expect(r.ok).toBe(false);
    expect((await ai.setMyPath(conn.db, u.bence, "onallo")).ok).toBe(false);
    await expect(
      raw(contextOf(u.bence), sql`insert into diets (customer_id, title, valid_from, valid_to, status, source) values (app_customer_id(), 'x', ${d(2)}, ${d(8)}, 'piszkozat', 'ai')`),
    ).rejects.toThrow(/row-level security|sorszint/);
  });
});

describe("2b. a kérdőív új kérdései (álló munka, sport, nem kedvelt ételek, allergiák)", () => {
  it("egy tranzakcióban menti a profilt és az allergiákat; ismeretlen étel kimarad; kitöltés után nincs kapu", async () => {
    expect((await registerCustomer(conn.db, reg("kerdoiv@teszt.hu", { path: "onallo", acceptAiPlanning: true, goal: "tartas" }))).ok).toBe(true);
    const g = await login("kerdoiv@teszt.hu");
    const dishes = await ai.listPlannerDishes(conn.db, g);
    expect(dishes.length).toBeGreaterThan(5);
    // Only the own-diet path sees the dish names: not the ordering-only guest, not a trainer's guest.
    expect(await ai.listPlannerDishes(conn.db, u.order)).toHaveLength(0);
    expect(await ai.listPlannerDishes(conn.db, u.bence)).toHaveLength(0);
    const r = await ai.saveAiProfile(
      conn.db,
      g,
      { ...profile, workType: "allo", sports: "futás, úszás", dislikedRecipes: [dishes[0].id, 999_999] },
      { ...noRisk, anaphylaxis: true },
      { allergies: { zeller: "sulyos", mustar: "intolerancia" }, dislikes: [], consent: false },
    );
    expect(r).toMatchObject({ ok: true, risk: false });
    const c = await customerOf("kerdoiv@teszt.hu");
    const [row] = await sys(sql`select work_type, sports, disliked_recipes, questionnaire_version from ai_profiles where customer_id = ${c.id}`);
    expect(row).toEqual({ work_type: "allo", sports: "futás, úszás", disliked_recipes: [dishes[0].id], questionnaire_version: "mi-kerdoiv-2026-12-v2" });
    const al = await sys(sql`select allergen::text as allergen, severity::text as severity from customer_allergies where customer_id = ${c.id} order by allergen`);
    expect(al).toEqual(expect.arrayContaining([{ allergen: "zeller", severity: "sulyos" }]));
    expect(await getOnboarding(conn.db, g)).toMatchObject({ needsQuestionnaire: false });
    // Editable later: the same questions, the saved answers come back.
    expect((await ai.getAiStatus(conn.db, g, today)).profile).toMatchObject({ workType: "allo", sports: "futás, úszás", dislikedRecipes: [dishes[0].id] });
  });

  it("hibás válasznál semmi nem mentődik – az allergiák sem (visszagörgetés)", async () => {
    expect((await registerCustomer(conn.db, reg("kerdoiv2@teszt.hu", { path: "onallo", acceptAiPlanning: true, goal: "fogyas" }))).ok).toBe(true);
    const g = await login("kerdoiv2@teszt.hu");
    // Anaphylaxis without a severe allergy: refused after the allergies were written – they are rolled back.
    const r = await ai.saveAiProfile(conn.db, g, profile, { ...noRisk, anaphylaxis: true }, { allergies: { tej: "allergia" }, dislikes: [], consent: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.form).toMatch(/súlyosként/);
    const c = await customerOf("kerdoiv2@teszt.hu");
    expect(await sys(sql`select 1 from customer_allergies where customer_id = ${c.id}`)).toHaveLength(0);
    expect(await sys(sql`select 1 from ai_profiles where customer_id = ${c.id}`)).toHaveLength(0);
    expect(await getOnboarding(conn.db, g)).toMatchObject({ needsQuestionnaire: true });
    // A wrong work type or an over-long sports text is refused by the server (and by the database).
    expect((await ai.saveAiProfile(conn.db, g, { ...profile, workType: "uszo" as never }, noRisk)).ok).toBe(false);
    expect((await ai.saveAiProfile(conn.db, g, { ...profile, sports: "x".repeat(201) }, noRisk)).ok).toBe(false);
    await expect(raw(contextOf(g), sql`insert into ai_profiles (customer_id, sex, age, height_cm, weight_kg, goal, activity, work_type, questionnaire_version, formula_version)
      values (app_customer_id(), 'no', 30, 170, 70, 'tartas', 'ulo', 'uszo', 'v', 'v')`)).rejects.toThrow(/ai_profiles_work/);
  });

  it("a nem kedvelt ételt a tervező nem választja, és csereként sem kínálja", async () => {
    expect((await registerCustomer(conn.db, reg("nemszeret@teszt.hu", { path: "onallo", acceptAiPlanning: true, goal: "fogyas" }))).ok).toBe(true);
    const g = await login("nemszeret@teszt.hu");
    expect((await ai.saveAiProfile(conn.db, g, profile, noRisk)).ok).toBe(true);
    const first = await ai.generatePlan(conn.db, g, { weeks: 1 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const used = await sys(sql`select slot::text as slot, recipe_id from diet_meals where diet_id = ${first.value} and recipe_id is not null`);
    const lunch = used.find((m) => m.slot === "ebed")!.recipe_id as number;
    expect((await ai.saveAiProfile(conn.db, g, { ...profile, dislikedRecipes: [lunch] }, noRisk)).ok).toBe(true);
    const plan = await ai.getAiPlan(conn.db, g, first.value);
    expect((plan!.options.ebed ?? []).map((o) => o.recipeId)).not.toContain(lunch);
    const again = await ai.generatePlan(conn.db, g, { weeks: 1 });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    const now = await sys(sql`select recipe_id from diet_meals where diet_id = ${again.value}`);
    expect(now.map((m) => m.recipe_id)).not.toContain(lunch);
  });
});

describe("3–8. tervezés, mentés, szerkesztés", () => {
  it("3–4. hétnapos tervet készít az MI-kínálatból, piszkozatként menti; később visszatöltve ugyanaz", async () => {
    const r = await ai.generatePlan(conn.db, u.self, { weeks: 2 });
    expect(r).toMatchObject({ ok: true });
    dietId = r.ok ? r.value : 0;
    const plan = await ai.getAiPlan(conn.db, u.self, dietId);
    expect(plan).not.toBeNull();
    expect(plan!.status).toBe("piszkozat");
    expect(plan!.validFrom).toBe(d(2));
    expect(plan!.validTo).toBe(d(2 + 13));
    expect(plan!.days.every((x) => x.meals.length === 3 && x.check.ok)).toBe(true);
    expect(plan!.week.price).toBeGreaterThan(0);
    // Only approved, active recipes of the MI catalogue.
    const bad = await sys(sql`
      select m.id from diet_meals m join recipes r on r.id = m.recipe_id
      where m.diet_id = ${dietId} and not (r.status = 'jovahagyva' and r.active and exists (
        select 1 from catalog_recipes cr join catalogs c on c.id = cr.catalog_id where cr.recipe_id = r.id and c.kind = 'mi' and c.active))`);
    expect(bad).toHaveLength(0);
    // Saved in one batch: every meal has its own recipe's lines, in the recipe's order, and nothing else.
    const lines = await sys(sql`
      select count(*)::int as meals,
        count(*) filter (where not exists (select 1 from diet_meal_items x where x.meal_id = m.id))::int as empty,
        (select count(*)::int from diet_meal_items x join diet_meals mm on mm.id = x.meal_id join recipe_items ri on ri.id = x.recipe_item_id
          where mm.diet_id = ${dietId} and (ri.recipe_id <> mm.recipe_id or ri.ingredient_id <> x.ingredient_id)) as foreign_lines,
        (select count(*)::int from diet_meals mm where mm.diet_id = ${dietId} and (select count(*) from recipe_items ri where ri.recipe_id = mm.recipe_id)
          <> (select count(*) from diet_meal_items x where x.meal_id = mm.id)) as incomplete
      from diet_meals m where m.diet_id = ${dietId}`);
    expect(lines).toEqual([{ meals: 7 * 3, empty: 0, foreign_lines: 0, incomplete: 0 }]);
    // Saving never orders anything.
    expect(await sys(sql`select 1 from orders o join customers c on c.id = o.customer_id join users us on us.id = c.user_id where us.email = 'onallo@teszt.hu'`)).toHaveLength(0);
    // Read again later: the same plan.
    expect(JSON.stringify(await ai.getAiPlan(conn.db, u.self, dietId))).toBe(JSON.stringify(plan));
    const s = await ai.getAiStatus(conn.db, u.self, today);
    expect(s.draftId).toBe(dietId);
  });

  it("5. csere egy másik engedélyezett ételre: a tápérték és az ár frissül", async () => {
    const plan = (await ai.getAiPlan(conn.db, u.self, dietId))!;
    const meal = plan.days[0].meals.find((m) => m.slot === "ebed")!;
    const other = plan.options.ebed!.find((o) => o.recipeId !== meal.recipeId)!;
    const r = await ai.swapMeal(conn.db, u.self, meal.id, other.recipeId);
    expect(r).toEqual({ ok: true, value: undefined });
    const after = (await ai.getAiPlan(conn.db, u.self, dietId))!;
    const swapped = after.days[0].meals.find((m) => m.id === meal.id)!;
    expect(swapped.recipeId).toBe(other.recipeId);
    expect(swapped.name).toBe(other.name);
    expect(swapped.nutrition.kcal).not.toBe(meal.nutrition.kcal);
    // A dish of another meal or outside the MI catalogue is refused.
    const breakfast = plan.options.reggeli![0];
    expect((await ai.swapMeal(conn.db, u.self, meal.id, breakfast.recipeId)).ok).toBe(false);
    // The admin takes a lunch out of the MI catalogue: it is no longer offered, and a swap to it is refused.
    const [mi] = await sys(sql`select id from catalogs where kind = 'mi' order by id limit 1`);
    const [menuOnly] = await sys(sql`select cr.recipe_id as id from catalog_recipes cr join recipes r on r.id = cr.recipe_id
      where cr.catalog_id = ${mi.id} and r.slot = 'ebed' and r.id <> ${other.recipeId} order by r.id limit 1`);
    expect((await K.removeCatalogRecipe(conn.db, u.admin, mi.id as number, menuOnly.id as number)).ok).toBe(true);
    const offered = (await ai.getAiPlan(conn.db, u.self, dietId))!.options.ebed!.map((o) => o.recipeId);
    expect(offered).not.toContain(menuOnly.id);
    const notMi = await ai.swapMeal(conn.db, u.self, meal.id, menuOnly.id as number);
    expect(notMi.ok).toBe(false);
    expect((await K.addCatalogRecipe(conn.db, u.admin, mi.id as number, menuOnly.id as number, null)).ok).toBe(true);
  });

  it("6. adagváltás: csak a felkínált szorzók, a mennyiségek a recept tartományában", async () => {
    const plan = (await ai.getAiPlan(conn.db, u.self, dietId))!;
    const meal = plan.days[1].meals[0];
    expect((await ai.setMealPortion(conn.db, u.self, meal.id, 1.1)).ok).toBe(false);
    expect(await ai.setMealPortion(conn.db, u.self, meal.id, 1.5)).toEqual({ ok: true, value: undefined });
    const after = (await ai.getAiPlan(conn.db, u.self, dietId))!.days[1].meals[0];
    expect(after.portionFactor).toBe(1.5);
    const rows = await sys(sql`
      select x.amount, ri.amount as base from diet_meal_items x join recipe_items ri on ri.id = x.recipe_item_id where x.meal_id = ${meal.id}`);
    for (const r of rows) expect(Number(r.amount)).toBeCloseTo(Number(r.base) * 1.5, 1);
  });

  it("7. egy étkezés újragenerálása másik ételt ad; egy nap újratervezése a többi napot nem érinti", async () => {
    const plan = (await ai.getAiPlan(conn.db, u.self, dietId))!;
    const dinner = plan.days[2].meals.find((m) => m.slot === "vacsora")!;
    expect(await ai.regenerateMeal(conn.db, u.self, dinner.id)).toEqual({ ok: true, value: undefined });
    const after = (await ai.getAiPlan(conn.db, u.self, dietId))!;
    expect(after.days[2].meals.find((m) => m.id === dinner.id)!.recipeId).not.toBe(dinner.recipeId);

    const before = JSON.stringify(after.days.filter((x) => x.day !== "csutortok").map((x) => x.meals.map((m) => [m.recipeId, m.items])));
    const day = await ai.regenerateDay(conn.db, u.self, dietId, "csutortok");
    const again = (await ai.getAiPlan(conn.db, u.self, dietId))!;
    expect(JSON.stringify(again.days.filter((x) => x.day !== "csutortok").map((x) => x.meals.map((m) => [m.recipeId, m.items])))).toBe(before);
    if (day.ok) expect(again.days[3].check.ok).toBe(true);
    else expect(day.error).toMatch(/nincs másik|nem érhetők el/);
    expect(await sys(sql`select kind, ok from ai_generations where diet_id = ${dietId} order by id`)).toEqual(
      expect.arrayContaining([{ kind: "het", ok: true }, { kind: "etkezes", ok: true }]),
    );
  });

  it("8. allergénütköző étel nem választható – sem a szerveren, sem nyers SQL-lel", async () => {
    // A fish dish already in the plan, chosen before the allergy is recorded.
    const [salmon] = await sys(sql`select r.id from recipes r where r.name like 'Lazac%'`);
    const kept = (await ai.getAiPlan(conn.db, u.self, dietId))!.days[3].meals.find((m) => m.slot === "ebed")!;
    const keptRecipe = kept.recipeId!;
    if (keptRecipe !== salmon.id) expect((await ai.swapMeal(conn.db, u.self, kept.id, salmon.id as number)).ok).toBe(true);
    // The guest records a fish allergy: fish dishes leave the options, and a fish swap is refused.
    await raw(contextOf(u.self), sql`insert into customer_allergies (customer_id, allergen, severity) values (app_customer_id(), 'hal', 'allergia')`);
    const plan = (await ai.getAiPlan(conn.db, u.self, dietId))!;
    expect(plan.options.ebed!.some((o) => o.allergens.includes("hal"))).toBe(false);
    // The saved fish dish is out of the options now, yet it still shows what it contains – the reason and
    // its own allergens, not an empty list (before: the allergens came from the options only).
    const stale = plan.days[3].meals.find((m) => m.id === kept.id)!;
    expect(stale.blocked).toMatch(/hal/i);
    expect(stale.allergens).toContain("hal");
    // Nor can the plan be activated with it in (0016: publishing re-checks every meal in the database).
    const activation = await ai.activatePlan(conn.db, u.self, dietId);
    expect(activation.ok).toBe(false);
    if (!activation.ok) expect(activation.error).toMatch(/nem tehető közzé/);
    const meal = plan.days[4].meals.find((m) => m.slot === "ebed")!;
    const r = await ai.swapMeal(conn.db, u.self, meal.id, salmon.id as number);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/nem választható/);
    // Meals already in the plan that clash are flagged for swapping.
    const flagged = plan.days.flatMap((x) => x.meals).filter((m) => m.blocked);
    for (const m of flagged) expect(m.blocked).toBeTruthy();
    // The database refuses the clash on its own (deferred meal check).
    const [item] = await sys(sql`select id, recipe_id from recipe_items where recipe_id = ${salmon.id} order by position limit 1`);
    await expect(
      withContext(conn.db, contextOf(u.self), async (tx) => {
        await tx.execute(sql`update diet_meals set recipe_id = ${salmon.id}, name = 'Lazac' where id = ${meal.id}`);
        await tx.execute(sql`delete from diet_meal_items where meal_id = ${meal.id}`);
        await tx.execute(sql`insert into diet_meal_items (meal_id, ingredient_id, amount, position, recipe_item_id)
          select ${meal.id}, ingredient_id, amount, position, id from recipe_items where recipe_id = ${salmon.id}`);
      }),
    ).rejects.toThrow();
    void item;
    // Clean up for the next steps: the allergy goes, the fish dish is swapped back.
    await raw(contextOf(u.self), sql`delete from customer_allergies where customer_id = app_customer_id()`);
    if (keptRecipe !== salmon.id) expect((await ai.swapMeal(conn.db, u.self, kept.id, keptRecipe)).ok).toBe(true);
  });
});

describe("9. más vendég adatai", () => {
  it("más vendég nem látja és nem írja az MI-étrendet és a profilt; az edző sem", async () => {
    expect(await ai.getAiPlan(conn.db, u.other, dietId)).toBeNull();
    expect(await ai.getAiPlan(conn.db, u.reka, dietId)).toBeNull();
    expect(await raw(contextOf(u.reka), sql`select id from diets where id = ${dietId}`)).toHaveLength(0);
    expect(await raw(contextOf(u.reka), sql`select id from ai_profiles`)).toHaveLength(0);
    expect(await raw(contextOf(u.other), sql`select id from ai_profiles where risk_flag = false`)).toHaveLength(0);
    expect(await raw(contextOf(u.trainer), sql`select id from diets where id = ${dietId}`)).toHaveLength(0);
    // 0024: the trainer's own database role has no right to the guest's questionnaire at all (it used to see no row).
    await expect(raw(contextOf(u.trainer), sql`select id from ai_profiles`)).rejects.toThrow(/permission denied/);
    const plan = (await ai.getAiPlan(conn.db, u.self, dietId))!;
    const mealId = plan.days[0].meals[0].id;
    expect((await ai.swapMeal(conn.db, u.reka, mealId, plan.days[0].meals[0].recipeId!)).ok).toBe(false);
    expect((await ai.setMealPortion(conn.db, u.reka, mealId, 1)).ok).toBe(false);
    const updated = await raw(contextOf(u.reka), sql`update diet_meals set portion_factor = 2 where id = ${mealId} returning id`);
    expect(updated).toHaveLength(0);
    // The guest cannot write a trainer's diet or set someone else's customer id.
    await expect(
      raw(contextOf(u.self), sql`insert into diets (customer_id, title, valid_from, valid_to, status, source) values (app_customer_id(), 'x', ${d(2)}, ${d(8)}, 'piszkozat', 'edzo')`),
    ).rejects.toThrow(/row-level security|sorszint/);
    const [bence] = await sys(sql`select c.id from customers c join users us on us.id = c.user_id where us.email = 'toth.bence@example.hu'`);
    await expect(
      raw(contextOf(u.self), sql`insert into diets (customer_id, title, valid_from, valid_to, status, source) values (${bence.id}, 'x', ${d(2)}, ${d(8)}, 'piszkozat', 'ai')`),
    ).rejects.toThrow(/row-level security|sorszint/);
  });
});

describe("10–14. aktiválás és rendelés a meglévő rendelési rendszerrel", () => {
  let orderNumber = "";

  it("aktiválás: jóváhagyott étrend lesz, a Hét/Ma és a rendelés is ezt látja; rendelést nem hoz létre", async () => {
    // Flagged meals (if any) are swapped first.
    const plan = (await ai.getAiPlan(conn.db, u.self, dietId))!;
    for (const m of plan.days.flatMap((x) => x.meals).filter((m) => m.blocked)) {
      const opt = plan.options[m.slot]!.find((o) => o.recipeId !== m.recipeId)!;
      expect((await ai.swapMeal(conn.db, u.self, m.id, opt.recipeId)).ok).toBe(true);
    }
    expect(await ai.activatePlan(conn.db, u.self, dietId)).toEqual({ ok: true, value: undefined });
    const s = await ai.getAiStatus(conn.db, u.self, today);
    expect(s).toMatchObject({ activeId: dietId, draftId: null });
    const week = await getMyActiveDiet(conn.db, u.self, today);
    expect(week?.id).toBe(String(dietId));
    expect(week?.trainerName).toBe(ai.AI_AUTHOR);
    const ctx = await getOrderContext(conn.db, u.self);
    expect(ctx.diet?.id).toBe(dietId);
    expect(ctx.diet?.trainerName).toBe(ai.AI_AUTHOR);
    expect(ctx.trainerLinked).toBe(false);
    expect(ctx.diet!.meals[dayKeyOf(d(3))]!.ebed!.price).toBeGreaterThan(0);
    expect(await sys(sql`select 1 from orders o join customers c on c.id = o.customer_id join users us on us.id = c.user_id where us.email = 'onallo@teszt.hu'`)).toHaveLength(0);
  });

  it("10. a két napos határidőt a szerver ellenőrzi", async () => {
    const q = await quoteMyOrder(conn.db, u.self, order({ choices: [...fromPlan(d(1), "ebed", "vacsora"), ...fromPlan(d(3), "ebed")] }));
    expect(q.ok).toBe(false);
    expect(q.errors.join(" ")).toMatch(/lezárult|határid|nem rendelhető|ablak|2 nappal/);
  });

  it("11. a 2000 Ft-os minimumot a szerver ellenőrzi", async () => {
    const ctx = await getOrderContext(conn.db, u.self);
    const cheapest = Object.values(ctx.diet!.meals[dayKeyOf(d(4))]!).sort((a, b) => (a!.price ?? 0) - (b!.price ?? 0))[0]!;
    if ((cheapest.price ?? 0) < 2000) {
      const q = await quoteMyOrder(conn.db, u.self, order({ choices: fromPlan(d(4), cheapest.slot) }));
      expect(q.ok).toBe(false);
      expect(q.errors.join(" ")).toMatch(/2[\s ]?000/);
    }
  });

  it("12–13. részleges napok rendelése az étrendből: pontos összeg előre, rendelés csak jóváhagyással, az adminban látszik", async () => {
    const req = order({ choices: [...fromPlan(d(3), "ebed", "vacsora"), ...fromPlan(d(5), "reggeli")] });
    const q = await quoteMyOrder(conn.db, u.self, req);
    expect(q.ok).toBe(true);
    expect(q.quote!.total).toBeGreaterThanOrEqual(2000);
    // A wrong "seen" total: nothing is recorded.
    const ctx = await getOrderContext(conn.db, u.self);
    const wrong = await placeMyOrder(conn.db, u.self, { ...req, riskNoticeId: ctx.riskNotice?.id ?? 0, acceptRisk: true, acceptSevere: false, expectedTotal: q.quote!.total + 1 });
    expect(wrong.ok).toBe(false);
    const placed = await place(u.self, req);
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    orderNumber = placed.number;
    expect(placed.total).toBe(q.quote!.total);
    const [o] = await sys(sql`select id, diet_id, trainer_id, status::text as status from orders where number = ${placed.number}`);
    expect(o).toMatchObject({ diet_id: dietId, trainer_id: null, status: "leadva" });
    const items = await sys(sql`select source::text as source, date::text as date, slot::text as slot from order_items where order_id = ${o.id} order by date, slot`);
    expect(items.every((i) => i.source === "terv")).toBe(true);
    expect(items).toHaveLength(3);
    const list = await A.listOrders(conn.db, u.admin, {});
    expect(JSON.stringify(list)).toContain(placed.number);
  });

  it("14. rendelésállapot: az admin állítja, a vendég látja; a későbbi étrend-módosítás nem írja át a leadott rendelést", async () => {
    const [o] = await sys(sql`select id from orders where number = ${orderNumber}`);
    expect(await A.setOrderStatus(conn.db, u.admin, o.id as number, "visszaigazolva")).toEqual({ ok: true, value: "visszaigazolva" });
    const mine = await getMyOrderDetail(conn.db, u.self, orderNumber);
    expect(JSON.stringify(mine)).toMatch(/visszaigazolva/);
    const before = await sys(sql`select items_snapshot, unit_price, meal_name from order_items where order_id = ${o.id} order by id`);
    // Edit the active plan's ordered meal.
    const plan = (await ai.getAiPlan(conn.db, u.self, dietId))!;
    const meal = plan.days.find((x) => x.day === dayKeyOf(d(3)))!.meals.find((m) => m.slot === "ebed")!;
    expect((await ai.setMealPortion(conn.db, u.self, meal.id, meal.portionFactor === 2 ? 1.5 : 2)).ok).toBe(true);
    expect(await sys(sql`select items_snapshot, unit_price, meal_name from order_items where order_id = ${o.id} order by id`)).toEqual(before);
  });
});

describe("15–16. edzői út és csak rendelés út változatlan", () => {
  it("15. az edzői vendég továbbra is az edző étrendjét látja, az edző szerkesztheti", async () => {
    const ctx = await getOrderContext(conn.db, u.bence);
    expect(ctx.diet?.title).toBe("Tömegnövelő alapétrend");
    expect(ctx.diet?.trainerName).not.toBe(ai.AI_AUTHOR);
    const [diet] = await sys(sql`select d.id from diets d where d.title = 'Tömegnövelő alapétrend'`);
    const editor = await T.getDietEditor(conn.db, u.trainer, diet.id as number);
    const meal = editor.meals[0];
    expect((await T.setPortion(conn.db, u.trainer, meal.id, meal.portionFactor)).ok).toBe(true);
    // The guest of a trainer cannot reach the planner.
    expect((await ai.generatePlan(conn.db, u.bence, { weeks: 1 })).ok).toBe(false);
  });

  it("16. csak rendelés út: nincs étrend, nincs tervezés, az étlapról rendel", async () => {
    const s = await ai.getAiStatus(conn.db, u.order, today);
    expect(s).toMatchObject({ path: "rendeles", allowed: false, activeId: null });
    expect((await ai.generatePlan(conn.db, u.order, { weeks: 1 })).ok).toBe(false);
    const ctx = await getOrderContext(conn.db, u.order);
    expect(ctx.diet).toBeNull();
    const lunch = ctx.menu.ebed.find((m) => !m.blocked)!;
    const dinner = ctx.menu.vacsora.find((m) => !m.blocked)!;
    const r = await place(
      u.order,
      order({ choices: [{ date: d(3), slot: "ebed", source: "etlap", recipeId: lunch.recipeId }, { date: d(3), slot: "vacsora", source: "etlap", recipeId: dinner.recipeId }] }),
    );
    expect(r.ok).toBe(true);
    // Switching to the self-service path later is the guest's own choice (no trainer is assigned).
    expect(await ai.setMyPath(conn.db, u.order, "onallo")).toEqual({ ok: true, value: undefined });
    expect((await ai.getAiStatus(conn.db, u.order, today)).allowed).toBe(false); // no consent, no profile yet
  });
});

describe("admin: MI-étrendes vendégek, sikertelen tervezés, MI-kínálat", () => {
  it("a sikertelen tervezés nem ment étrendet, és az admin látja az okát", async () => {
    // A weight-maintenance goal the narrow demo MI catalogue cannot meet within the tolerances (4.3).
    expect(await ai.setAiConsent(conn.db, u.order, true)).toEqual({ ok: true, value: undefined });
    const saved = await ai.saveAiProfile(conn.db, u.order, { ...profile, weightKg: 55, heightCm: 166, targetWeightKg: null, goal: "tartas" }, noRisk);
    expect(saved).toMatchObject({ ok: true, risk: false });
    const r = await ai.generatePlan(conn.db, u.order, { weeks: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/nem érhetők el/);
    expect(await sys(sql`select 1 from diets d join customers c on c.id = d.customer_id join users us on us.id = c.user_id
      where us.email = 'csakrendel@teszt.hu' and d.source = 'ai'`)).toHaveLength(0);
    const failed = await AI.listFailedGenerations(conn.db, u.admin);
    expect(failed[0]).toMatchObject({ kind: "het" });
    expect(failed[0].reason).toMatch(/nem érhetők el/);
  });

  it("az admin listája: útvonal, cél, aktív étrend, rendelések – kérdőív-válaszok nélkül", async () => {
    const list = await AI.listAiGuests(conn.db, u.admin);
    const self = list.find((g) => g.email === "onallo@teszt.hu")!;
    expect(self).toMatchObject({ path: "onallo", hasTrainer: false, consent: true, goal: "fogyas", paused: false, hasDraft: false });
    expect(self.activePlan?.id).toBe(dietId);
    expect(self.aiOrders).toBeGreaterThanOrEqual(1);
    expect(self.lastOrder?.number).toMatch(/^AF-/);
    expect(list.find((g) => g.email === "csakrendel@teszt.hu")).toMatchObject({ goal: "tartas", lastGeneration: { ok: false } });
    expect(JSON.stringify(list)).not.toMatch(/pregnancy|terhes|várandós/i);
    // Admins only.
    await expect(AI.listAiGuests(conn.db, u.self)).rejects.toThrow();
    await expect(AI.listFailedGenerations(conn.db, u.trainer)).rejects.toThrow();
  });

  it("MI-kínálat ellenőrzése: tápérték alapadagra, allergének, hiányzó adat jelezve", async () => {
    const before = await AI.checkMiCatalog(conn.db, u.admin);
    expect(before.catalogs.length).toBeGreaterThanOrEqual(1);
    expect(before.perSlot.ebed).toBeGreaterThanOrEqual(2);
    const salmon = before.recipes.find((r) => r.name.startsWith("Lazac"))!;
    expect(salmon.allergens).toContain("hal");
    expect(salmon.nutrition.kcal).toBeGreaterThan(300);
    expect(salmon.problems).toEqual([]);
    // (The database itself refuses to clear allergen data used by an approved recipe.)
    const [ing] = await sys(sql`select i.id from recipe_items ri join ingredients i on i.id = ri.ingredient_id
      where ri.recipe_id = ${salmon.recipeId} order by ri.position limit 1`);
    await expect(sys(sql`update ingredients set allergens = null where id = ${ing.id}`)).rejects.toThrow();
    // A recipe not yet approved in the MI catalogue: flagged, and not counted as plannable.
    const [draft] = await sys(sql`select id from recipes where status = 'piszkozat' and slot = 'ebed' limit 1`);
    await sys(sql`insert into catalog_recipes (catalog_id, recipe_id) values (${salmon.catalogId}, ${draft.id})`);
    const after = await AI.checkMiCatalog(conn.db, u.admin);
    expect(after.recipes.find((r) => r.recipeId === draft.id)!.problems.join(" ")).toMatch(/Nincs jóváhagyva/);
    expect(after.perSlot.ebed).toBe(before.perSlot.ebed);
    await sys(sql`delete from catalog_recipes where catalog_id = ${salmon.catalogId} and recipe_id = ${draft.id}`);
  });
});

describe("hozzájárulás visszavonása, lezárás", () => {
  it("visszavont hozzájárulással nem tervezhet tovább; a lezárt étrend eltűnik a rendelésből, a rendelés marad", async () => {
    expect(await ai.setAiConsent(conn.db, u.self, false)).toEqual({ ok: true, value: undefined });
    expect((await ai.generatePlan(conn.db, u.self, { weeks: 1 })).ok).toBe(false);
    expect(await ai.setAiConsent(conn.db, u.self, true)).toEqual({ ok: true, value: undefined });
    expect(await ai.closePlan(conn.db, u.self, dietId)).toEqual({ ok: true, value: undefined });
    expect((await getOrderContext(conn.db, u.self)).diet).toBeNull();
    expect(await sys(sql`select 1 from orders where diet_id = ${dietId}`)).toHaveLength(1);
  });
});

describe("kockázati jelzés meglévő étrendnél", () => {
  it("a kockázati jelzés lezárja a vendég MI-étrendjeit, és nem enged újat tervezni", async () => {
    expect(await ai.saveAiProfile(conn.db, u.other, profile, noRisk)).toMatchObject({ ok: true, risk: false });
    const g = await ai.generatePlan(conn.db, u.other, { weeks: 1 });
    expect(g.ok).toBe(true);
    if (!g.ok) return;
    expect(await ai.activatePlan(conn.db, u.other, g.value)).toEqual({ ok: true, value: undefined });
    const r = await ai.saveAiProfile(conn.db, u.other, profile, { ...noRisk, pregnancy: true });
    expect(r).toMatchObject({ ok: true, risk: true });
    if (r.ok && r.risk) expect(r.closedPlans).toBeGreaterThanOrEqual(1);
    expect(await sys(sql`select status::text as status from diets where id = ${g.value}`)).toEqual([{ status: "lejart" }]);
    expect((await getOrderContext(conn.db, u.other)).diet).toBeNull();
    expect((await ai.generatePlan(conn.db, u.other, { weeks: 1 })).ok).toBe(false);
  });
});

describe("Preview: az MI-kínálat egyszeri bővítése a régi demóadatoknál", () => {
  it("csak érintetlen első demó-kínálatnál ad hozzá, és csak egyszer; az admin módosítását nem írja felül", async () => {
    const [mi] = await sys(sql`select id from catalogs where kind = 'mi' order by id limit 1`);
    const firstNames = ["Zabkása%", "Görög joghurt%", "Csirkemell bulgur%", "Lazac%", "Hummusz%", "Sült csirkecomb%", "Tőkehal%"];
    // The state of a database loaded with the first demo data: only the first seven dishes.
    await sys(sql`delete from catalog_recipes cr using recipes r where r.id = cr.recipe_id and cr.catalog_id = ${mi.id}
      and not (r.name like any (${`{${firstNames.map((n) => `"${n}"`).join(",")}}`}::text[]))`);
    expect(await sys(sql`select 1 from catalog_recipes where catalog_id = ${mi.id}`)).toHaveLength(7);
    expect(await ensureDemoMiCatalog(conn.db)).toBe(5);
    expect(await ensureDemoMiCatalog(conn.db)).toBe(0);
    // After an admin's change (a dish taken out) nothing is added back.
    const [one] = await sys(sql`select recipe_id from catalog_recipes where catalog_id = ${mi.id} order by position desc limit 1`);
    await sys(sql`delete from catalog_recipes where catalog_id = ${mi.id} and recipe_id = ${one.recipe_id}`);
    expect(await ensureDemoMiCatalog(conn.db)).toBe(0);
    expect(await sys(sql`select 1 from catalog_recipes where catalog_id = ${mi.id}`)).toHaveLength(11);
  });
});
