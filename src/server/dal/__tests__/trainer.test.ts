import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem } from "@/server/db/context";
import * as t from "@/server/db/schema";
import { seedReference } from "@/server/db/seed";
import { createAdmin } from "@/server/db/admin";
import { authenticate, createSession, registerCustomer, resolveSession, type AuthUser } from "@/server/auth/core";
import { ForbiddenError } from "../access";
import * as kinalat from "../admin-kinalat";
import * as edzok from "../admin-edzok";
import * as trainer from "../trainer";
import * as diets from "../trainer-diets";
import { getMyActiveDiet } from "../customer";
import type { IngredientInput } from "../admin-kinalat";
import { formatQuantity, mealNutrition } from "@/lib/nutrition";

/*
 * Stage 4c: the trainer's screens. A trainer works only with their own guests and their
 * own diets, only from the catalogs AGORA gave them, and never against a guest's allergy.
 */

let conn: Connection;
const PASSWORD = "biztonsagos-jelszo-1";
const TODAY = "2026-12-07";
let admin: AuthUser;
let admin2: AuthUser;
let ede: AuthUser; // trainer with the catalog
let bea: AuthUser; // another trainer
let vera: AuthUser; // Ede's guest, milk allergy
let gergo: AuthUser; // Bea's guest
const id = { vera: 0, gergo: 0, sara: 0, csirke: 0, rizs: 0, tejfol: 0, zab: 0, alma: 0, r1: 0, r2: 0, r3: 0, edeTrainer: 0 };

async function login(email: string, password = PASSWORD) {
  const r = await authenticate(conn.db, email, password);
  if (!r.ok) throw new Error(`login ${email}`);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}

function expectOk<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

const ingredient = (slug: string, name: string, over: Partial<IngredientInput> = {}): IngredientInput => ({
  slug,
  name,
  unit: "g",
  category: "",
  kcal: 100,
  protein: 10,
  carbs: 10,
  fat: 2,
  pieceWeight: null,
  purchasePricePerKg: null,
  yieldFactor: 1,
  allergens: [],
  amountBasis: "kesz",
  standalone: false,
  dietTags: [],
  active: true,
  ...over,
});

const register = (email: string, firstName: string, trainerCode: string) =>
  registerCustomer(conn.db, {
    lastName: "Vendég",
    firstName,
    email,
    phone: "+36 30 111 2222",
    password: PASSWORD,
    passwordConfirm: PASSWORD,
    trainerCode,
    acceptTerms: true,
    acceptHealthData: true,
  });

const customerOf = (email: string) =>
  asSystem(conn.db, async (tx) => {
    const [row] = await tx.select({ id: t.customers.id }).from(t.customers).innerJoin(t.users, eq(t.users.id, t.customers.userId)).where(eq(t.users.email, email));
    return row.id;
  });

const week = { title: "Szálkásító 1. hét", validFrom: TODAY, validTo: "2026-12-13", targetKcal: 2200, targetProtein: 160, targetCarbs: 220, targetFat: 70 };

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await createAdmin(conn.db, { email: "admin@pelda.hu", lastName: "Admin", firstName: "Anikó", password: PASSWORD });
  await createAdmin(conn.db, { email: "admin2@pelda.hu", lastName: "Admin", firstName: "Béla", password: PASSWORD });
  admin = await login("admin@pelda.hu");
  admin2 = await login("admin2@pelda.hu");

  const e = expectOk(await edzok.createTrainer(conn.db, admin, { email: "ede@pelda.hu", lastName: "Edző", firstName: "Ede", displayName: "Edző Ede", title: "", code: "EDE-24" }));
  const b = expectOk(await edzok.createTrainer(conn.db, admin, { email: "bea@pelda.hu", lastName: "Edző", firstName: "Bea", displayName: "Edző Bea", title: "", code: "BEA-24" }));
  id.edeTrainer = e.trainerId;
  ede = await login("ede@pelda.hu", e.temporaryPassword);
  bea = await login("bea@pelda.hu", b.temporaryPassword);

  expect((await register("vera@pelda.hu", "Vera", "EDE-24")).ok).toBe(true);
  expect((await register("gergo@pelda.hu", "Gergő", "BEA-24")).ok).toBe(true);
  expect((await register("sara@pelda.hu", "Sára", "EDE-24")).ok).toBe(true);
  vera = await login("vera@pelda.hu");
  gergo = await login("gergo@pelda.hu");
  id.vera = await customerOf("vera@pelda.hu");
  id.gergo = await customerOf("gergo@pelda.hu");
  id.sara = await customerOf("sara@pelda.hu");
  await asSystem(conn.db, (tx) =>
    tx.insert(t.customerAllergies).values([
      { customerId: id.vera, allergen: "tej", severity: "allergia" },
      { customerId: id.vera, allergen: "gluten", severity: "intolerancia" },
      { customerId: id.sara, allergen: "zeller", severity: "sulyos" },
    ]),
  );

  id.csirke = expectOk(await kinalat.saveIngredient(conn.db, admin, null, ingredient("t_csirke", "Csirkemell (teszt)", { kcal: 165, protein: 31, carbs: 0, fat: 3.6 })));
  id.rizs = expectOk(await kinalat.saveIngredient(conn.db, admin, null, ingredient("t_rizs", "Barna rizs (teszt)", { kcal: 123, protein: 2.7, carbs: 25.6, fat: 1, standalone: true })));
  id.tejfol = expectOk(await kinalat.saveIngredient(conn.db, admin, null, ingredient("t_tejfol", "Tejföl (teszt)", { allergens: ["tej"] })));
  id.zab = expectOk(await kinalat.saveIngredient(conn.db, admin, null, ingredient("t_zab", "Zabpehely (teszt)", { allergens: ["gluten"], standalone: true })));
  id.alma = expectOk(await kinalat.saveIngredient(conn.db, admin, null, ingredient("t_alma", "Alma (teszt)", { kcal: 52, protein: 0.3, carbs: 14, fat: 0.2, standalone: true })));

  const recipe = async (name: string, items: [number, number, number | null, number | null][]) => {
    const rid = expectOk(await kinalat.saveRecipe(conn.db, admin, null, { name, slot: "ebed", description: "", preparation: "", shelfLifeDays: null, storageNote: "", dietTags: [], active: true }));
    for (const [ingredientId, amount, minAmount, maxAmount] of items) expectOk(await kinalat.addRecipeItem(conn.db, admin, rid, { ingredientId, amount, minAmount, maxAmount }));
    expectOk(await kinalat.setRecipeStatus(conn.db, admin, rid, "jovahagyva"));
    return rid;
  };
  id.r1 = await recipe("Csirke barna rizzsel", [
    [id.csirke, 150, 120, 200],
    [id.rizs, 150, 100, 250],
  ]);
  id.r2 = await recipe("Tejfölös csirke", [
    [id.csirke, 150, null, null],
    [id.tejfol, 30, null, null],
  ]);
  id.r3 = await recipe("Nem kiosztott recept", [[id.csirke, 100, null, null]]);

  const catalog = expectOk(await kinalat.saveCatalog(conn.db, admin, null, { name: "Ede kínálata", description: "", active: true }));
  expectOk(await kinalat.addCatalogRecipe(conn.db, admin, catalog, id.r1, null));
  expectOk(await kinalat.addCatalogRecipe(conn.db, admin, catalog, id.r2, null));
  expectOk(await kinalat.addCatalogIngredient(conn.db, admin, catalog, { ingredientId: id.alma, minAmount: 100, maxAmount: 250 }));
  expectOk(await kinalat.addCatalogIngredient(conn.db, admin, catalog, { ingredientId: id.zab, minAmount: 40, maxAmount: 80 }));
  expectOk(await kinalat.addCatalogIngredient(conn.db, admin, catalog, { ingredientId: id.rizs, minAmount: 100, maxAmount: 300 }));
  expectOk(await kinalat.assignCatalogToTrainer(conn.db, admin, catalog, e.trainerId));
}, 90_000);

afterAll(async () => {
  await conn.close();
});

describe("only the trainer, only their own guests", () => {
  it("refuses guests and admins in the trainer functions", async () => {
    await expect(trainer.trainerHome(conn.db, vera, TODAY)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(diets.createDiet(conn.db, vera, id.vera, week)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(diets.createDiet(conn.db, admin, id.vera, week)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("lists only the trainer's own guests, with an allergy summary", async () => {
    const home = await trainer.trainerHome(conn.db, ede, TODAY);
    expect(home.guests.map((g) => g.name).sort()).toEqual(["Vendég Sára", "Vendég Vera"]);
    expect(home.codes).toEqual(["EDE-24"]);
    const v = home.guests.find((g) => g.customerId === id.vera)!;
    expect([v.allergyCount, v.severe]).toEqual([2, false]);
    expect(home.guests.find((g) => g.customerId === id.sara)!.severe).toBe(true);
  });

  it("another trainer's guest does not exist for them", async () => {
    await expect(trainer.getMyGuest(conn.db, ede, id.gergo)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(diets.createDiet(conn.db, ede, id.gergo, week)).rejects.toBeInstanceOf(ForbiddenError);
    const g = await trainer.getMyGuest(conn.db, ede, id.vera);
    expect(g.allergies).toEqual([
      { allergen: "gluten", severity: "intolerancia" },
      { allergen: "tej", severity: "allergia" },
    ]);
    expect(g).not.toHaveProperty("address");
  });
});

describe("the diet editor", () => {
  let diet = 0;
  let meal = 0;

  it("validates the header and creates a draft the guest cannot see", async () => {
    expect(await diets.createDiet(conn.db, ede, id.vera, { ...week, targetKcal: 100 })).toMatchObject({ ok: false });
    expect(await diets.createDiet(conn.db, ede, id.vera, { ...week, validTo: "2026-12-01" })).toEqual({ ok: false, error: "Az érvényesség vége nem lehet a kezdete előtt." });
    diet = expectOk(await diets.createDiet(conn.db, ede, id.vera, week));
    expect(await getMyActiveDiet(conn.db, vera, TODAY)).toBeNull();
  });

  it("offers only what the guest may have, with the reason for the rest", async () => {
    const ed = await diets.getDietEditor(conn.db, ede, diet);
    const r1 = ed.recipes.find((r) => r.id === id.r1)!;
    const r2 = ed.recipes.find((r) => r.id === id.r2)!;
    expect(r1.verdict.blocked).toBeNull();
    expect(Math.round(r1.base.kcal)).toBe(Math.round(1.5 * 165 + 1.5 * 123));
    expect(r2.verdict.blocked).toBe("Összetevőként tartalmazza: tej (laktóz is)");
    expect(ed.recipes.some((r) => r.id === id.r3)).toBe(false);
    expect(ed.components.find((c) => c.ingredientId === id.zab)!.verdict.blocked).toBe("Összetevőként tartalmazza: glutén (gabonafélék)");
    expect(ed.components.find((c) => c.ingredientId === id.alma)!.verdict.blocked).toBeNull();
  });

  it("adds a recipe meal with the amounts scaled by the portion", async () => {
    meal = expectOk(await diets.addRecipeMeal(conn.db, ede, diet, { day: "hetfo", slot: "ebed", recipeId: id.r1, portionFactor: 1.25 }));
    const ed = await diets.getDietEditor(conn.db, ede, diet);
    const m = ed.meals.find((x) => x.id === meal)!;
    expect(m.items.map((i) => [i.amount, i.min, i.max])).toEqual([
      [187.5, 150, 250],
      [187.5, 125, 312.5],
    ]);
    expect(await diets.addRecipeMeal(conn.db, ede, diet, { day: "hetfo", slot: "ebed", recipeId: id.r1, portionFactor: 1 })).toEqual({
      ok: false,
      error: "Hétfő – ebéd: itt már van étel. Előbb töröld, vagy válassz másik étkezést.",
    });
  });

  it("the database refuses what the editor would not offer", async () => {
    // Milk allergy: the deferred check at commit refuses it, and the reason comes back in words.
    const r = await diets.addRecipeMeal(conn.db, ede, diet, { day: "kedd", slot: "ebed", recipeId: id.r2, portionFactor: 1 });
    expect(r).toEqual({ ok: false, error: "Az étkezés nem kerülhet az étrendbe: Az étel összetevőként tartalmazza: tej." });
    expect(await diets.addRecipeMeal(conn.db, ede, diet, { day: "kedd", slot: "ebed", recipeId: id.r3, portionFactor: 1 })).toEqual({
      ok: false,
      error: "Ez a recept nincs a kínálatodban.",
    });
    expect(await diets.addRecipeMeal(conn.db, ede, diet, { day: "kedd", slot: "ebed", recipeId: id.r1, portionFactor: 4 })).toEqual({ ok: false, error: "Válassz adagot a listából." });
  });

  it("keeps amounts inside the recipe's range", async () => {
    const ed = await diets.getDietEditor(conn.db, ede, diet);
    const [csirke, rizs] = ed.meals.find((x) => x.id === meal)!.items;
    expect(await diets.updateMeal(conn.db, ede, meal, { amounts: { [csirke.id]: 300 } })).toEqual({
      ok: false,
      error: "A recept összetevője vagy mennyisége a megengedett tartományon kívül esik.",
    });
    expectOk(await diets.updateMeal(conn.db, ede, meal, { amounts: { [csirke.id]: 220, [rizs.id]: 140 } }));
    expectOk(await diets.setPortion(conn.db, ede, meal, 1));
    const after = (await diets.getDietEditor(conn.db, ede, diet)).meals.find((x) => x.id === meal)!;
    expect(after.items.map((i) => i.amount)).toEqual([150, 150]);
  });

  it("composes a meal from standalone components within their ranges", async () => {
    expect(
      await diets.addComposedMeal(conn.db, ede, diet, { day: "hetfo", slot: "uzsonna", name: "Zabos alma", ingredientId: id.zab, amount: 50 }),
    ).toEqual({ ok: false, error: "Az étkezés nem kerülhet az étrendbe: Az étel összetevőként tartalmazza: gluten." });
    expect(await diets.addComposedMeal(conn.db, ede, diet, { day: "hetfo", slot: "uzsonna", name: "Alma", ingredientId: id.alma, amount: 500 })).toMatchObject({
      ok: false,
      error: "Összeállított ételbe csak a kínálat önállóan használható alapanyaga kerülhet, a megengedett mennyiségben.",
    });
    const m = expectOk(await diets.addComposedMeal(conn.db, ede, diet, { day: "hetfo", slot: "uzsonna", name: "Alma rizzsel", ingredientId: id.alma, amount: 150 }));
    const item = expectOk(await diets.addComponent(conn.db, ede, m, { ingredientId: id.rizs, amount: 120 }));
    expect(await diets.addComponent(conn.db, ede, m, { ingredientId: id.rizs, amount: 120 })).toEqual({ ok: false, error: "Ez az összetevő már szerepel az ételben." });
    expect(await diets.addComponent(conn.db, ede, meal, { ingredientId: id.alma, amount: 120 })).toMatchObject({ ok: false });
    expectOk(await diets.removeComponent(conn.db, ede, item));
    const last = (await diets.getDietEditor(conn.db, ede, diet)).meals.find((x) => x.id === m)!.items[0];
    expect(await diets.removeComponent(conn.db, ede, last.id)).toEqual({ ok: false, error: "Az utolsó összetevő nem törölhető; ha nem kell, töröld az egész ételt." });
  });

  it("copies a day to other days, leaving taken slots alone", async () => {
    expectOk(await diets.addRecipeMeal(conn.db, ede, diet, { day: "szerda", slot: "ebed", recipeId: id.r1, portionFactor: 1 }));
    expect(expectOk(await diets.copyDay(conn.db, ede, diet, "hetfo", ["kedd", "szerda"]))).toEqual({ copied: 3, skipped: 1 });
    const ed = await diets.getDietEditor(conn.db, ede, diet);
    expect(ed.meals.filter((m) => m.day === "kedd").map((m) => m.slot).sort()).toEqual(["ebed", "uzsonna"]);
  });

  it("copies one meal to other days with its amounts, leaving taken slots alone", async () => {
    const before = await diets.getDietEditor(conn.db, ede, diet);
    const snack = before.meals.find((m) => m.day === "hetfo" && m.slot === "uzsonna")!;
    expect(await diets.copyMealToDays(conn.db, ede, snack.id, [])).toMatchObject({ ok: false });
    expect(await diets.copyMealToDays(conn.db, ede, snack.id, ["nincsnap"])).toMatchObject({ ok: false });
    expect(expectOk(await diets.copyMealToDays(conn.db, ede, snack.id, ["kedd", "csutortok", "hetfo"]))).toEqual({ copied: 1, skipped: 1 });
    const after = await diets.getDietEditor(conn.db, ede, diet);
    const copy = after.meals.find((m) => m.day === "csutortok" && m.slot === "uzsonna")!;
    expect(copy).toMatchObject({ name: snack.name, kind: snack.kind, portionFactor: snack.portionFactor });
    expect(copy.items.map((i) => [i.ingredientId, i.amount])).toEqual(snack.items.map((i) => [i.ingredientId, i.amount]));
    expect(after.meals.filter((m) => m.day === "csutortok").map((m) => m.slot)).toEqual(["uzsonna"]);
    // Another trainer's meal: refused, nothing copied.
    expect((await diets.copyMealToDays(conn.db, bea, snack.id, ["pentek"])).ok).toBe(false);
    expect((await diets.getDietEditor(conn.db, ede, diet)).meals.some((m) => m.day === "pentek" && m.slot === "uzsonna")).toBe(false);
    expect(await diets.removeMeal(conn.db, ede, copy.id)).toMatchObject({ ok: true });
  });

  it("publishes for the guest; a second diet for the same days is refused", async () => {
    const empty = expectOk(await diets.createDiet(conn.db, ede, id.vera, { ...week, title: "Üres" }));
    expect(await diets.setDietStatus(conn.db, ede, empty, "jovahagyva")).toEqual({ ok: false, error: "Üres étrendet nem lehet közzétenni: adj hozzá legalább egy étkezést." });
    expectOk(await diets.setDietStatus(conn.db, ede, diet, "jovahagyva"));
    const seen = await getMyActiveDiet(conn.db, vera, TODAY);
    expect(seen?.title).toBe(week.title);
    expect(seen?.trainerName).toBe("Edző Ede");
    expect(seen?.days.find((d) => d.day === "hetfo")?.meals.map((m) => m.name)).toEqual(["Csirke barna rizzsel", "Alma rizzsel"]);
    // Ingredients AGORA added later (not in the sample catalogue) come with their own name and values.
    const lunch = seen!.days.find((d) => d.day === "hetfo")!.meals.find((m) => m.slot === "ebed")!;
    expect(lunch.items.map((i) => i.food?.name)).toEqual(["Csirkemell (teszt)", "Barna rizs (teszt)"]);
    expect(Math.round(mealNutrition(lunch).kcal)).toBe(Math.round(1.5 * 165 + 1.5 * 123));
    expect(formatQuantity(lunch.items[0])).toBe("150 g");

    const copy = expectOk(await diets.copyDiet(conn.db, ede, diet, { title: "2. hét", validFrom: "2026-12-10", validTo: "2026-12-16" }));
    expect((await diets.getDietEditor(conn.db, ede, copy)).meals).toHaveLength(6);
    expect((await diets.setDietStatus(conn.db, ede, copy, "jovahagyva")).ok).toBe(false);
    expectOk(await diets.updateDiet(conn.db, ede, copy, { ...week, title: "2. hét", validFrom: "2026-12-14", validTo: "2026-12-20" }));
    expectOk(await diets.setDietStatus(conn.db, ede, copy, "jovahagyva"));
  });

  it("another trainer cannot open or change it", async () => {
    await expect(diets.getDietEditor(conn.db, bea, diet)).rejects.toThrow("Nincs ilyen étrend a vendégeid között.");
    await expect(diets.addRecipeMeal(conn.db, bea, diet, { day: "pentek", slot: "ebed", recipeId: id.r1, portionFactor: 1 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(diets.removeMeal(conn.db, bea, meal)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("severe allergy", () => {
  it("needs an approved assessment for every recipe, and never a composed meal", async () => {
    const diet = expectOk(await diets.createDiet(conn.db, ede, id.sara, week));
    let ed = await diets.getDietEditor(conn.db, ede, diet);
    expect(ed.recipes.find((r) => r.id === id.r1)!.verdict.blocked).toBe("Súlyos allergia (zeller): nincs érvényes, jóváhagyott kockázatértékelés");
    expect(ed.components.find((c) => c.ingredientId === id.alma)!.verdict.blocked).toBe("Súlyos allergia (zeller): összeállított étel nem adható");
    expect((await diets.addRecipeMeal(conn.db, ede, diet, { day: "hetfo", slot: "ebed", recipeId: id.r1, portionFactor: 1 })).ok).toBe(false);

    const a = expectOk(
      await kinalat.createAssessment(conn.db, admin, id.r1, { allergen: "zeller", hazards: "Közös konyha a zelleres levesekkel.", measures: "Külön deszka és kés, elsőként készül.", residualRisk: "Alacsony, rendelhető.", documents: [] }),
    );
    expectOk(await kinalat.approveAssessment(conn.db, admin2, a, { orderable: true, validUntil: "2027-06-30" }, TODAY));
    ed = await diets.getDietEditor(conn.db, ede, diet);
    expect(ed.recipes.find((r) => r.id === id.r1)!.verdict).toEqual({ blocked: null, warnings: ["Súlyos allergia (zeller): jóváhagyott kockázatértékelés alapján adható"] });
    expectOk(await diets.addRecipeMeal(conn.db, ede, diet, { day: "hetfo", slot: "ebed", recipeId: id.r1, portionFactor: 1 }));
  });
});

describe("coupons", () => {
  it("shows the trainer their own coupons only", async () => {
    expectOk(
      await edzok.createTrainerCoupon(conn.db, admin, id.edeTrainer, { code: "EDE-10", label: "Ede vendégeinek", rate: 0.1, validFrom: null, validTo: null, maxUses: null, maxUsesPerCustomer: null }),
    );
    expect(await trainer.myCoupons(conn.db, ede)).toMatchObject([{ code: "EDE-10", kind: "szazalek", value: 0.1, uses: 0, active: true }]);
    expect(await trainer.myCoupons(conn.db, bea)).toEqual([]);
    expect(await trainer.listMyGuestOrders(conn.db, ede)).toEqual([]);
    void gergo;
  });
});
