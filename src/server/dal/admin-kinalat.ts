import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Database } from "@/server/db/connect";
import type { Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import { ALLERGENS, type Allergen } from "@/server/db/schema";
import type { AuthUser } from "@/server/auth/core";
import { adminRead, adminWrite, fail, ok, type Result } from "./admin-common";

/*
 * Admin: ingredients, recipes, allergen data and catalogs (stage 4b, plan 7.).
 * The database enforces the stage 4a rules again (approval needs allergen data,
 * four-eyes assessments, automatic revocation…); these functions check the input
 * and say in words what is wrong.
 */

export type Slot = (typeof t.mealSlotEnum.enumValues)[number];
const SLOTS = t.mealSlotEnum.enumValues;

const isAllergen = (a: string): a is Allergen => (ALLERGENS as readonly string[]).includes(a);
const num = (v: number | null | undefined) => v !== null && v !== undefined && Number.isFinite(v);
const tags = (list: string[]) => [...new Set(list.map((s) => s.trim().toLowerCase()).filter(Boolean))].slice(0, 20);

/** "Barna rizs (főtt)" → "barna_rizs_fott" */
export function slugify(name: string) {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}

/* ============================================================ ingredients */

export interface IngredientInput {
  slug: string;
  name: string;
  unit: "g" | "ml";
  category: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  pieceWeight: number | null;
  purchasePricePerKg: number | null;
  yieldFactor: number;
  /** null = not filled in yet; [] = filled in, contains none of the 14. */
  allergens: Allergen[] | null;
  amountBasis: "kesz" | "nyers";
  standalone: boolean;
  dietTags: string[];
  active: boolean;
}

export function validateIngredient(input: IngredientInput): string | null {
  if (!input.name.trim()) return "Add meg az alapanyag nevét.";
  if (!/^[a-z0-9_]{2,60}$/.test(input.slug)) return "Az azonosító csak kisbetűt, számot és aláhúzást tartalmazhat (2–60 karakter).";
  if (!["g", "ml"].includes(input.unit)) return "A mértékegység g vagy ml lehet.";
  for (const [label, v, max] of [
    ["Energia", input.kcal, 900],
    ["Fehérje", input.protein, 100],
    ["Szénhidrát", input.carbs, 100],
    ["Zsír", input.fat, 100],
  ] as const) {
    if (!num(v) || v < 0 || v > max) return `${label}: 0 és ${max} közötti szám legyen (100 g / 100 ml-re).`;
  }
  if (input.protein + input.carbs + input.fat > 100) return "A makrotápanyagok összege 100 g-ban legfeljebb 100 g lehet.";
  if (input.pieceWeight !== null && (!num(input.pieceWeight) || input.pieceWeight <= 0)) return "A darabsúly legyen pozitív, vagy maradjon üresen.";
  if (input.purchasePricePerKg !== null && (!num(input.purchasePricePerKg) || input.purchasePricePerKg < 0))
    return "A beszerzési ár nem lehet negatív.";
  if (!num(input.yieldFactor) || input.yieldFactor <= 0 || input.yieldFactor > 5) return "A kihozatal 0 és 5 közötti szám legyen (pl. 0,8 vagy 2,5).";
  if (input.allergens && !input.allergens.every(isAllergen)) return "Ismeretlen allergén.";
  if (!["kesz", "nyers"].includes(input.amountBasis)) return "A grammok kész vagy nyers súlyt jelentenek.";
  return null;
}

export function listIngredients(db: Database, user: AuthUser) {
  return adminRead(db, user, (tx) =>
    tx
      .select({
        id: t.ingredients.id,
        slug: t.ingredients.slug,
        name: t.ingredients.name,
        unit: t.ingredients.unit,
        category: t.ingredients.category,
        kcal: t.ingredients.kcal,
        protein: t.ingredients.protein,
        carbs: t.ingredients.carbs,
        fat: t.ingredients.fat,
        purchasePricePerKg: t.ingredients.purchasePricePerKg,
        allergens: t.ingredients.allergens,
        standalone: t.ingredients.standalone,
        active: t.ingredients.active,
      })
      .from(t.ingredients)
      .orderBy(asc(t.ingredients.name)),
  );
}

export function getIngredient(db: Database, user: AuthUser, id: number) {
  return adminRead(db, user, async (tx) => {
    const [row] = await tx.select().from(t.ingredients).where(eq(t.ingredients.id, id));
    if (!row) return null;
    const history = await tx
      .select({ oldPrice: t.ingredientPriceHistory.oldPrice, newPrice: t.ingredientPriceHistory.newPrice, changedAt: t.ingredientPriceHistory.changedAt })
      .from(t.ingredientPriceHistory)
      .where(eq(t.ingredientPriceHistory.ingredientId, id))
      .orderBy(sql`${t.ingredientPriceHistory.changedAt} desc`)
      .limit(10);
    const usedIn = await tx
      .selectDistinct({ id: t.recipes.id, name: t.recipes.name })
      .from(t.recipeItems)
      .innerJoin(t.recipes, eq(t.recipes.id, t.recipeItems.recipeId))
      .where(eq(t.recipeItems.ingredientId, id))
      .orderBy(asc(t.recipes.name));
    const recorder = alias(t.users, "recorder");
    const crossContact = await tx
      .select({
        id: t.ingredientCrossContact.id,
        allergen: t.ingredientCrossContact.allergen,
        risk: t.ingredientCrossContact.risk,
        source: t.ingredientCrossContact.source,
        reason: t.ingredientCrossContact.reason,
        recordedAt: t.ingredientCrossContact.recordedAt,
        recordedBy: sql<string | null>`${recorder.lastName} || ' ' || ${recorder.firstName}`,
      })
      .from(t.ingredientCrossContact)
      .leftJoin(recorder, eq(recorder.id, t.ingredientCrossContact.recordedBy))
      .where(eq(t.ingredientCrossContact.ingredientId, id))
      .orderBy(asc(t.ingredientCrossContact.allergen));
    return { ...row, history, usedIn, crossContact };
  });
}

/** Creates (id null) or updates an ingredient. A price change is kept in the price history. */
export function saveIngredient(db: Database, user: AuthUser, id: number | null, input: IngredientInput): Promise<Result<number>> {
  const error = validateIngredient(input);
  if (error) return Promise.resolve(fail(error));
  const values = {
    slug: input.slug,
    name: input.name.trim(),
    unit: input.unit,
    category: input.category.trim(),
    kcal: input.kcal,
    protein: input.protein,
    carbs: input.carbs,
    fat: input.fat,
    pieceWeight: input.pieceWeight,
    purchasePricePerKg: input.purchasePricePerKg,
    yieldFactor: input.yieldFactor,
    allergens: input.allergens ? ALLERGENS.filter((a) => input.allergens!.includes(a)) : null,
    amountBasis: input.amountBasis,
    standalone: input.standalone,
    dietTags: tags(input.dietTags),
    active: input.active,
  };
  return adminWrite(db, user, async (tx) => {
    if (id === null) {
      const [row] = await tx
        .insert(t.ingredients)
        .values({ ...values, priceUpdatedAt: values.purchasePricePerKg !== null ? new Date() : null })
        .returning({ id: t.ingredients.id });
      if (values.purchasePricePerKg !== null) {
        await tx.insert(t.ingredientPriceHistory).values({ ingredientId: row.id, oldPrice: null, newPrice: values.purchasePricePerKg, changedBy: user.userId });
      }
      return ok(row.id);
    }
    const [old] = await tx.select({ price: t.ingredients.purchasePricePerKg }).from(t.ingredients).where(eq(t.ingredients.id, id));
    if (!old) return fail("Nincs ilyen alapanyag.");
    const priceChanged = old.price !== values.purchasePricePerKg;
    await tx
      .update(t.ingredients)
      .set({ ...values, ...(priceChanged ? { priceUpdatedAt: new Date() } : {}) })
      .where(eq(t.ingredients.id, id));
    if (priceChanged) {
      await tx.insert(t.ingredientPriceHistory).values({ ingredientId: id, oldPrice: old.price, newPrice: values.purchasePricePerKg, changedBy: user.userId });
    }
    return ok(id);
  });
}

/* ================================================================ recipes */

export interface RecipeInput {
  name: string;
  slot: Slot;
  description: string;
  preparation: string;
  shelfLifeDays: number | null;
  storageNote: string;
  dietTags: string[];
  active: boolean;
}

function validateRecipe(input: RecipeInput): string | null {
  if (!input.name.trim()) return "Add meg a recept nevét.";
  if (!SLOTS.includes(input.slot)) return "Válassz étkezést.";
  if (input.shelfLifeDays !== null && (!Number.isInteger(input.shelfLifeDays) || input.shelfLifeDays < 0 || input.shelfLifeDays > 60))
    return "Az eltarthatóság 0 és 60 nap közötti egész szám legyen.";
  return null;
}

export function listRecipes(db: Database, user: AuthUser) {
  return adminRead(db, user, async (tx) => {
    const rows = await tx
      .select({ id: t.recipes.id, name: t.recipes.name, slot: t.recipes.slot, status: t.recipes.status, active: t.recipes.active })
      .from(t.recipes)
      .orderBy(asc(t.recipes.name));
    const items = await tx
      .select({ recipeId: t.recipeItems.recipeId, allergens: t.ingredients.allergens })
      .from(t.recipeItems)
      .innerJoin(t.ingredients, eq(t.ingredients.id, t.recipeItems.ingredientId));
    return rows.map((r) => {
      const mine = items.filter((i) => i.recipeId === r.id);
      return {
        ...r,
        itemCount: mine.length,
        allergens: ALLERGENS.filter((a) => mine.some((i) => i.allergens?.includes(a))),
        allergenDataMissing: mine.some((i) => i.allergens === null),
      };
    });
  });
}

export function getRecipe(db: Database, user: AuthUser, id: number) {
  return adminRead(db, user, async (tx) => {
    const [recipe] = await tx.select().from(t.recipes).where(eq(t.recipes.id, id));
    if (!recipe) return null;
    const items = await tx
      .select({
        id: t.recipeItems.id,
        ingredientId: t.ingredients.id,
        name: t.ingredients.name,
        unit: t.ingredients.unit,
        amount: t.recipeItems.amount,
        minAmount: t.recipeItems.minAmount,
        maxAmount: t.recipeItems.maxAmount,
        position: t.recipeItems.position,
        allergens: t.ingredients.allergens,
        kcal: t.ingredients.kcal,
        protein: t.ingredients.protein,
        carbs: t.ingredients.carbs,
        fat: t.ingredients.fat,
      })
      .from(t.recipeItems)
      .innerJoin(t.ingredients, eq(t.ingredients.id, t.recipeItems.ingredientId))
      .where(eq(t.recipeItems.recipeId, id))
      .orderBy(asc(t.recipeItems.position), asc(t.recipeItems.id));
    const recorder = alias(t.users, "recorder");
    const crossContact = await tx
      .select({
        id: t.recipeCrossContact.id,
        allergen: t.recipeCrossContact.allergen,
        risk: t.recipeCrossContact.risk,
        source: t.recipeCrossContact.source,
        reason: t.recipeCrossContact.reason,
        recordedAt: t.recipeCrossContact.recordedAt,
        recordedBy: sql<string | null>`${recorder.lastName} || ' ' || ${recorder.firstName}`,
      })
      .from(t.recipeCrossContact)
      .leftJoin(recorder, eq(recorder.id, t.recipeCrossContact.recordedBy))
      .where(eq(t.recipeCrossContact.recipeId, id))
      .orderBy(asc(t.recipeCrossContact.allergen));
    const preparer = alias(t.users, "preparer");
    const approver = alias(t.users, "approver");
    const assessments = await tx
      .select({
        id: t.severeAllergyAssessments.id,
        allergen: t.severeAllergyAssessments.allergen,
        hazards: t.severeAllergyAssessments.hazards,
        measures: t.severeAllergyAssessments.measures,
        residualRisk: t.severeAllergyAssessments.residualRisk,
        orderable: t.severeAllergyAssessments.orderable,
        documents: t.severeAllergyAssessments.documents,
        preparedById: t.severeAllergyAssessments.preparedBy,
        preparedBy: sql<string>`${preparer.lastName} || ' ' || ${preparer.firstName}`,
        preparedAt: t.severeAllergyAssessments.preparedAt,
        approvedBy: sql<string | null>`${approver.lastName} || ' ' || ${approver.firstName}`,
        approvedAt: t.severeAllergyAssessments.approvedAt,
        validUntil: t.severeAllergyAssessments.validUntil,
        revokedAt: t.severeAllergyAssessments.revokedAt,
        revokeReason: t.severeAllergyAssessments.revokeReason,
      })
      .from(t.severeAllergyAssessments)
      .innerJoin(preparer, eq(preparer.id, t.severeAllergyAssessments.preparedBy))
      .leftJoin(approver, eq(approver.id, t.severeAllergyAssessments.approvedBy))
      .where(eq(t.severeAllergyAssessments.recipeId, id))
      .orderBy(sql`${t.severeAllergyAssessments.id} desc`);
    const catalogs = await tx
      .select({ id: t.catalogs.id, name: t.catalogs.name, kind: t.catalogs.kind, price: t.catalogRecipes.price })
      .from(t.catalogRecipes)
      .innerJoin(t.catalogs, eq(t.catalogs.id, t.catalogRecipes.catalogId))
      .where(eq(t.catalogRecipes.recipeId, id));
    const allergens = ALLERGENS.filter((a) => items.some((i) => i.allergens?.includes(a)));
    const totals = items.reduce(
      (s, i) => {
        const f = i.amount / 100;
        return { kcal: s.kcal + i.kcal * f, protein: s.protein + i.protein * f, carbs: s.carbs + i.carbs * f, fat: s.fat + i.fat * f };
      },
      { kcal: 0, protein: 0, carbs: 0, fat: 0 },
    );
    // What the ingredients' own entries add (0014): every meal with this recipe inherits them.
    const inherited = items.length
      ? await tx
          .select({ allergen: t.ingredientCrossContact.allergen, ingredient: t.ingredients.name })
          .from(t.ingredientCrossContact)
          .innerJoin(t.ingredients, eq(t.ingredients.id, t.ingredientCrossContact.ingredientId))
          .where(and(inArray(t.ingredientCrossContact.ingredientId, items.map((i) => i.ingredientId)), eq(t.ingredientCrossContact.risk, "nyomokban")))
          .orderBy(asc(t.ingredientCrossContact.allergen), asc(t.ingredients.name))
      : [];
    const inheritedTraces = inherited.filter((x) => !allergens.includes(x.allergen));
    return { recipe, items, crossContact, inheritedTraces, assessments, catalogs, allergens, allergenDataMissing: items.some((i) => i.allergens === null), totals };
  });
}

export function saveRecipe(db: Database, user: AuthUser, id: number | null, input: RecipeInput): Promise<Result<number>> {
  const error = validateRecipe(input);
  if (error) return Promise.resolve(fail(error));
  const values = {
    name: input.name.trim(),
    slot: input.slot,
    description: input.description.trim(),
    preparation: input.preparation.trim(),
    shelfLifeDays: input.shelfLifeDays,
    storageNote: input.storageNote.trim(),
    dietTags: tags(input.dietTags),
    active: input.active,
  };
  return adminWrite(db, user, async (tx) => {
    if (id === null) {
      const [row] = await tx.insert(t.recipes).values(values).returning({ id: t.recipes.id });
      return ok(row.id);
    }
    const rows = await tx.update(t.recipes).set(values).where(eq(t.recipes.id, id)).returning({ id: t.recipes.id });
    return rows.length ? ok(id) : fail("Nincs ilyen recept.");
  });
}

export interface RecipeItemInput {
  ingredientId: number;
  amount: number;
  minAmount: number | null;
  maxAmount: number | null;
}

function validateItem(i: RecipeItemInput): string | null {
  if (!num(i.amount) || i.amount <= 0 || i.amount > 2000) return "Az alapmennyiség 0 és 2000 közötti szám legyen.";
  if (i.minAmount !== null && (!num(i.minAmount) || i.minAmount <= 0 || i.minAmount > i.amount)) return "A minimum legyen pozitív, és legfeljebb az alapmennyiség.";
  if (i.maxAmount !== null && (!num(i.maxAmount) || i.maxAmount < i.amount || i.maxAmount > 3000)) return "A maximum legalább az alapmennyiség legyen (legfeljebb 3000).";
  return null;
}

export function addRecipeItem(db: Database, user: AuthUser, recipeId: number, input: RecipeItemInput): Promise<Result<number>> {
  const error = validateItem(input);
  if (error) return Promise.resolve(fail(error));
  return adminWrite(db, user, async (tx) => {
    const [{ next }] = await tx
      .select({ next: sql<number>`coalesce(max(${t.recipeItems.position}), -1) + 1` })
      .from(t.recipeItems)
      .where(eq(t.recipeItems.recipeId, recipeId));
    const [row] = await tx
      .insert(t.recipeItems)
      .values({ recipeId, ingredientId: input.ingredientId, amount: input.amount, minAmount: input.minAmount, maxAmount: input.maxAmount, position: Number(next) })
      .returning({ id: t.recipeItems.id });
    await touchRecipe(tx, recipeId);
    return ok(row.id);
  });
}

export function updateRecipeItem(db: Database, user: AuthUser, itemId: number, input: Omit<RecipeItemInput, "ingredientId">): Promise<Result<number>> {
  const error = validateItem({ ...input, ingredientId: 0 });
  if (error) return Promise.resolve(fail(error));
  return adminWrite(db, user, async (tx) => {
    const [row] = await tx
      .update(t.recipeItems)
      .set({ amount: input.amount, minAmount: input.minAmount, maxAmount: input.maxAmount })
      .where(eq(t.recipeItems.id, itemId))
      .returning({ recipeId: t.recipeItems.recipeId });
    if (!row) return fail("Nincs ilyen összetevő.");
    await touchRecipe(tx, row.recipeId);
    return ok(row.recipeId);
  });
}

export function removeRecipeItem(db: Database, user: AuthUser, itemId: number): Promise<Result<number>> {
  return adminWrite(db, user, async (tx) => {
    const [row] = await tx.delete(t.recipeItems).where(eq(t.recipeItems.id, itemId)).returning({ recipeId: t.recipeItems.recipeId });
    if (!row) return fail("Nincs ilyen összetevő.");
    await touchRecipe(tx, row.recipeId);
    return ok(row.recipeId);
  });
}

const touchRecipe = (tx: Tx, id: number) =>
  tx.update(t.recipes).set({ updatedAt: new Date() }).where(eq(t.recipes.id, id));

/** Draft → approved (the database checks the allergen data), approved → archived, or back to draft. */
export function setRecipeStatus(db: Database, user: AuthUser, id: number, status: "piszkozat" | "jovahagyva" | "archivalt"): Promise<Result<number>> {
  if (!["piszkozat", "jovahagyva", "archivalt"].includes(status)) return Promise.resolve(fail("Ismeretlen állapot."));
  return adminWrite(db, user, async (tx) => {
    const rows = await tx
      .update(t.recipes)
      .set({ status, ...(status !== "jovahagyva" ? { approvedAt: null, approvedBy: null } : {}) })
      .where(eq(t.recipes.id, id))
      .returning({ id: t.recipes.id });
    return rows.length ? ok(id) : fail("Nincs ilyen recept.");
  });
}

/* ============================================ cross-contact and assessments */

export interface CrossContactInput {
  allergen: Allergen;
  risk: "nyomokban" | "nem_azonositott";
  source: "alapanyag_dokumentacio" | "konyhai_folyamat";
  reason: string;
}

const crossContactError = (input: CrossContactInput) =>
  !isAllergen(input.allergen)
    ? "Válassz allergént."
    : !["nyomokban", "nem_azonositott"].includes(input.risk)
      ? "Válaszd ki a kockázatot."
      : !["alapanyag_dokumentacio", "konyhai_folyamat"].includes(input.source)
        ? "Válaszd ki a forrást."
        : input.reason.trim().length < 5
          ? "Írj rövid indoklást (legalább 5 karakter)."
          : null;

/** Records (or replaces) the cross-contact entry of one recipe and allergen. */
export function saveCrossContact(db: Database, user: AuthUser, recipeId: number, input: CrossContactInput): Promise<Result<number>> {
  const error = crossContactError(input);
  if (error) return Promise.resolve(fail(error));
  const values = { risk: input.risk, source: input.source, reason: input.reason.trim(), recordedBy: user.userId, recordedAt: new Date() };
  return adminWrite(db, user, async (tx) => {
    const [row] = await tx
      .insert(t.recipeCrossContact)
      .values({ recipeId, allergen: input.allergen, ...values })
      .onConflictDoUpdate({ target: [t.recipeCrossContact.recipeId, t.recipeCrossContact.allergen], set: values })
      .returning({ id: t.recipeCrossContact.id });
    return ok(row.id);
  });
}

/**
 * Records (or replaces) an ingredient's own cross-contact entry (e.g. the supplier's "may contain"). Every
 * meal using the ingredient inherits it – recipe-linked or not –, and the database revokes the severe-allergy
 * assessments of the recipes using it for that allergen (0014).
 */
export function saveIngredientCrossContact(db: Database, user: AuthUser, ingredientId: number, input: CrossContactInput): Promise<Result<number>> {
  const error = crossContactError(input);
  if (error) return Promise.resolve(fail(error));
  const values = { risk: input.risk, source: input.source, reason: input.reason.trim(), recordedBy: user.userId, recordedAt: new Date() };
  return adminWrite(db, user, async (tx) => {
    const [ing] = await tx.select({ id: t.ingredients.id }).from(t.ingredients).where(eq(t.ingredients.id, ingredientId));
    if (!ing) return fail("Nincs ilyen alapanyag.");
    const [row] = await tx
      .insert(t.ingredientCrossContact)
      .values({ ingredientId, allergen: input.allergen, ...values })
      .onConflictDoUpdate({ target: [t.ingredientCrossContact.ingredientId, t.ingredientCrossContact.allergen], set: values })
      .returning({ id: t.ingredientCrossContact.id });
    return ok(row.id);
  });
}

export function deleteIngredientCrossContact(db: Database, user: AuthUser, id: number): Promise<Result<number>> {
  return adminWrite(db, user, async (tx) => {
    const [row] = await tx
      .delete(t.ingredientCrossContact)
      .where(eq(t.ingredientCrossContact.id, id))
      .returning({ ingredientId: t.ingredientCrossContact.ingredientId });
    return row ? ok(row.ingredientId) : fail("Nincs ilyen bejegyzés.");
  });
}

export function deleteCrossContact(db: Database, user: AuthUser, id: number): Promise<Result<number>> {
  return adminWrite(db, user, async (tx) => {
    const [row] = await tx.delete(t.recipeCrossContact).where(eq(t.recipeCrossContact.id, id)).returning({ recipeId: t.recipeCrossContact.recipeId });
    return row ? ok(row.recipeId) : fail("Nincs ilyen bejegyzés.");
  });
}

export interface AssessmentInput {
  allergen: Allergen;
  hazards: string;
  measures: string;
  residualRisk: string;
  documents: { name: string; ref: string }[];
}

/** A new assessment, prepared by the signed-in admin. It is not orderable until a different admin approves it. */
export function createAssessment(db: Database, user: AuthUser, recipeId: number, input: AssessmentInput): Promise<Result<number>> {
  if (!isAllergen(input.allergen)) return Promise.resolve(fail("Válassz allergént."));
  for (const [label, v] of [["Veszélyforrások", input.hazards], ["Intézkedések", input.measures], ["Fennmaradó kockázat", input.residualRisk]] as const) {
    if (v.trim().length < 10) return Promise.resolve(fail(`${label}: írd le részletesen (legalább 10 karakter).`));
  }
  return adminWrite(db, user, async (tx) => {
    const [recipe] = await tx.select({ id: t.recipes.id }).from(t.recipes).where(eq(t.recipes.id, recipeId));
    if (!recipe) return fail("Nincs ilyen recept.");
    const [row] = await tx
      .insert(t.severeAllergyAssessments)
      .values({
        recipeId,
        allergen: input.allergen,
        hazards: input.hazards.trim(),
        measures: input.measures.trim(),
        residualRisk: input.residualRisk.trim(),
        documents: input.documents.filter((d) => d.name.trim()).slice(0, 20),
        orderable: false,
        preparedBy: user.userId,
      })
      .returning({ id: t.severeAllergyAssessments.id });
    return ok(row.id);
  });
}

/** The second pair of eyes: another admin approves, with a review date, and decides whether it is orderable. */
export function approveAssessment(
  db: Database,
  user: AuthUser,
  id: number,
  input: { orderable: boolean; validUntil: string },
  today = new Date().toISOString().slice(0, 10),
): Promise<Result<number>> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.validUntil) || input.validUntil <= today) return Promise.resolve(fail("A felülvizsgálati határidő jövőbeli dátum legyen."));
  const max = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
  if (input.validUntil > max) return Promise.resolve(fail("Az értékelés legfeljebb 12 hónapig lehet érvényes."));
  return adminWrite(db, user, async (tx) => {
    const [a] = await tx.select().from(t.severeAllergyAssessments).where(eq(t.severeAllergyAssessments.id, id));
    if (!a) return fail("Nincs ilyen értékelés.");
    if (a.revokedAt) return fail("Visszavont értékelés nem hagyható jóvá; készíts újat.");
    if (a.approvedBy) return fail("Ezt az értékelést már jóváhagyták.");
    if (a.preparedBy === user.userId) return fail("A kockázatértékelést nem hagyhatja jóvá az, aki készítette (négy szem elve).");
    await tx
      .update(t.severeAllergyAssessments)
      .set({ approvedBy: user.userId, approvedAt: new Date(), validUntil: input.validUntil, orderable: input.orderable })
      .where(eq(t.severeAllergyAssessments.id, id));
    return ok(a.recipeId);
  });
}

export function revokeAssessment(db: Database, user: AuthUser, id: number, reason: string): Promise<Result<number>> {
  if (reason.trim().length < 5) return Promise.resolve(fail("Add meg a visszavonás okát."));
  return adminWrite(db, user, async (tx) => {
    const [row] = await tx
      .update(t.severeAllergyAssessments)
      .set({ revokedAt: new Date(), revokeReason: reason.trim(), orderable: false })
      .where(and(eq(t.severeAllergyAssessments.id, id), sql`${t.severeAllergyAssessments.revokedAt} is null`))
      .returning({ recipeId: t.severeAllergyAssessments.recipeId });
    return row ? ok(row.recipeId) : fail("Az értékelés nem létezik, vagy már visszavonták.");
  });
}

/* =============================================================== catalogs */

export function listCatalogs(db: Database, user: AuthUser) {
  return adminRead(db, user, async (tx) => {
    const rows = await tx.select().from(t.catalogs).orderBy(asc(t.catalogs.id));
    const counts = await tx
      .select({ catalogId: t.catalogRecipes.catalogId, n: sql<number>`count(*)::int` })
      .from(t.catalogRecipes)
      .groupBy(t.catalogRecipes.catalogId);
    const trainers = await tx
      .select({ catalogId: t.trainerCatalogs.catalogId, n: sql<number>`count(*)::int` })
      .from(t.trainerCatalogs)
      .groupBy(t.trainerCatalogs.catalogId);
    return rows.map((c) => ({
      ...c,
      recipeCount: counts.find((x) => x.catalogId === c.id)?.n ?? 0,
      trainerCount: trainers.find((x) => x.catalogId === c.id)?.n ?? 0,
    }));
  });
}

export function getCatalog(db: Database, user: AuthUser, id: number) {
  return adminRead(db, user, async (tx) => {
    const [catalog] = await tx.select().from(t.catalogs).where(eq(t.catalogs.id, id));
    if (!catalog) return null;
    const recipes = await tx
      .select({ recipeId: t.recipes.id, name: t.recipes.name, slot: t.recipes.slot, status: t.recipes.status, active: t.recipes.active, price: t.catalogRecipes.price })
      .from(t.catalogRecipes)
      .innerJoin(t.recipes, eq(t.recipes.id, t.catalogRecipes.recipeId))
      .where(eq(t.catalogRecipes.catalogId, id))
      .orderBy(asc(t.catalogRecipes.position), asc(t.recipes.name));
    const ingredients = await tx
      .select({ ingredientId: t.ingredients.id, name: t.ingredients.name, unit: t.ingredients.unit, minAmount: t.catalogIngredients.minAmount, maxAmount: t.catalogIngredients.maxAmount })
      .from(t.catalogIngredients)
      .innerJoin(t.ingredients, eq(t.ingredients.id, t.catalogIngredients.ingredientId))
      .where(eq(t.catalogIngredients.catalogId, id))
      .orderBy(asc(t.ingredients.name));
    const trainers = await tx
      .select({ trainerId: t.trainers.id, name: t.trainers.displayName })
      .from(t.trainerCatalogs)
      .innerJoin(t.trainers, eq(t.trainers.id, t.trainerCatalogs.trainerId))
      .where(eq(t.trainerCatalogs.catalogId, id))
      .orderBy(asc(t.trainers.displayName));
    const approvable = await tx
      .select({ id: t.recipes.id, name: t.recipes.name })
      .from(t.recipes)
      .where(and(eq(t.recipes.status, "jovahagyva"), eq(t.recipes.active, true)))
      .orderBy(asc(t.recipes.name));
    const standalone = await tx
      .select({ id: t.ingredients.id, name: t.ingredients.name, unit: t.ingredients.unit })
      .from(t.ingredients)
      .where(and(eq(t.ingredients.standalone, true), eq(t.ingredients.active, true), sql`${t.ingredients.allergens} is not null`))
      .orderBy(asc(t.ingredients.name));
    const allTrainers = await tx.select({ id: t.trainers.id, name: t.trainers.displayName }).from(t.trainers).where(eq(t.trainers.active, true)).orderBy(asc(t.trainers.displayName));
    return {
      catalog,
      recipes,
      ingredients,
      trainers,
      options: {
        recipes: approvable.filter((r) => !recipes.some((x) => x.recipeId === r.id)),
        ingredients: standalone.filter((i) => !ingredients.some((x) => x.ingredientId === i.id)),
        trainers: allTrainers.filter((tr) => !trainers.some((x) => x.trainerId === tr.id)),
      },
    };
  });
}

export function saveCatalog(
  db: Database,
  user: AuthUser,
  id: number | null,
  input: { name: string; description: string; active: boolean },
): Promise<Result<number>> {
  if (!input.name.trim()) return Promise.resolve(fail("Add meg a kínálat nevét."));
  const values = { name: input.name.trim(), description: input.description.trim(), active: input.active };
  return adminWrite(db, user, async (tx) => {
    if (id === null) {
      // New catalogs are general ones; the AI and menu catalogs already exist (one each).
      const [row] = await tx.insert(t.catalogs).values({ ...values, kind: "altalanos" }).returning({ id: t.catalogs.id });
      return ok(row.id);
    }
    const rows = await tx.update(t.catalogs).set(values).where(eq(t.catalogs.id, id)).returning({ id: t.catalogs.id });
    return rows.length ? ok(id) : fail("Nincs ilyen kínálat.");
  });
}

const validPrice = (price: number | null) => price === null || (Number.isInteger(price) && price > 0 && price <= 50_000);

export function addCatalogRecipe(db: Database, user: AuthUser, catalogId: number, recipeId: number, price: number | null): Promise<Result<number>> {
  if (!validPrice(price)) return Promise.resolve(fail("Az ár 1 és 50 000 Ft közötti egész szám legyen, vagy maradjon üresen."));
  return adminWrite(db, user, async (tx) => {
    const [recipe] = await tx.select({ status: t.recipes.status }).from(t.recipes).where(eq(t.recipes.id, recipeId));
    if (!recipe) return fail("Nincs ilyen recept.");
    if (recipe.status !== "jovahagyva") return fail("Kínálatba csak jóváhagyott recept kerülhet.");
    const [{ next }] = await tx
      .select({ next: sql<number>`coalesce(max(${t.catalogRecipes.position}), -1) + 1` })
      .from(t.catalogRecipes)
      .where(eq(t.catalogRecipes.catalogId, catalogId));
    await tx.insert(t.catalogRecipes).values({ catalogId, recipeId, price, position: Number(next) });
    return ok(catalogId);
  });
}

export function setCatalogRecipePrice(db: Database, user: AuthUser, catalogId: number, recipeId: number, price: number | null): Promise<Result<number>> {
  if (!validPrice(price)) return Promise.resolve(fail("Az ár 1 és 50 000 Ft közötti egész szám legyen, vagy maradjon üresen."));
  return adminWrite(db, user, async (tx) => {
    const rows = await tx
      .update(t.catalogRecipes)
      .set({ price })
      .where(and(eq(t.catalogRecipes.catalogId, catalogId), eq(t.catalogRecipes.recipeId, recipeId)))
      .returning({ c: t.catalogRecipes.catalogId });
    return rows.length ? ok(catalogId) : fail("A recept nincs ebben a kínálatban.");
  });
}

export function removeCatalogRecipe(db: Database, user: AuthUser, catalogId: number, recipeId: number): Promise<Result<number>> {
  return adminWrite(db, user, async (tx) => {
    await tx.delete(t.catalogRecipes).where(and(eq(t.catalogRecipes.catalogId, catalogId), eq(t.catalogRecipes.recipeId, recipeId)));
    return ok(catalogId);
  });
}

export function addCatalogIngredient(
  db: Database,
  user: AuthUser,
  catalogId: number,
  input: { ingredientId: number; minAmount: number; maxAmount: number },
): Promise<Result<number>> {
  if (!num(input.minAmount) || !num(input.maxAmount) || input.minAmount <= 0 || input.minAmount > input.maxAmount || input.maxAmount > 2000)
    return Promise.resolve(fail("A tartomány hibás: 0 < minimum ≤ maximum ≤ 2000."));
  return adminWrite(db, user, async (tx) => {
    const [ing] = await tx.select({ standalone: t.ingredients.standalone, allergens: t.ingredients.allergens }).from(t.ingredients).where(eq(t.ingredients.id, input.ingredientId));
    if (!ing) return fail("Nincs ilyen alapanyag.");
    if (!ing.standalone) return fail("Csak önállóan használható alapanyag kerülhet a kínálatba.");
    if (ing.allergens === null) return fail("Előbb töltsd ki az alapanyag allergénadatait.");
    await tx.insert(t.catalogIngredients).values({ catalogId, ...input });
    return ok(catalogId);
  });
}

export function removeCatalogIngredient(db: Database, user: AuthUser, catalogId: number, ingredientId: number): Promise<Result<number>> {
  return adminWrite(db, user, async (tx) => {
    await tx.delete(t.catalogIngredients).where(and(eq(t.catalogIngredients.catalogId, catalogId), eq(t.catalogIngredients.ingredientId, ingredientId)));
    return ok(catalogId);
  });
}

/** Trainers compose diets only from the general catalogs assigned to them (the AI and menu catalogs are not assigned). */
export function assignCatalogToTrainer(db: Database, user: AuthUser, catalogId: number, trainerId: number): Promise<Result<number>> {
  return adminWrite(db, user, async (tx) => {
    const [c] = await tx.select({ kind: t.catalogs.kind }).from(t.catalogs).where(eq(t.catalogs.id, catalogId));
    if (!c) return fail("Nincs ilyen kínálat.");
    if (c.kind !== "altalanos") return fail("Edzőhöz csak általános kínálat rendelhető.");
    await tx.insert(t.trainerCatalogs).values({ catalogId, trainerId, assignedBy: user.userId });
    return ok(catalogId);
  });
}

export function unassignCatalogFromTrainer(db: Database, user: AuthUser, catalogId: number, trainerId: number): Promise<Result<number>> {
  return adminWrite(db, user, async (tx) => {
    await tx.delete(t.trainerCatalogs).where(and(eq(t.trainerCatalogs.catalogId, catalogId), eq(t.trainerCatalogs.trainerId, trainerId)));
    return ok(catalogId);
  });
}

/* ============================================================== overview */

export type AdminOverview = {
  ingredients: number;
  ingredientsWithoutAllergens: number;
  ingredientsWithoutPrice: number;
  recipesApproved: number;
  recipesDraft: number;
  assessmentsPending: number;
  trainers: number;
  customers: number;
  menuRecipes: number;
  activeRiskNotice: number;
  ordersNew: number;
  ordersActive: number;
  ordersWithConflict: number;
  refundsPending: number;
};

/** Every figure of the overview in one query (one database round trip instead of fourteen). */
export function adminOverview(db: Database, user: AuthUser): Promise<AdminOverview> {
  return adminRead(db, user, async (tx) => {
    const [row] = (
      await tx.execute(sql`select
        (select count(*) from ingredients where active)::int as "ingredients",
        (select count(*) from ingredients where active and allergens is null)::int as "ingredientsWithoutAllergens",
        (select count(*) from ingredients where active and purchase_price_per_kg is null)::int as "ingredientsWithoutPrice",
        (select count(*) from recipes where status = 'jovahagyva')::int as "recipesApproved",
        (select count(*) from recipes where status = 'piszkozat')::int as "recipesDraft",
        (select count(*) from severe_allergy_assessments where approved_by is null and revoked_at is null)::int as "assessmentsPending",
        (select count(*) from trainers where active)::int as "trainers",
        (select count(*) from customers)::int as "customers",
        (select count(*) from catalog_recipes cr join catalogs c on c.id = cr.catalog_id where c.kind = 'etlap' and c.active)::int as "menuRecipes",
        (select count(*) from risk_notices where active)::int as "activeRiskNotice",
        (select count(*) from orders where status = 'leadva')::int as "ordersNew",
        (select count(*) from orders where status::text not in ('teljesitve', 'lemondva'))::int as "ordersActive",
        (select count(*) from orders o where o.status::text not in ('teljesitve', 'lemondva')
           and exists (select 1 from order_items oi where oi.order_id = o.id and oi.status::text in ('allergia_utkozes', 'recept_visszavonva')))::int as "ordersWithConflict",
        (select count(*) from orders where payment_status = 'visszateritesre_var')::int as "refundsPending"`)
    ).rows as AdminOverview[];
    return row;
  });
}

/** Options for selects. */
export function ingredientOptions(db: Database, user: AuthUser, excludeIds: number[] = []) {
  return adminRead(db, user, (tx) =>
    tx
      .select({ id: t.ingredients.id, name: t.ingredients.name, unit: t.ingredients.unit, allergensFilled: sql<boolean>`${t.ingredients.allergens} is not null` })
      .from(t.ingredients)
      .where(excludeIds.length ? and(eq(t.ingredients.active, true), sql`${t.ingredients.id} not in ${excludeIds}`) : eq(t.ingredients.active, true))
      .orderBy(asc(t.ingredients.name)),
  );
}

// Re-exported for the screens.
export { ALLERGENS, SLOTS };
