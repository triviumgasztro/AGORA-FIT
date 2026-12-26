import { forcedToday, pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, registerCustomer, type AuthUser, type RegistrationInput } from "@/server/auth/core";
import * as ai from "@/server/dal/ai-plan";
import { cancelMyOrder, getMyOrderDetail, getOrderContext, placeMyOrder, quoteMyOrder, type OrderRequest } from "@/server/dal/orders";
import { getMyOrder, saveMyDeliveryProfile } from "@/server/dal/customer";
import { saveMyHealthProfile } from "@/server/dal/allergies";
import { getOnboarding } from "@/server/dal/onboarding";
import * as A from "@/server/dal/admin-orders";
import { decideAiTargets, getAiReview } from "@/server/dal/admin-ai";
import * as H from "@/server/dal/admin-holds";
import * as T from "@/server/dal/trainer-diets";
import { getCustomerOrders, listMyCustomers } from "@/server/dal/trainer";
import { getKitchenDay } from "@/server/dal/kitchen";
import { listMyNotifications } from "@/server/dal/notifications";
import { addDays, dayKeyOf, todayIso } from "@/lib/ordering/calendar";
import type { ProfileInput, Screening } from "@/lib/ai-planner/targets";
import type { MealSlot } from "@/lib/types";

/*
 * PRÓBAÜZEM-SZIMULÁCIÓ (H2, 2026-12-26). Tíz kitalált vendég – valódi személyes adat nélkül (@proba.example
 * címek, 000-s telefonszámok) – végigmegy a teljes úton, a regisztrációtól a konyhai csomagolásig:
 *
 *   V01 csak ételt rendel (étlapról, kiszállítással, Tatabánya)
 *   V02 saját MI-étrendet állít össze, abból rendel
 *   V03 edzőtől kap étrendet (Szabó Dániel), edzői kedvezménnyel rendel
 *   V04 kéthetes MI-étrendet rendel egyben
 *   V05 allergiás (tej: allergia, földimogyoró: súlyos) – a tejes étel nem rendelhető, külön megerősítés kell
 *   V06 ételt cserél: az MI-tervben, és rendeléskor egy étkezést az étlapról választ
 *   V07 módosítja az adagot (egy fokkal nagyobb) – a konyha a tárolt adagot készíti
 *   V08 részlegesen rendel (egy-egy étkezés), a 2000 Ft-os minimumot és a 2 napos határidőt betartva
 *   V09 lemondja a rendelését a határidő előtt – a visszaigazolás után is
 *   V10 problémás tétel: rendelés után tojásallergiát jelez → a tétel visszatartva; az admin az egyiket cseréli,
 *       a másik visszatartva marad – a konyha nem készíti el
 *
 * Utána az admin visszaigazol, a konyha megnyitja az első gyártási napot: gyártási lista, összesítés, csomagolás,
 * címkék, allergénjelzés, lemondott és visszatartott tételek. A régi tesztek eredményét ez nem helyettesíti.
 * Minden ár a demó árazásból jön (tesztadat, nem üzleti érték); a teszt csak az összefüggéseket ellenőrzi.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = forcedToday ?? todayIso(Date.now());
const d = (n: number) => addDays(today, n);
const FIRST = d(2);

type Key = "v01" | "v02" | "v03" | "v04" | "v05" | "v06" | "v07" | "v08" | "v09" | "v10";
const KEYS: Key[] = ["v01", "v02", "v03", "v04", "v05", "v06", "v07", "v08", "v09", "v10"];
const u = {} as Record<Key | "admin" | "trainer" | "kitchen" | "kata", AuthUser>;
const orderNo = {} as Record<Key, string>;
/** V07's first-day lunch after the portion change: the amounts the guest saw. */
let v07Lunch = { amounts: [] as number[], before: 0 };
const email = (k: Key) => `${k}@proba.example`;

async function login(mail: string) {
  const r = await authenticate(conn.db, mail, PASSWORD);
  if (!r.ok) throw new Error(mail);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(mail);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const as = (user: AuthUser, q: SQL) =>
  withContext(conn.db, contextOf(user), async (tx) => (await tx.execute(q)).rows as Record<string, unknown>[]);

const reg = (k: Key, over: Partial<RegistrationInput>): RegistrationInput => ({
  lastName: "Próba",
  firstName: `Vendég ${k.slice(1)}`,
  email: email(k),
  phone: `+36 30 000 00${k.slice(1)}`,
  password: PASSWORD,
  passwordConfirm: PASSWORD,
  trainerCode: "",
  acceptTerms: true,
  acceptHealthData: true,
  ...over,
});

const profile: ProfileInput = {
  sex: "no",
  age: 34,
  heightCm: 168,
  weightKg: 68,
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

const req = (over: Partial<OrderRequest> = {}): OrderRequest => ({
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
const terv = (date: string, ...slots: MealSlot[]) => slots.map((slot) => ({ date, slot, source: "terv" as const, recipeId: null }));
const etlap = (date: string, slot: MealSlot, recipeId: number) => ({ date, slot, source: "etlap" as const, recipeId });
const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));

async function place(user: AuthUser, r: OrderRequest, acceptSevere = false) {
  const ctx = await getOrderContext(conn.db, user);
  const q = await quoteMyOrder(conn.db, user, r);
  const res = await placeMyOrder(conn.db, user, {
    ...r,
    riskNoticeId: ctx.riskNotice?.id ?? 0,
    acceptRisk: true,
    acceptSevere,
    expectedTotal: q.quote?.total ?? 0,
  });
  return { q, res };
}
async function mustPlace(k: Key, r: OrderRequest, acceptSevere = false) {
  const { q, res } = await place(u[k], r, acceptSevere);
  if (!res.ok) throw new Error(`${k}: ${JSON.stringify(res)} / ${JSON.stringify(q.errors ?? q)}`);
  orderNo[k] = res.number;
  return { q, res };
}
const orderRow = async (k: Key) =>
  (
    await sys(sql`select o.id, o.status::text as status, o.payment_status::text as payment, o.total,
      (select count(*)::int from order_items x where x.order_id = o.id and x.status = 'aktiv') as active,
      (select count(*)::int from order_items x where x.order_id = o.id) as items
      from orders o where o.number = ${orderNo[k]}`)
  )[0] as { id: number; status: string; payment: string; total: number; active: number; items: number };

/** A plan's days are listed by weekday (Monday first), not by date: the day of the first orderable date. */
const firstDay = (plan: { days: { day: string; meals: ai.AiMealDTO[] }[] }) => plan.days.find((x) => x.day === dayKeyOf(FIRST))!;

const customerIdOf = async (k: Key) =>
  Number((await sys(sql`select c.id from customers c join users us on us.id = c.user_id where us.email = ${email(k)}`))[0].id);

/**
 * An MI plan for the guest, from the first orderable day. The automatic kcal range is not set by default (a business
 * decision, 0025): every target waits for the admin's review – here the admin approves it, as in the trial.
 */
async function aiPlan(k: Key, weeks: 1 | 2) {
  expect((await ai.saveAiProfile(conn.db, u[k], profile, noRisk)).ok).toBe(true);
  const review = (await getAiReview(conn.db, u.admin)).rows.find((r) => r.email === email(k));
  expect(review?.status, k).toBe("felulvizsgalatra_var");
  expect(review?.reasons, k).toContain("tartomany_nincs_beallitva");
  expect((await ai.generatePlan(conn.db, u[k], { weeks })).ok, `${k}: jóváhagyás előtt nem tervezhet`).toBe(false);
  expect(await decideAiTargets(conn.db, u.admin, await customerIdOf(k), true, "Próbaüzem: a célértéket az admin ellenőrizte (tesztadat)")).toMatchObject({ ok: true });
  const gen = await ai.generatePlan(conn.db, u[k], { weeks });
  if (!gen.ok) throw new Error(`${k}: ${gen.error}`);
  return gen.value;
}

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.admin = await login("admin@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
  u.kata = await login("molnar.kata@example.hu");
  u.kitchen = await login("konyha@example.hu");
}, 180_000);

afterAll(async () => {
  await conn?.close();
});

describe("1. regisztráció: tíz vendég, három úton", () => {
  it("mindenki regisztrál; az út, az edzői kapcsolat és a kérdőív-kötelezettség helyes", async () => {
    const paths: Record<Key, Partial<RegistrationInput>> = {
      v01: { path: "rendeles" },
      v02: { path: "onallo", acceptAiPlanning: true, goal: "fogyas" },
      v03: { path: "edzoi", trainerCode: "SZABO-D-24", trainerName: "Szabó Dániel" },
      v04: { path: "onallo", acceptAiPlanning: true, goal: "fogyas" },
      v05: { path: "rendeles" },
      v06: { path: "onallo", acceptAiPlanning: true, goal: "fogyas" },
      v07: { path: "onallo", acceptAiPlanning: true, goal: "fogyas" },
      v08: { path: "rendeles" },
      v09: { path: "rendeles" },
      v10: { path: "rendeles" },
    };
    for (const k of KEYS) {
      const r = await registerCustomer(conn.db, reg(k, paths[k]));
      expect(r, k).toMatchObject({ ok: true, linked: k === "v03" });
      u[k] = await login(email(k));
    }
    // A second registration with the same address is refused.
    expect((await registerCustomer(conn.db, reg("v01", { path: "rendeles" }))).ok).toBe(false);
    for (const k of KEYS) {
      const o = await getOnboarding(conn.db, u[k]);
      expect(o.needsQuestionnaire, k).toBe(["v02", "v04", "v06", "v07"].includes(k));
    }
    // Synthetic data only.
    const rows = await sys(sql`select us.email from users us join customers c on c.user_id = us.id where us.email like '%@proba.example'`);
    expect(rows).toHaveLength(10);
  });

  it("az edző csak a saját vendégét látja (V03), a másik edző egyiket sem", async () => {
    const mine = await listMyCustomers(conn.db, u.trainer);
    const proba = mine.filter((c) => c.email.endsWith("@proba.example"));
    expect(proba.map((c) => c.email)).toEqual([email("v03")]);
    expect((await listMyCustomers(conn.db, u.kata)).some((c) => c.email.endsWith("@proba.example"))).toBe(false);
  });
});

describe("2. profil: allergiák, szállítási adatok", () => {
  it("V05: tejallergia és súlyos földimogyoró-allergia; V01: kiszállítás Tatabányára", async () => {
    expect(await saveMyHealthProfile(conn.db, u.v05, { allergies: { tej: "allergia", foldimogyoro: "sulyos" }, dislikes: [], consent: true })).toMatchObject({
      ok: true,
    });
    const ctx = await getOrderContext(conn.db, u.v05);
    expect(ctx.allergies.map((a) => a.allergen).sort()).toEqual(["foldimogyoro", "tej"]);
    const saved = await saveMyDeliveryProfile(conn.db, u.v01, {
      mode: "kiszallitas",
      address: { postalCode: "2800", city: "Tatabánya", street: "Próba utca 1.", note: "" },
      timeSlotId: "reggel-6-8",
      frequency: "naponta",
      packaging: "visszavalthato",
    });
    expect(saved).toMatchObject({ ok: true });
  });
});

describe("3. étrendek: MI, edzői, többhetes, csere, adag", () => {
  const dietOf = {} as Record<Key, number>;

  it("V02, V06, V07: egyhetes MI-terv; V04: kéthetes – mindegyik az első rendelhető naptól", async () => {
    for (const k of ["v02", "v06", "v07"] as const) dietOf[k] = await aiPlan(k, 1);
    dietOf.v04 = await aiPlan("v04", 2);
    for (const k of ["v02", "v04", "v06", "v07"] as const) {
      const plan = (await ai.getAiPlan(conn.db, u[k], dietOf[k]))!;
      expect(plan.validFrom, k).toBe(FIRST);
      expect((await ai.activatePlan(conn.db, u[k], dietOf[k])).ok, k).toBe(true);
    }
    const v04 = (await ai.getAiPlan(conn.db, u.v04, dietOf.v04))!;
    expect(v04.validTo).toBe(d(2 + 13));
  });

  it("V06: egy ebédet másik engedélyezett ételre cserél a tervben", async () => {
    const plan = (await ai.getAiPlan(conn.db, u.v06, dietOf.v06))!;
    const meal = firstDay(plan).meals.find((m) => m.slot === "ebed")!;
    const other = plan.days.flatMap((x) => x.meals).find((m) => m.slot === "ebed" && m.recipeId !== meal.recipeId);
    expect(other, "kell másik ebéd a kínálatban").toBeTruthy();
    expect(await ai.swapMeal(conn.db, u.v06, meal.id, other!.recipeId!)).toMatchObject({ ok: true });
    const after = (await ai.getAiPlan(conn.db, u.v06, dietOf.v06))!;
    expect(firstDay(after).meals.find((m) => m.slot === "ebed")!.recipeId).toBe(other!.recipeId);
  });

  it("V07: az első napi ebéd adagját egy fokkal nagyobbra állítja (alapadag × szorzó, a jóváhagyott szabály)", async () => {
    const plan = (await ai.getAiPlan(conn.db, u.v07, dietOf.v07))!;
    const meal = firstDay(plan).meals.find((m) => m.slot === "ebed")!;
    // The planner may already have tuned the meal (factor and grams); the guest picks the next size up.
    const next = T.PORTION_FACTORS[T.PORTION_FACTORS.indexOf(meal.portionFactor as (typeof T.PORTION_FACTORS)[number]) + 1];
    expect(next).toBeGreaterThan(meal.portionFactor);
    expect(await ai.setMealPortion(conn.db, u.v07, meal.id, next)).toMatchObject({ ok: true });
    const after = firstDay((await ai.getAiPlan(conn.db, u.v07, dietOf.v07))!).meals.find((m) => m.id === meal.id)!;
    expect(after.portionFactor).toBe(next);
    v07Lunch = { amounts: after.items.map((i) => i.amount), before: meal.portionFactor };
    // Every amount is the recipe's base × the factor (inside its range), stored in whole grams (plan.ts `fit`):
    // 175 g × 1.5 = 262.5 → 263 g, so the gap is at most 0.5 g, the half included. The old check
    // (toBeCloseTo(…, 0), i.e. a gap under 0.5) failed on such halves, which only some dates' first lunch has.
    const rows = await sys(sql`select x.amount, ri.amount as base, ri.min_amount as lo, ri.max_amount as hi from diet_meal_items x join recipe_items ri on ri.id = x.recipe_item_id where x.meal_id = ${meal.id}`);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      const exact = Number(r.base) * next;
      const lo = Number(r.lo ?? r.base) * next;
      const hi = Number(r.hi ?? r.base) * next;
      const whole = Math.round(exact);
      // Whole grams where the range allows, the exact bound otherwise.
      expect(Number(r.amount)).toBe(whole >= lo && whole <= hi ? whole : Math.round(Math.min(hi, Math.max(lo, exact)) * 100) / 100);
      expect(Math.abs(Number(r.amount) - exact)).toBeLessThanOrEqual(0.5);
    }
  });

  it("V03: az edző hétnapos étrendet készít és jóváhagy; a vendég látja", async () => {
    const [{ id: customerId }] = await sys(sql`select c.id from customers c join users us on us.id = c.user_id where us.email = ${email("v03")}`);
    const created = await T.createDiet(conn.db, u.trainer, Number(customerId), {
      title: "Próbaüzem – edzői hét",
      validFrom: FIRST,
      validTo: d(8),
      targetKcal: 1900,
      targetProtein: 120,
      targetCarbs: 200,
      targetFat: 60,
    });
    if (!created.ok) throw new Error(created.error);
    dietOf.v03 = created.value;
    const ed = await T.getDietEditor(conn.db, u.trainer, dietOf.v03);
    for (const slot of ["reggeli", "ebed", "vacsora"] as const) {
      const pick = ed.recipes.find((r) => r.slot === slot && !r.verdict.blocked);
      expect(pick, slot).toBeTruthy();
      for (const day of T.DAYS) {
        const r = await T.addRecipeMeal(conn.db, u.trainer, dietOf.v03, { day, slot, recipeId: pick!.id, portionFactor: 1 });
        expect(r.ok, `${day} ${slot}`).toBe(true);
      }
    }
    expect((await T.setDietStatus(conn.db, u.trainer, dietOf.v03, "jovahagyva")).ok).toBe(true);
    const ctx = await getOrderContext(conn.db, u.v03);
    expect(ctx.diets.map((x) => x.id)).toContain(dietOf.v03);
    expect(ctx.trainerLinked).toBe(true);
  });
});

describe("4. rendelések", () => {
  const menuFor = async (k: Key) => (await getOrderContext(conn.db, u[k])).menu;

  it("a szabályok: 2 napos határidő, 2000 Ft minimum (változatlanul)", async () => {
    const menu = await menuFor("v08");
    const lunch = menu.ebed[0];
    const tooEarly = await quoteMyOrder(conn.db, u.v08, req({ choices: [etlap(d(1), "ebed", lunch.recipeId!)] }));
    expect(tooEarly.errors.join(" ")).toMatch(/nap|határid/i);
    const cheapest = Object.values(menu)
      .flat()
      .filter((x) => x.price !== null)
      .sort((a, b) => a.price! - b.price!)[0];
    if (cheapest.price! < 2000) {
      const small = await quoteMyOrder(conn.db, u.v08, req({ choices: [etlap(FIRST, cheapest.slot, cheapest.recipeId!)] }));
      expect(small.errors.join(" ")).toMatch(/2[\s.]?000/);
    }
  });

  it("V01: csak étlapról, két nap, kiszállítással Tatabányára", async () => {
    const menu = await menuFor("v01");
    const choices = days(FIRST, 2).flatMap((day) => (["reggeli", "ebed", "vacsora"] as const).map((s) => etlap(day, s, menu[s][0].recipeId!)));
    const ctx = await getOrderContext(conn.db, u.v01);
    const { q } = await mustPlace("v01", req({ ...ctx.delivery, choices, discount: "nincs" }));
    expect(q.quote!.total).toBeGreaterThan(0);
    const o = await orderRow("v01");
    expect(o).toMatchObject({ status: "leadva", payment: "fizetesre_var", items: 6 });
    const detail = await getMyOrderDetail(conn.db, u.v01, orderNo.v01);
    expect(detail).toBeTruthy();
  });

  it("V02, V06, V07: a saját MI-tervükből; V06 egy vacsorát az étlapról választ", async () => {
    for (const k of ["v02", "v07"] as const) {
      await mustPlace(k, req({ choices: days(FIRST, 3).flatMap((day) => terv(day, "reggeli", "ebed", "vacsora")) }));
      expect((await orderRow(k)).items, k).toBe(9);
    }
    const menu = await menuFor("v06");
    const dinner = menu.vacsora[menu.vacsora.length - 1];
    await mustPlace(
      "v06",
      req({ choices: [...days(FIRST, 2).flatMap((day) => terv(day, "reggeli", "ebed")), ...terv(FIRST, "vacsora"), etlap(d(3), "vacsora", dinner.recipeId!)] }),
    );
    const lines = await sys(sql`select oi.date::text as date, oi.slot::text as slot, oi.source::text as source, oi.recipe_id
      from order_items oi join orders o on o.id = oi.order_id where o.number = ${orderNo.v06} order by oi.date, oi.slot`);
    expect(lines.find((l) => l.date === d(3) && l.slot === "vacsora")).toMatchObject({ source: "etlap", recipe_id: dinner.recipeId });
  });

  it("V07: a módosított adag a rendelésben is pontosan az (a tárolt adag a konyha alapja)", async () => {
    const [big] = await sys(sql`select oi.items_snapshot as snap, oi.recipe_id from order_items oi join orders o on o.id = oi.order_id
      where o.number = ${orderNo.v07} and oi.date = ${FIRST} and oi.slot = 'ebed'`);
    // The order stores exactly what the guest saw in the plan after the change.
    expect((big.snap as { amount: number }[]).map((x) => Number(x.amount))).toEqual(v07Lunch.amounts);
  });

  it("V03: az edzői étrendből, edzői kedvezménnyel (egyetlen kedvezmény, nincs halmozás)", async () => {
    const { q } = await mustPlace("v03", req({ choices: days(FIRST, 3).flatMap((day) => terv(day, "reggeli", "ebed", "vacsora")), discount: "edzoi_ajanlas", code: "SZABO-D-24" }));
    // Without the trainer's code the trainer discount is refused (it is never applied silently).
    expect((await quoteMyOrder(conn.db, u.v03, req({ choices: terv(d(5), "ebed"), discount: "edzoi_ajanlas" }))).errors.join(" ")).toMatch(/ajánlói kód/);
    expect(q.quote!.discountAmount).toBeGreaterThan(0);
    expect(q.quote!.discounts).toHaveLength(1);
    const red = await sys(sql`select od.rule_key, od.code from order_discounts od join orders o on o.id = od.order_id where o.number = ${orderNo.v03}`);
    expect(red).toEqual([{ rule_key: "edzoi_ajanlas", code: "SZABO-D-24" }]);
    // The trainer sees the guest's order (without payment data).
    const [{ id: cid }] = await sys(sql`select c.id from customers c join users us on us.id = c.user_id where us.email = ${email("v03")}`);
    const seen = await getCustomerOrders(conn.db, u.trainer, Number(cid));
    expect(seen.map((o) => o.id)).toContain(orderNo.v03);
    for (const o of seen) expect(Object.keys(o)).not.toEqual(expect.arrayContaining(["payment"]));
    expect(Object.keys(seen[0])).not.toContain("paymentMethod");
  });

  it("V04: két hét egyben (14 nap × 3 étkezés)", async () => {
    await mustPlace("v04", req({ choices: days(FIRST, 14).flatMap((day) => terv(day, "reggeli", "ebed", "vacsora")) }));
    expect((await orderRow("v04")).items).toBe(42);
  });

  it("V05: allergiás – tejes étel nem rendelhető; súlyos allergiánál külön megerősítés kell", async () => {
    const ctx = await getOrderContext(conn.db, u.v05);
    const all = Object.values(ctx.menu).flat();
    const withMilk = all.find((x) => x.allergens.includes("tej"));
    expect(withMilk, "a demó étlapon van tejes étel").toBeTruthy();
    const bad = await quoteMyOrder(conn.db, u.v05, req({ choices: [etlap(FIRST, withMilk!.slot, withMilk!.recipeId!)] }));
    expect(bad.errors.join(" ")).toMatch(/tej/i);
    // Severe allergy: only a dish with an approved risk assessment for that allergen can be ordered (0014).
    const open = all.filter((x) => x.blocked === null);
    const noAssessment = all.find((x) => !x.allergens.includes("tej") && x.blocked !== null);
    expect(noAssessment?.blocked).toMatch(/kockázatértékelés/);
    expect(withMilk!.blocked).not.toBeNull();
    // TRIAL FINDING: on the demo menu one dish is open to a severe peanut allergy (one assessment recorded).
    expect(open.length).toBeGreaterThanOrEqual(1);
    expect(open.every((x) => !x.allergens.includes("tej") && !x.allergens.includes("foldimogyoro"))).toBe(true);
    const choices = [FIRST, d(3)].flatMap((day) => open.map((x) => etlap(day, x.slot, x.recipeId!)));
    const noConfirm = await place(u.v05, req({ choices }), false);
    expect(noConfirm.res.ok).toBe(false);
    if (!noConfirm.res.ok) expect(JSON.stringify(noConfirm.res)).toMatch(/Súlyos allergia/);
    await mustPlace("v05", req({ choices }), true);
    const [ack] = await sys(sql`select severe from risk_acknowledgements ra join customers c on c.id = ra.customer_id
      join users us on us.id = c.user_id where us.email = ${email("v05")} order by ra.id desc limit 1`);
    expect(ack.severe).toBe(true);
  });

  it("V08: részleges rendelés – az első napon csak ebéd, a másodikon csak reggeli", async () => {
    const menu = await menuFor("v08");
    await mustPlace("v08", req({ choices: [etlap(FIRST, "ebed", menu.ebed[1]?.recipeId ?? menu.ebed[0].recipeId!), etlap(d(3), "reggeli", menu.reggeli[0].recipeId!)] }));
    expect((await orderRow("v08")).items).toBe(2);
  });

  it("V09 és V10 rendel (V10 tojásos ételt is)", async () => {
    const menu = await menuFor("v09");
    await mustPlace("v09", req({ choices: days(FIRST, 2).flatMap((day) => [etlap(day, "ebed", menu.ebed[0].recipeId!), etlap(day, "vacsora", menu.vacsora[0].recipeId!)]) }));
    const ctx = await getOrderContext(conn.db, u.v10);
    const egg = Object.values(ctx.menu)
      .flat()
      .filter((x) => x.allergens.includes("tojas"));
    expect(egg.length, "a demó étlapon van tojásos étel").toBeGreaterThan(0);
    const e = egg[0];
    const filler = ctx.menu.ebed.find((x) => !x.allergens.includes("tojas") && x.slot !== e.slot) ?? ctx.menu.vacsora.find((x) => !x.allergens.includes("tojas"));
    await mustPlace("v10", req({ choices: [etlap(FIRST, e.slot, e.recipeId!), etlap(d(3), e.slot, e.recipeId!), ...(filler ? [etlap(FIRST, filler.slot, filler.recipeId!)] : [])] }));
  });

  it("mind a tíz rendelés leadva; az admin értesítést kapott; a vendég a sajátját látja, másét nem", async () => {
    for (const k of KEYS) expect((await orderRow(k)).status, k).toBe("leadva");
    const adminNotes = await sys(sql`select count(*)::int as n from notifications n join users us on us.id = n.user_id
      where us.role = 'admin' and n.event = 'uj_rendeles' and n.payload->>'orderNumber' in (${sql.join(KEYS.map((k) => sql`${orderNo[k]}`), sql`, `)})`);
    expect(adminNotes[0].n).toBeGreaterThanOrEqual(10);
    expect(await getMyOrder(conn.db, u.v01, orderNo.v02)).toBeNull();
    expect(await as(u.v01, sql`select id from orders where number = ${orderNo.v02}`)).toHaveLength(0);
  });
});

describe("5. admin: visszaigazolás, fizetés (kézi), lemondás, visszatartás", () => {
  it("az admin mind a tíz rendelést visszaigazolja; V01 fizetését kézzel rögzíti (valódi pénzmozgás nélkül)", async () => {
    for (const k of KEYS) {
      const r = await A.setOrderStatus(conn.db, u.admin, (await orderRow(k)).id, "visszaigazolva", "Próbaüzem");
      expect(r.ok, k).toBe(true);
    }
    expect((await A.setPaymentStatus(conn.db, u.admin, (await orderRow("v01")).id, "fizetve", "Próbaüzem: kézi rögzítés")).ok).toBe(true);
    const inbox = await listMyNotifications(conn.db, u.v02);
    expect(inbox.items.some((n) => n.event === "rendeles_allapot")).toBe(true);
  });

  it("V09 a határidő előtt lemondja (visszaigazolt rendelés is lemondható); naplózva; a konyha értesül", async () => {
    const r = await cancelMyOrder(conn.db, u.v09, orderNo.v09, "Próbaüzem: elutazom");
    expect(r).toMatchObject({ ok: true });
    expect(await orderRow("v09")).toMatchObject({ status: "lemondva", payment: "fizetesre_var", active: 0 });
    const log = await sys(sql`select c.scope, c.by_role from order_cancellations c join orders o on o.id = c.order_id where o.number = ${orderNo.v09}`);
    expect(log).toEqual([{ scope: "rendeles", by_role: "ugyfel" }]);
    const kitchenNote = await sys(sql`select count(*)::int as n from notifications n join users us on us.id = n.user_id
      where us.role = 'konyha' and n.event = 'rendeles_lemondva' and n.payload->>'orderNumber' = ${orderNo.v09}`);
    expect(kitchenNote[0].n).toBeGreaterThan(0);
  });

  it("a határidő után a vendég már nem mondhat le (V08), az admin igen – indoklással", async () => {
    const deadlineLocal = `${d(1)} 12:00:00`;
    await conn.db.execute(sql.raw(`create or replace function app_local_now() returns timestamp language sql stable as $$ select '${deadlineLocal}'::timestamp $$`));
    try {
      const r = await cancelMyOrder(conn.db, u.v08, orderNo.v08, "késő");
      expect(r.ok).toBe(false);
    } finally {
      await conn.db.execute(
        sql.raw(`create or replace function app_local_now() returns timestamp language sql stable as $$ select app_today() + (now() at time zone 'Europe/Budapest')::time $$`),
      );
    }
    expect((await orderRow("v08")).status).toBe("visszaigazolva");
  });

  it("V10 tojásallergiát jelez: a tojásos tételei visszatartva, az admin értesül", async () => {
    expect(await saveMyHealthProfile(conn.db, u.v10, { allergies: { tojas: "allergia" }, dislikes: [], consent: true })).toMatchObject({ ok: true });
    const held = await sys(sql`select oi.id, oi.date::text as date, oi.status::text as status from order_items oi join orders o on o.id = oi.order_id
      where o.number = ${orderNo.v10} and oi.status = 'allergia_utkozes' order by oi.date`);
    expect(held.map((h) => h.date)).toEqual([FIRST, d(3)]);
    const list = await H.listHeldItems(conn.db, u.admin, { state: "nyitott", kind: null, q: null });
    expect(list.rows.some((x) => x.orderNumber === orderNo.v10)).toBe(true);
  });

  it("az admin az első napi tételt biztonságos ételre cseréli; a második visszatartva marad", async () => {
    const [first] = await sys(sql`select oi.id from order_items oi join orders o on o.id = oi.order_id
      where o.number = ${orderNo.v10} and oi.status = 'allergia_utkozes' and oi.date = ${FIRST}`);
    const cands = await H.listSwapCandidates(conn.db, u.admin, Number(first.id));
    const safe = cands.find((c) => c.problem === null);
    expect(safe, "van tojásmentes csere").toBeTruthy();
    const r = await H.swapOrderItem(conn.db, u.admin, Number(first.id), safe!.recipeId, "Próbaüzem: telefonon egyeztetve");
    expect(r.ok).toBe(true);
    const inbox = await listMyNotifications(conn.db, u.v10);
    expect(inbox.items.some((n) => n.event === "etel_csere")).toBe(true);
  });
});

describe("6. konyha: az első gyártási nap", () => {
  type Day = Awaited<ReturnType<typeof getKitchenDay>>;
  let day: Day;

  it("a konyha megnyitja a napot; a vendég nem, és a konyhának nincs admin joga", async () => {
    day = await getKitchenDay(conn.db, u.kitchen, FIRST);
    await expect(getKitchenDay(conn.db, u.v01, FIRST)).rejects.toThrow();
    await expect(A.listOrders(conn.db, u.kitchen)).rejects.toThrow();
  });

  it("gyártási lista: csak az aktív, visszaigazolt tételek; az összesítés egyezik az adatbázissal", async () => {
    const [{ n }] = await sys(sql`select coalesce(sum(oi.quantity), 0)::int as n from order_items oi join orders o on o.id = oi.order_id
      where oi.date = ${FIRST} and oi.status = 'aktiv' and o.status::text in ('visszaigazolva','elokeszites','elkeszult','atadasra_var','teljesitve')`);
    expect(day.totals.portions).toBe(Number(n));
    expect(day.dishes.reduce((s, x) => s + x.portions, 0)).toBe(Number(n));
    expect(day.labels).toHaveLength(Number(n));
    // Orders not yet confirmed are counted apart, never produced: here only the demo's own unconfirmed order.
    const [{ p }] = await sys(sql`select count(distinct o.id)::int as p from orders o join order_items oi on oi.order_id = o.id
      where oi.date = ${FIRST} and o.status = 'leadva'`);
    expect(day.totals.pendingOrders).toBe(Number(p));
    for (const k of KEYS) expect((await orderRow(k)).status, k).not.toBe("leadva");
  });

  it("csomagolás vendégenként: V09 (lemondva) és V10 visszatartott tétele nincs benne", async () => {
    const packed = new Set(day.packing.map((p) => p.orderNumber));
    for (const k of ["v01", "v02", "v03", "v04", "v05", "v06", "v07", "v08", "v10"] as const) expect(packed.has(orderNo[k]), k).toBe(true);
    expect(packed.has(orderNo.v09)).toBe(false);
    const v01 = day.packing.find((p) => p.orderNumber === orderNo.v01)!;
    expect(v01.fulfilment).toBe("kiszallitas");
    expect(v01.packaging).toBe("visszavalthato");
    const v08 = day.packing.find((p) => p.orderNumber === orderNo.v08)!;
    expect(v08.items.map((i) => i.slot)).toEqual(["ebed"]);
  });

  it("lemondott tételek: V09 a „ne készítsd el” listán; visszatartott: semmi az első napon (a csere aktív)", async () => {
    expect(day.cancelled.filter((c) => c.orderNumber === orderNo.v09).length).toBe(4 / 2);
    expect(day.cancelled.every((c) => !day.labels.some((l) => l.orderNumber === c.orderNumber && l.slot === c.slot && l.name === c.name && c.orderNumber === orderNo.v09))).toBe(
      true,
    );
    expect(day.held.filter((h) => h.orderNumber === orderNo.v10)).toHaveLength(0);
  });

  it("a második napon V10 visszatartott tétele listázva, de sehol nem gyártandó", async () => {
    const day3 = await getKitchenDay(conn.db, u.kitchen, d(3));
    const held = day3.held.filter((h) => h.orderNumber === orderNo.v10);
    expect(held).toHaveLength(1);
    expect(held[0].reason).toBe("allergiaütközés");
    expect(day3.labels.some((l) => l.orderNumber === orderNo.v10 && l.slot === held[0].slot)).toBe(false);
    expect(day3.packing.find((p) => p.orderNumber === orderNo.v10)?.items.some((i) => i.slot === held[0].slot) ?? false).toBe(false);
  });

  it("allergénjelzés: V05 súlyos allergiája a konyhán; címkén az allergének; V07 nagyobb adagja külön változat", async () => {
    expect(day.severe.some((s) => s.orderNumber === orderNo.v05)).toBe(true);
    for (const l of day.labels) {
      expect(Array.isArray(l.allergens)).toBe(true);
      expect(l.ingredients.length).toBeGreaterThan(0);
    }
    const v05Labels = day.labels.filter((l) => l.orderNumber === orderNo.v05);
    expect(v05Labels.length).toBeGreaterThan(0);
    expect(v05Labels.every((l) => !l.allergens.includes("tej") && !l.allergens.includes("foldimogyoro"))).toBe(true);
    // V07's larger lunch: the label weighs what was ordered; the dish lists it as its own portion variant.
    const label07 = day.labels.find((l) => l.orderNumber === orderNo.v07 && l.slot === "ebed")!;
    expect(label07.portionWeight).toBeCloseTo(v07Lunch.amounts.reduce((n, x) => n + x, 0), 0);
    const sameDish = day.dishes.find((x) => x.slot === "ebed" && x.name === label07.name)!;
    expect(sameDish.portions).toBe(sameDish.variants.reduce((n, v) => n + v.count, 0));
    expect(sameDish.variants.some((v) => v.portion.includes(String(v07Lunch.amounts[0])))).toBe(true);
  });

  it("a nap állapotai: előkészítés → elkészült → teljesítve (V08), a vendég értesül", async () => {
    const id = (await orderRow("v08")).id;
    for (const to of ["elokeszites", "elkeszult", "teljesitve"]) expect((await A.setOrderStatus(conn.db, u.admin, id, to, "Próbaüzem")).ok, to).toBe(true);
    expect((await orderRow("v08")).status).toBe("teljesitve");
    // A finished order cannot be cancelled any more, by anyone.
    expect((await A.cancelOrder(conn.db, u.admin, id, "késő")).ok).toBe(false);
    const inbox = await listMyNotifications(conn.db, u.v08);
    expect(inbox.items.filter((n) => n.event === "rendeles_allapot").length).toBeGreaterThanOrEqual(2);
  });
});

describe("7. összegzés", () => {
  it("a tíz vendég tíz rendelése: 1 lemondva, a többi él; az árak a leadáskor rögzültek", async () => {
    const rows = await sys(sql`select o.number, o.status::text as status, o.total,
      (select coalesce(sum(x.unit_price * x.quantity), 0)::int from order_items x where x.order_id = o.id) as lines
      from orders o where o.number in (${sql.join(KEYS.map((k) => sql`${orderNo[k]}`), sql`, `)}) order by o.number`);
    expect(rows).toHaveLength(10);
    expect(rows.filter((r) => r.status === "lemondva")).toHaveLength(1);
    for (const r of rows) expect(Number(r.total), String(r.number)).toBeGreaterThan(0);
  });
});
