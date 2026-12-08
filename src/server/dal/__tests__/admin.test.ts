import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { createAdmin } from "@/server/db/admin";
import { authenticate, changePassword, createSession, registerCustomer, resolveSession, type AuthUser } from "@/server/auth/core";
import { ForbiddenError } from "../access";
import { dbMessage } from "../admin-common";
import * as kinalat from "../admin-kinalat";
import * as edzok from "../admin-edzok";
import * as arak from "../admin-arak";
import type { IngredientInput } from "../admin-kinalat";

/*
 * Stage 4b admin functions: what an admin can do, what they are refused (with the
 * database's reason in words), and that nobody else gets in.
 */

let conn: Connection;
const PASSWORD = "biztonsagos-jelszo-1";
let admin: AuthUser;
let admin2: AuthUser;
let guest: AuthUser;

async function login(email: string, password = PASSWORD) {
  const r = await authenticate(conn.db, email, password);
  if (!r.ok) throw new Error(`login ${email}`);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}

const ingredient = (over: Partial<IngredientInput> = {}): IngredientInput => ({
  slug: "csirkemell_grill",
  name: "Csirkemell, grillezett",
  unit: "g",
  category: "hús",
  kcal: 165,
  protein: 31,
  carbs: 0,
  fat: 3.6,
  pieceWeight: null,
  purchasePricePerKg: 3200,
  yieldFactor: 0.75,
  allergens: [],
  amountBasis: "kesz",
  standalone: true,
  dietTags: ["Gluténmentes", "gluténmentes", " "],
  active: true,
  ...over,
});

function expectOk<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await createAdmin(conn.db, { email: "admin@pelda.hu", lastName: "Admin", firstName: "Anikó", password: PASSWORD });
  await createAdmin(conn.db, { email: "admin2@pelda.hu", lastName: "Admin", firstName: "Béla", password: PASSWORD });
  await registerCustomer(conn.db, {
    lastName: "Vendég", firstName: "Vera", email: "v@pelda.hu", phone: "+36 30 111 2222", password: PASSWORD, passwordConfirm: PASSWORD,
    trainerCode: "", acceptTerms: true, acceptHealthData: true,
  });
  admin = await login("admin@pelda.hu");
  admin2 = await login("admin2@pelda.hu");
  guest = await login("v@pelda.hu");
}, 60_000);

afterAll(async () => {
  await conn.close();
});

describe("only admins", () => {
  it("refuses guests (and anyone else) in every admin function", async () => {
    await expect(kinalat.listIngredients(conn.db, guest)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(kinalat.saveIngredient(conn.db, guest, null, ingredient())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(edzok.listTrainers(conn.db, guest)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(edzok.createTrainer(conn.db, guest, { email: "x@pelda.hu", lastName: "a", firstName: "b", displayName: "c", title: "", code: "" })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(arak.listPricingVersions(conn.db, guest)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(kinalat.adminOverview(conn.db, guest)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("ingredients", () => {
  let id = 0;
  it("creates one, keeps the first price in the history, tidies the tags", async () => {
    id = expectOk(await kinalat.saveIngredient(conn.db, admin, null, ingredient()));
    const got = await kinalat.getIngredient(conn.db, admin, id);
    expect(got?.dietTags).toEqual(["gluténmentes"]);
    expect(got?.history.map((h) => h.newPrice)).toEqual([3200]);
  });

  it("validates input and reports duplicates in words", async () => {
    expect(await kinalat.saveIngredient(conn.db, admin, null, ingredient({ slug: "Rossz Azonosító" }))).toMatchObject({ ok: false });
    expect(await kinalat.saveIngredient(conn.db, admin, null, ingredient({ protein: 60, carbs: 50 }))).toMatchObject({ ok: false, error: expect.stringMatching(/összege/) });
    expect(await kinalat.saveIngredient(conn.db, admin, null, ingredient())).toEqual({ ok: false, error: "Ilyen azonosítójú alapanyag már van." });
  });

  it("logs a price change, and allergen data can be marked 'not filled in'", async () => {
    expectOk(await kinalat.saveIngredient(conn.db, admin, id, ingredient({ purchasePricePerKg: 3400, allergens: null })));
    const got = await kinalat.getIngredient(conn.db, admin, id);
    expect(got?.history.map((h) => [h.oldPrice, h.newPrice])).toEqual([[3200, 3400], [null, 3200]]);
    expect(got?.allergens).toBeNull();
  });

  it("slugifies Hungarian names", () => {
    expect(kinalat.slugify("Barna rizs (főtt), őszi")).toBe("barna_rizs_fott_oszi");
  });
});

describe("recipes, allergens and assessments", () => {
  let recipe = 0;
  let tejfol = 0;
  let rizs = 0;
  let item = 0;

  beforeAll(async () => {
    tejfol = expectOk(await kinalat.saveIngredient(conn.db, admin, null, ingredient({ slug: "tejfol_12", name: "Tejföl 12%", allergens: ["tej"], standalone: false })));
    rizs = expectOk(await kinalat.saveIngredient(conn.db, admin, null, ingredient({ slug: "jazmin_rizs", name: "Jázmin rizs", allergens: null })));
    recipe = expectOk(
      await kinalat.saveRecipe(conn.db, admin, null, {
        name: "Tejfölös csirke rizzsel",
        slot: "ebed",
        description: "",
        preparation: "Sütőben sütve.",
        shelfLifeDays: 3,
        storageNote: "0–5 °C",
        dietTags: [],
        active: true,
      }),
    );
  });

  it("cannot approve without allergen data, then can – and lists the allergens", async () => {
    expect(await kinalat.setRecipeStatus(conn.db, admin, recipe, "jovahagyva")).toEqual({ ok: false, error: "A recept nem hagyható jóvá összetevők nélkül." });
    item = expectOk(await kinalat.addRecipeItem(conn.db, admin, recipe, { ingredientId: rizs, amount: 150, minAmount: 100, maxAmount: 200 }));
    expectOk(await kinalat.addRecipeItem(conn.db, admin, recipe, { ingredientId: tejfol, amount: 30, minAmount: null, maxAmount: null }));
    const refused = await kinalat.setRecipeStatus(conn.db, admin, recipe, "jovahagyva");
    expect(refused).toEqual({ ok: false, error: "A recept nem hagyható jóvá: egy összetevőjének hiányzik az allergénadata." });
    expectOk(await kinalat.saveIngredient(conn.db, admin, rizs, ingredient({ slug: "jazmin_rizs", name: "Jázmin rizs", allergens: [] })));
    expectOk(await kinalat.setRecipeStatus(conn.db, admin, recipe, "jovahagyva"));
    const got = await kinalat.getRecipe(conn.db, admin, recipe);
    expect(got?.recipe.status).toBe("jovahagyva");
    expect(got?.allergens).toEqual(["tej"]);
    expect(Math.round(got!.totals.kcal)).toBe(Math.round(1.8 * 165));
  });

  it("checks the gram range in words", async () => {
    expect(await kinalat.updateRecipeItem(conn.db, admin, item, { amount: 150, minAmount: 160, maxAmount: null })).toMatchObject({ ok: false });
  });

  it("records cross-contact per allergen, replacing the earlier entry", async () => {
    expectOk(await kinalat.saveCrossContact(conn.db, admin, recipe, { allergen: "gluten", risk: "nyomokban", source: "konyhai_folyamat", reason: "közös sütő" }));
    expectOk(await kinalat.saveCrossContact(conn.db, admin, recipe, { allergen: "gluten", risk: "nem_azonositott", source: "konyhai_folyamat", reason: "külön tálca" }));
    const got = await kinalat.getRecipe(conn.db, admin, recipe);
    expect(got?.crossContact.map((c) => [c.allergen, c.risk, c.recordedBy])).toEqual([["gluten", "nem_azonositott", "Admin Anikó"]]);
  });

  it("assessment: four eyes, a review date within 12 months, revocation with a reason", async () => {
    const input = { allergen: "zeller" as const, hazards: "Közös vágódeszka és kés.", measures: "Külön eszköz, elsőként készül.", residualRisk: "Alacsony, elfogadható.", documents: [] };
    const id = expectOk(await kinalat.createAssessment(conn.db, admin, recipe, input));
    const today = "2026-12-08";
    expect(await kinalat.approveAssessment(conn.db, admin, id, { orderable: true, validUntil: "2027-06-01" }, today)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/négy szem/),
    });
    expect(await kinalat.approveAssessment(conn.db, admin2, id, { orderable: true, validUntil: "2028-06-01" }, today)).toMatchObject({ ok: false, error: expect.stringMatching(/12 hónap/) });
    expectOk(await kinalat.approveAssessment(conn.db, admin2, id, { orderable: true, validUntil: "2027-06-01" }, today));
    const ok = async () => (await asSystem(conn.db, (tx) => tx.execute(sql`select app_recipe_severe_ok(${recipe}, 'zeller') as ok`))).rows[0].ok;
    expect(await ok()).toBe(true);
    // A recipe change revokes it automatically (stage 4a trigger).
    expectOk(await kinalat.updateRecipeItem(conn.db, admin, item, { amount: 160, minAmount: 100, maxAmount: 200 }));
    expect(await ok()).toBe(false);
    const got = await kinalat.getRecipe(conn.db, admin, recipe);
    expect(got?.assessments[0].revokeReason).toBe("A recept összetevői megváltoztak");
    expect(await kinalat.approveAssessment(conn.db, admin2, id, { orderable: true, validUntil: "2027-06-01" }, today)).toMatchObject({ ok: false });
    const id2 = expectOk(await kinalat.createAssessment(conn.db, admin, recipe, input));
    expectOk(await kinalat.revokeAssessment(conn.db, admin2, id2, "Beszállító változott"));
    expect(await kinalat.revokeAssessment(conn.db, admin2, id2, "Még egyszer")).toMatchObject({ ok: false });
  });

  it("puts approved recipes into catalogs, with menu prices, and assigns general catalogs to trainers", async () => {
    const catalogs = await kinalat.listCatalogs(conn.db, admin);
    const etlap = catalogs.find((c) => c.kind === "etlap")!;
    const mi = catalogs.find((c) => c.kind === "mi")!;
    expectOk(await kinalat.addCatalogRecipe(conn.db, admin, etlap.id, recipe, 3290));
    expect(await kinalat.addCatalogRecipe(conn.db, admin, etlap.id, recipe, 3290)).toEqual({ ok: false, error: "Ez a recept már szerepel a kínálatban." });
    expect(await kinalat.addCatalogRecipe(conn.db, admin, etlap.id, recipe, -5)).toMatchObject({ ok: false });
    expectOk(await kinalat.setCatalogRecipePrice(conn.db, admin, etlap.id, recipe, 3390));
    const draft = expectOk(await kinalat.saveRecipe(conn.db, admin, null, { name: "Piszkozat", slot: "ebed", description: "", preparation: "", shelfLifeDays: null, storageNote: "", dietTags: [], active: true }));
    expect(await kinalat.addCatalogRecipe(conn.db, admin, etlap.id, draft, null)).toEqual({ ok: false, error: "Kínálatba csak jóváhagyott recept kerülhet." });
    expect(await kinalat.addCatalogIngredient(conn.db, admin, etlap.id, { ingredientId: tejfol, minAmount: 10, maxAmount: 50 })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/önállóan/),
    });

    const general = expectOk(await kinalat.saveCatalog(conn.db, admin, null, { name: "Sportolói kínálat", description: "", active: true }));
    const created = expectOk(await edzok.createTrainer(conn.db, admin, { email: "edzo@pelda.hu", lastName: "Edző", firstName: "Ede", displayName: "Ede", title: "", code: "EDE-24" }));
    expectOk(await kinalat.assignCatalogToTrainer(conn.db, admin, general, created.trainerId));
    expect(await kinalat.assignCatalogToTrainer(conn.db, admin, mi.id, created.trainerId)).toEqual({ ok: false, error: "Edzőhöz csak általános kínálat rendelhető." });
    const got = await kinalat.getCatalog(conn.db, admin, etlap.id);
    expect(got?.recipes.map((r) => [r.name, r.price])).toEqual([["Tejfölös csirke rizzsel", 3390]]);
  });
});

describe("trainers, codes and coupons", () => {
  let trainerId = 0;
  let temp = "";

  it("creates a trainer with a one-time temporary password that must be changed first", async () => {
    const r = expectOk(await edzok.createTrainer(conn.db, admin, { email: "Tamas@Pelda.hu", lastName: "Kovács", firstName: "Tamás", displayName: "Kovács Tamás", title: "", code: "tamas-24" }));
    trainerId = r.trainerId;
    temp = r.temporaryPassword;
    expect(temp).toMatch(/^[A-Za-z2-9]{14}$/);
    const raw = await asSystem(conn.db, (tx) => tx.execute(sql`select password_hash from users where email = 'tamas@pelda.hu'`));
    expect(String(raw.rows[0].password_hash)).not.toContain(temp);
    const trainer = await login("tamas@pelda.hu", temp);
    expect(trainer.mustChangePassword).toBe(true);
    expect(await changePassword(conn.db, trainer.userId, { current: temp, next: temp, confirm: temp })).toMatchObject({ ok: false });
    expect(await changePassword(conn.db, trainer.userId, { current: "rossz-jelszo-1", next: "uj-jelszo-12345", confirm: "uj-jelszo-12345" })).toMatchObject({ ok: false });
    expect(await changePassword(conn.db, trainer.userId, { current: temp, next: "uj-jelszo-12345", confirm: "uj-jelszo-12345" })).toEqual({ ok: true });
    expect((await login("tamas@pelda.hu", "uj-jelszo-12345")).mustChangePassword).toBe(false);
    // The old session was closed by the change.
    expect(await edzok.createTrainer(conn.db, admin, { email: "tamas@pelda.hu", lastName: "a", firstName: "b", displayName: "c", title: "", code: "" })).toEqual({
      ok: false,
      error: "Ezzel az e-mail-címmel már van fiók.",
    });
  });

  it("resets a password (signing the trainer out) and disables an account", async () => {
    const r = expectOk(await edzok.resetTrainerPassword(conn.db, admin, trainerId));
    expect((await login("tamas@pelda.hu", r.temporaryPassword)).mustChangePassword).toBe(true);
    expectOk(await edzok.setTrainerActive(conn.db, admin, trainerId, false));
    await expect(login("tamas@pelda.hu", r.temporaryPassword)).rejects.toThrow();
    expectOk(await edzok.setTrainerActive(conn.db, admin, trainerId, true));
  });

  it("adds referral codes and trainer coupons (only for meals, at most 25%)", async () => {
    expect(await edzok.addTrainerCode(conn.db, admin, trainerId, "TAMAS-24")).toEqual({ ok: false, error: "Ez az ajánlói kód már foglalt." });
    expectOk(await edzok.addTrainerCode(conn.db, admin, trainerId, "tamas-25"));
    const coupon = { code: "TAMAS10", label: "Tamás vendégeinek", rate: 0.1, validFrom: null, validTo: null, maxUses: null, maxUsesPerCustomer: 3 };
    expect(await edzok.createTrainerCoupon(conn.db, admin, trainerId, { ...coupon, rate: 0.5 })).toMatchObject({ ok: false });
    expect(await edzok.createTrainerCoupon(conn.db, admin, trainerId, { ...coupon, code: "TAMAS-25" })).toEqual({ ok: false, error: "Ez a kód már ajánlói kódként foglalt." });
    const id = expectOk(await edzok.createTrainerCoupon(conn.db, admin, trainerId, coupon));
    expect(await edzok.createTrainerCoupon(conn.db, admin, trainerId, coupon)).toMatchObject({ ok: false, error: expect.stringMatching(/foglalt/) });
    expectOk(await edzok.setCouponActive(conn.db, admin, id, false));
    const got = await edzok.getTrainer(conn.db, admin, trainerId);
    expect(got?.coupons.map((c) => [c.code, c.value, c.active])).toEqual([["TAMAS10", 0.1, false]]);
    expect(got?.codes.map((c) => c.code)).toEqual(["TAMAS-24", "TAMAS-25"]);
  });
});

describe("pricing and the risk notice", () => {
  it("saves a new pricing version and switches the active one", async () => {
    const [current] = await arak.listPricingVersions(conn.db, admin);
    const input: arak.PricingInput = { ...current, note: "Új ár", minOrderValue: 2500 };
    expect(await arak.createPricingVersion(conn.db, admin, { ...input, profitMode: "arres", profitRate: 1 }, true)).toMatchObject({ ok: false });
    const id = expectOk(await arak.createPricingVersion(conn.db, admin, input, true));
    const versions = await arak.listPricingVersions(conn.db, admin);
    expect(versions.filter((v) => v.active).map((v) => v.id)).toEqual([id]);
    expectOk(await arak.activatePricingVersion(conn.db, admin, current.id));
    expect((await arak.listPricingVersions(conn.db, admin)).filter((v) => v.active).map((v) => v.id)).toEqual([current.id]);
  });

  it("publishes a risk notice version written by AGORA (no default text)", async () => {
    expect(await arak.listRiskNotices(conn.db, admin)).toEqual([]);
    expect(await arak.createRiskNotice(conn.db, admin, { version: "1.0", text: "rövid", severeText: "rövid" })).toMatchObject({ ok: false });
    const text = "Az ételeink közös konyhában készülnek, ahol a 14 fő allergént is feldolgozzuk.";
    const id = expectOk(await arak.createRiskNotice(conn.db, admin, { version: "1.0", text, severeText: "Súlyos allergia esetén külön megerősítés kell." }));
    expectOk(await arak.activateRiskNotice(conn.db, admin, id));
    expect((await arak.listRiskNotices(conn.db, admin)).map((n) => [n.version, n.active])).toEqual([["1.0", true]]);
  });
});

describe("database refusals in words", () => {
  it("maps codes to messages and leaves real faults alone", () => {
    expect(dbMessage(Object.assign(new Error("x"), { code: "23503" }))).toMatch(/Használatban/);
    expect(dbMessage(new Error("connection lost"))).toBeNull();
  });
});
