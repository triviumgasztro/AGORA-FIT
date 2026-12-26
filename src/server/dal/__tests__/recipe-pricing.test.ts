import { forcedToday, pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import * as K from "@/server/dal/admin-kinalat";
import * as P from "@/server/dal/admin-arak";
import { listRecipeVersions, recipeCalculation, snapshotChanges } from "@/server/dal/admin-recipe-calc";
import { getOrderContext, loadPricingData, placeMyOrder, priceDish, quoteMyOrder, type OrderRequest } from "@/server/dal/orders";
import { addDays, todayIso } from "@/lib/ordering/calendar";
import type { MealSlot } from "@/lib/types";

/*
 * H3–H4 (2026-12-26): recipe and ingredient administration and pricing, end to end in the database.
 *
 *   – recipe versions (0032): a version at approval and at every content change of an approved recipe, with the
 *     difference in words; none for a draft or for a mere status change; read by admins only, written by no one;
 *   – one portion's calculation on the admin screen: weight, purchased amount (÷ yield), cost per line, the
 *     ingredient-based price step by step – the same number the guest is charged (priceDish);
 *   – pricing versions with different parameters (markup, margin, rounding, minimum price, missing price, no VAT):
 *     new prices for new quotes, the placed order keeps its own.
 *
 * TESZTÉRTÉKEK: the VAT rates, purchase prices, labour and profit rates below exercise the formula only. They are
 * not the restaurant's figures (the VAT rate is set with the accountant – decision D3); nothing here is a business value.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = forcedToday ?? todayIso(Date.now());
const d = (n: number) => addDays(today, n);
const u = {} as Record<"admin" | "bence" | "trainer" | "kitchen", AuthUser>;

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const as = (user: AuthUser, q: SQL) =>
  withContext(conn.db, contextOf(user), async (tx) => (await tx.execute(q)).rows as Record<string, unknown>[]).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
  });
function ok<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

const ZERO = { reggeli: 0, tizorai: 0, ebed: 0, uzsonna: 0, vacsora: 0 };
const pricing = (over: Partial<P.PricingInput> = {}): P.PricingInput => ({
  mode: "alapanyag",
  samplePrices: { reggeli: 2290, tizorai: 1290, ebed: 3490, uzsonna: 1290, vacsora: 3190 },
  labourPerSlot: { reggeli: 300, tizorai: 150, ebed: 500, uzsonna: 150, vacsora: 450 },
  minPricePerSlot: ZERO,
  overheadPerPortion: 120,
  overheadRate: 0.1,
  profitMode: "haszonkulcs",
  profitRate: 0.5,
  vatRate: 0.2, // TESZTÉRTÉK
  roundTo: 10,
  packagingPerMeal: { komposztalhato: 0, visszavalthato: 0 },
  deliveryFeePerDrop: 0,
  minOrderValue: 2000,
  note: "teszt (recipe-pricing.test.ts)",
  ...over,
});

/** The documented formula, written out again by hand. */
function byHand(lines: { amount: number; price: number; yieldFactor: number }[], p: P.PricingInput, slot: MealSlot) {
  const ingredientCost = lines.reduce((s, l) => s + (l.amount / 1000 / l.yieldFactor) * l.price, 0);
  const cost = ingredientCost + p.labourPerSlot[slot] + p.overheadPerPortion + ingredientCost * p.overheadRate;
  const net = p.profitMode === "arres" ? cost / (1 - p.profitRate) : cost * (1 + p.profitRate);
  const gross = Math.ceil(Math.round(((net * (1 + p.vatRate!)) / p.roundTo) * 1e6) / 1e6) * p.roundTo;
  return { ingredientCost, cost, net, gross: Math.max(gross, p.minPricePerSlot[slot]) };
}

let firstVersion = 0;
let recipeId = 0;
let ingA = 0;
let ingB = 0;

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.admin = await login("admin@example.hu");
  u.bence = await login("toth.bence@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
  u.kitchen = await login("konyha@example.hu");
  [{ id: firstVersion }] = (await sys(sql`select id from pricing_settings where active`)) as { id: number }[];
}, 180_000);

afterAll(async () => {
  await conn?.close();
});

describe("receptverziók (0032)", () => {
  it("minden jóváhagyott demó-receptnek van 1. verziója, a jóváhagyáskori teljes állapottal", async () => {
    const rows = await sys(sql`select r.id, (select count(*)::int from recipe_versions v where v.recipe_id = r.id) as n,
      (select v.reason from recipe_versions v where v.recipe_id = r.id and v.version = 1) as reason
      from recipes r where r.status = 'jovahagyva'`);
    expect(rows.length).toBeGreaterThan(5);
    for (const r of rows) {
      expect(Number(r.n), String(r.id)).toBeGreaterThanOrEqual(1);
      expect(r.reason, String(r.id)).toBe("Jóváhagyva");
    }
    const drafts = await sys(sql`select count(*)::int as n from recipe_versions v join recipes r on r.id = v.recipe_id where r.status = 'piszkozat'`);
    expect(drafts[0].n).toBe(0);
  });

  it("piszkozat: nincs verzió; jóváhagyás: 1. verzió", async () => {
    ingA = ok(
      await K.saveIngredient(conn.db, u.admin, null, {
        slug: "teszt_alap_a",
        name: "Teszt alapanyag A",
        unit: "g",
        category: "teszt",
        kcal: 120,
        protein: 20,
        carbs: 2,
        fat: 3,
        pieceWeight: null,
        purchasePricePerKg: 4000, // TESZTÉRTÉK
        yieldFactor: 0.8,
        allergens: [],
        amountBasis: "kesz",
        standalone: false,
        dietTags: [],
        active: true,
      }),
    );
    ingB = ok(
      await K.saveIngredient(conn.db, u.admin, null, {
        slug: "teszt_alap_b",
        name: "Teszt alapanyag B",
        unit: "g",
        category: "teszt",
        kcal: 130,
        protein: 3,
        carbs: 28,
        fat: 0.5,
        pieceWeight: null,
        purchasePricePerKg: 1000, // TESZTÉRTÉK
        yieldFactor: 2.5,
        allergens: ["gluten"],
        amountBasis: "kesz",
        standalone: false,
        dietTags: [],
        active: true,
      }),
    );
    recipeId = ok(
      await K.saveRecipe(conn.db, u.admin, null, {
        name: "Tesztrecept – árazás",
        slot: "ebed",
        description: "",
        preparation: "Teszt elkészítés.",
        shelfLifeDays: 2,
        storageNote: "",
        dietTags: [],
        active: true,
      }),
    );
    ok(await K.addRecipeItem(conn.db, u.admin, recipeId, { ingredientId: ingA, amount: 150, minAmount: 120, maxAmount: 200 }));
    ok(await K.addRecipeItem(conn.db, u.admin, recipeId, { ingredientId: ingB, amount: 200, minAmount: null, maxAmount: null }));
    expect(await listRecipeVersions(conn.db, u.admin, recipeId)).toEqual([]);
    ok(await K.setRecipeStatus(conn.db, u.admin, recipeId, "jovahagyva"));
    const v = await listRecipeVersions(conn.db, u.admin, recipeId);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ version: 1, reason: "Jóváhagyva", byRole: "admin", changes: [] });
    expect(v[0].snapshot.items.map((i) => [i.ingredient, Number(i.amount)])).toEqual([
      ["Teszt alapanyag A", 150],
      ["Teszt alapanyag B", 200],
    ]);
  });

  it("a jóváhagyott recept minden tartalmi változása új verzió, a különbséggel", async () => {
    const [itemA] = await sys(sql`select id from recipe_items where recipe_id = ${recipeId} and ingredient_id = ${ingA}`);
    ok(await K.updateRecipeItem(conn.db, u.admin, Number(itemA.id), { amount: 160, minAmount: 120, maxAmount: 200 }));
    let v = await listRecipeVersions(conn.db, u.admin, recipeId);
    expect(v[0]).toMatchObject({ version: 2, reason: "Összetevő módosítva: Teszt alapanyag A", changes: ["Teszt alapanyag A: 150 → 160 g"] });

    const recipe = (await K.getRecipe(conn.db, u.admin, recipeId))!.recipe;
    const input = {
      name: recipe.name,
      slot: recipe.slot,
      description: recipe.description,
      preparation: "Teszt elkészítés, új lépéssel.",
      shelfLifeDays: recipe.shelfLifeDays,
      storageNote: recipe.storageNote,
      dietTags: recipe.dietTags,
      active: recipe.active,
    };
    ok(await K.saveRecipe(conn.db, u.admin, recipeId, input));
    v = await listRecipeVersions(conn.db, u.admin, recipeId);
    expect(v[0]).toMatchObject({ version: 3, reason: "A recept adatai módosultak", changes: ["Módosult: elkészítés"] });
    // Saving the same data again: no new version.
    ok(await K.saveRecipe(conn.db, u.admin, recipeId, input));
    expect((await listRecipeVersions(conn.db, u.admin, recipeId))[0].version).toBe(3);

    ok(await K.saveCrossContact(conn.db, u.admin, recipeId, { allergen: "szezammag", risk: "nyomokban", source: "konyhai_folyamat", reason: "Közös munkafelület (teszt)." }));
    v = await listRecipeVersions(conn.db, u.admin, recipeId);
    expect(v[0]).toMatchObject({ version: 4, reason: "Keresztszennyeződés: szezammag", changes: ["Keresztszennyeződés: szezammag – nyomokban"] });

    // A status change alone is no new version; approving the same content again is none either.
    ok(await K.setRecipeStatus(conn.db, u.admin, recipeId, "archivalt"));
    ok(await K.setRecipeStatus(conn.db, u.admin, recipeId, "jovahagyva"));
    expect((await listRecipeVersions(conn.db, u.admin, recipeId))[0].version).toBe(4);
    // The first version is still the original state.
    expect(v.find((x) => x.version === 1)!.snapshot.items.map((i) => Number(i.amount))).toEqual([150, 200]);
  });

  it("a különbség-szöveg: új, törölt összetevő, tartomány, eltarthatóság", () => {
    const base = (items: { id: number; amount: number; min?: number | null; max?: number | null }[], shelf: number | null = 2) => ({
      name: "x",
      slot: "ebed",
      status: "jovahagyva",
      active: true,
      description: "",
      preparation: "",
      shelfLifeDays: shelf,
      storageNote: "",
      dietTags: [],
      items: items.map((i) => ({ ingredientId: i.id, ingredient: `I${i.id}`, unit: "g" as const, amount: i.amount, min: i.min ?? null, max: i.max ?? null, allergens: [] })),
      crossContact: [],
    });
    expect(snapshotChanges(base([{ id: 1, amount: 100 }, { id: 2, amount: 50 }]), base([{ id: 1, amount: 100, min: 80, max: 120 }, { id: 3, amount: 10 }], 3))).toEqual([
      "Eltarthatóság: 2 → 3 nap",
      "I1 tartománya: nincs tartomány → 80–120 g",
      "Új összetevő: I3 10 g",
      "Törölt összetevő: I2",
    ]);
  });

  it("csak az admin olvassa; írni senki sem tudja (az admin sem, közvetlenül)", async () => {
    for (const who of [u.bence, u.trainer, u.kitchen]) {
      await expect(as(who, sql`select id from recipe_versions limit 1`)).rejects.toThrow(/permission denied/);
    }
    expect((await as(u.admin, sql`select id from recipe_versions where recipe_id = ${recipeId}`)).length).toBe(4);
    await expect(as(u.admin, sql`update recipe_versions set reason = 'x' where recipe_id = ${recipeId}`)).rejects.toThrow(/permission denied/);
    await expect(as(u.admin, sql`delete from recipe_versions where recipe_id = ${recipeId}`)).rejects.toThrow(/permission denied/);
    await expect(
      as(u.admin, sql`insert into recipe_versions (recipe_id, version, reason, snapshot, by_role) values (${recipeId}, 99, 'x', '{}', 'admin')`),
    ).rejects.toThrow(/permission denied/);
    await expect(listRecipeVersions(conn.db, u.kitchen, recipeId)).rejects.toThrow();
  });
});

describe("kalkuláció és árazás különböző paraméterekkel", () => {
  const lines = () => [
    { amount: 160, price: 4000, yieldFactor: 0.8 },
    { amount: 200, price: 1000, yieldFactor: 2.5 },
  ];

  it("fix áras módban (demó): adagsúly, beszerzendő mennyiség, költség; a teljes ár ÁFA nélkül nem számolható", async () => {
    const c = (await recipeCalculation(conn.db, u.admin, recipeId))!;
    expect(c.pricing).toMatchObject({ mode: "mintaar", vatRate: null });
    expect(c.portion).toEqual({ g: 360, ml: 0 });
    expect(c.lines.map((l) => [l.name, l.purchased, l.cost])).toEqual([
      ["Teszt alapanyag A", 200, 800],
      ["Teszt alapanyag B", 80, 80],
    ]);
    expect(c.lines[0].effectivePerUnit).toBeCloseTo(5, 6); // 4000 Ft/kg ÷ 1000 ÷ 0,8
    expect(c.ingredientCost).toBe(880);
    expect(c.breakdown).toBeNull();
    expect(c.breakdownIssue).toMatch(/ÁFA-kulcs nincs beállítva/);
    expect(c.listPrice).toBe(3490);
    expect(c.listPriceSource).toBe("fix_ar");
    expect(c.ingredientShareOfGross).toBeCloseTo(880 / 3490, 6);
    await expect(recipeCalculation(conn.db, u.kitchen, recipeId)).rejects.toThrow();
  });

  it("alapanyag-alapú mód ÁFA nélkül nem léptethető érvénybe (D3)", async () => {
    expect(await P.createPricingVersion(conn.db, u.admin, pricing({ vatRate: null }), true)).toMatchObject({ ok: false });
    const saved = ok(await P.createPricingVersion(conn.db, u.admin, pricing({ vatRate: null }), false));
    expect(await P.activatePricingVersion(conn.db, u.admin, saved)).toMatchObject({ ok: false });
    expect((await sys(sql`select id from pricing_settings where active`))[0].id).toBe(firstVersion);
  });

  const scenarios: [string, Partial<P.PricingInput>][] = [
    ["haszonkulcs 50%, 10 Ft-ra kerekítve", {}],
    ["árrés 30%", { profitMode: "arres", profitRate: 0.3 }],
    ["50 Ft-ra kerekítve, magasabb munkadíj", { roundTo: 50, labourPerSlot: { reggeli: 300, tizorai: 150, ebed: 900, uzsonna: 150, vacsora: 450 } }],
    ["1 Ft-ra kerekítve, rezsiarány nélkül", { roundTo: 1, overheadRate: 0, overheadPerPortion: 0 }],
  ];
  for (const [label, over] of scenarios) {
    it(`alapanyag-alapú ár: ${label} – a kalkuláció, a kézi képlet és a vendég ára ugyanaz`, async () => {
      const p = pricing(over);
      ok(await P.createPricingVersion(conn.db, u.admin, p, true));
      const want = byHand(lines(), p, "ebed");
      const c = (await recipeCalculation(conn.db, u.admin, recipeId))!;
      expect(c.breakdown, c.breakdownIssue ?? "").not.toBeNull();
      expect(c.breakdown!.ingredientCost).toBeCloseTo(want.ingredientCost, 6);
      expect(c.breakdown!.cost).toBeCloseTo(want.cost, 6);
      expect(c.breakdown!.net).toBeCloseTo(want.net, 6);
      expect(c.breakdown!.gross).toBe(want.gross);
      expect(c.breakdown!.gross % p.roundTo).toBe(0);
      expect(c.listPrice).toBe(want.gross);
      // The guest's price for a meal of this recipe without a catalogue price: the same number.
      const pd = await loadPricingData(conn.db, Number(u.bence.customerId));
      expect(priceDish(pd, "ebed", [{ ingredientId: ingA, amount: 160 }, { ingredientId: ingB, amount: 200 }], null).price).toBe(want.gross);
      // A catalogue's own price stays the price for that catalogue (the menu's fixed price).
      expect(priceDish(pd, "ebed", [{ ingredientId: ingA, amount: 160 }], 2990).price).toBe(2990);
    });
  }

  it("minimumár: ha a számolt ár alacsonyabb, a minimum érvényesül, és ez látszik", async () => {
    const p = pricing({ minPricePerSlot: { ...ZERO, ebed: 9990 } });
    ok(await P.createPricingVersion(conn.db, u.admin, p, true));
    const c = (await recipeCalculation(conn.db, u.admin, recipeId))!;
    expect(c.breakdown).toMatchObject({ gross: 9990, minimumApplied: true });
    expect(c.breakdown!.calculatedGross).toBeLessThan(9990);
  });

  it("hiányzó beszerzési ár: nincs ár, nincs találgatás; az árváltozás naplózva", async () => {
    ok(await P.createPricingVersion(conn.db, u.admin, pricing(), true));
    const ing = (await K.getIngredient(conn.db, u.admin, ingB))!;
    const input = {
      slug: ing.slug,
      name: ing.name,
      unit: ing.unit,
      category: ing.category,
      kcal: ing.kcal,
      protein: ing.protein,
      carbs: ing.carbs,
      fat: ing.fat,
      pieceWeight: ing.pieceWeight,
      purchasePricePerKg: null,
      yieldFactor: ing.yieldFactor,
      allergens: ing.allergens,
      amountBasis: ing.amountBasis,
      standalone: ing.standalone,
      dietTags: ing.dietTags,
      active: ing.active,
    };
    ok(await K.saveIngredient(conn.db, u.admin, ingB, input));
    const c = (await recipeCalculation(conn.db, u.admin, recipeId))!;
    expect(c.missingPrices).toEqual(["Teszt alapanyag B"]);
    expect(c.ingredientCost).toBeNull();
    expect(c.breakdown).toBeNull();
    expect(c.breakdownIssue).toMatch(/Ár nélküli alapanyag: Teszt alapanyag B/);
    expect(c.listPrice).toBeNull();
    const pd = await loadPricingData(conn.db, Number(u.bence.customerId));
    expect(priceDish(pd, "ebed", [{ ingredientId: ingB, amount: 200 }], null)).toMatchObject({ price: null, issue: "Ár nélküli alapanyag: Teszt alapanyag B." });
    // Back with a new price: the history has every step.
    ok(await K.saveIngredient(conn.db, u.admin, ingB, { ...input, purchasePricePerKg: 1200 }));
    const hist = await sys(sql`select old_price, new_price from ingredient_price_history where ingredient_id = ${ingB} order by id`);
    expect(hist.map((h) => [h.old_price === null ? null : Number(h.old_price), h.new_price === null ? null : Number(h.new_price)])).toEqual([
      [null, 1000],
      [1000, null],
      [null, 1200],
    ]);
  });

  it("a leadott rendelés ára nem változik, ha később az alapanyag ára vagy az árazás változik", async () => {
    // The guest orders a plan meal priced by ingredients (the demo menu has its own prices).
    const ctx = await getOrderContext(conn.db, u.bence);
    expect(ctx.pricing.mode).toBe("alapanyag");
    const taken = new Set(ctx.taken.map((k) => k.split("|")[0]));
    let day = d(3);
    while (taken.has(day)) day = addDays(day, 1);
    const req: OrderRequest = {
      choices: [{ date: day, slot: "ebed", source: "etlap", recipeId: ctx.menu.ebed[0].recipeId }],
      mode: "szemelyes_atvetel",
      frequency: "naponta",
      packaging: "komposztalhato",
      timeSlotId: "atvetel-17-20",
      address: { postalCode: "", city: "", street: "", note: "" },
      discount: "nincs",
      code: "",
    };
    const q = await quoteMyOrder(conn.db, u.bence, req);
    expect(q.errors).toEqual([]);
    const placed = await placeMyOrder(conn.db, u.bence, { ...req, riskNoticeId: ctx.riskNotice!.id, acceptRisk: true, acceptSevere: false, expectedTotal: q.quote!.total });
    if (!placed.ok) throw new Error(JSON.stringify(placed));
    const before = await sys(sql`select o.total, oi.unit_price, o.pricing_settings_id from orders o join order_items oi on oi.order_id = o.id where o.number = ${placed.number}`);
    // Prices change afterwards: a new pricing version and a dearer ingredient.
    ok(await P.createPricingVersion(conn.db, u.admin, pricing({ profitRate: 1.2 }), true));
    await sys(sql`update ingredients set purchase_price_per_kg = purchase_price_per_kg * 2 where id in (select ingredient_id from recipe_items where recipe_id = ${ctx.menu.ebed[0].recipeId})`);
    const after = await sys(sql`select o.total, oi.unit_price, o.pricing_settings_id from orders o join order_items oi on oi.order_id = o.id where o.number = ${placed.number}`);
    expect(after).toEqual(before);
  });

  it("visszaállítás: a kiinduló fix áras verzió újra érvényben, az árak a régiek", async () => {
    ok(await P.activatePricingVersion(conn.db, u.admin, firstVersion));
    const c = (await recipeCalculation(conn.db, u.admin, recipeId))!;
    expect(c.pricing).toMatchObject({ id: firstVersion, mode: "mintaar" });
    expect(c.listPrice).toBe(3490);
  });
});
