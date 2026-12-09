import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { withContext, type DbContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { createAdmin } from "@/server/db/admin";
import { authenticate, contextOf, createSession, registerCustomer, resolveSession, type AuthUser } from "@/server/auth/core";
import { hashPassword } from "@/server/auth/password";

/*
 * Stage 4a: the database itself enforces the catalog, allergen, consent, coupon and diet
 * rules (drizzle/0003_kinalat_jogosultsagok.sql). Everything here is raw SQL in a user's
 * context – no application code in between – so each test shows the database refusing.
 *
 * Cast: trainer T1 (guests A and C), trainer T2 (nobody), guest B (no trainer), admin,
 * kitchen user K. Recipes: R1 chicken + rice (on the menu and in T1's catalog), R2 chicken
 * + sour cream (milk; T1's catalog only), R3 a draft.
 */

let conn: Connection;
const PASSWORD = "biztonsagos-jelszo-1";
const u = {} as Record<"A" | "B" | "C" | "T1" | "T2" | "ADMIN", AuthUser>;
const id = {} as Record<
  "csirke" | "rizs" | "tejfol" | "ismeretlen" | "R1" | "R2" | "R3" | "R1csirke" | "R1rizs" | "R2csirke" | "R2tejfol" | "K" | "etlap" | "alap" | "pricing" | "notice" | "oldNotice",
  number
>;

/** Raw SQL in a context; surfaces the database's own error message. */
const raw = (ctx: DbContext, query: SQL) =>
  withContext(conn.db, ctx, async (tx) => (await tx.execute(query)).rows as Record<string, unknown>[]).catch(unwrap);
function unwrap(e: unknown): never {
  throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e instanceof Error ? e.message : e));
}
const SYS: DbContext = { role: "system" };
const ctx = (user: AuthUser) => contextOf(user);
const one = async (ctx: DbContext, q: SQL) => Number((await raw(ctx, q))[0].id);

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}

async function makeTrainer(email: string, code: string) {
  const hash = await hashPassword(PASSWORD);
  const userId = await one(SYS, sql`insert into users (email, password_hash, role, last_name, first_name) values (${email}, ${hash}, 'edzo', 'Edző', ${code}) returning id`);
  const trainerId = await one(SYS, sql`insert into trainers (user_id, display_name) values (${userId}, ${code}) returning id`);
  await raw(SYS, sql`insert into trainer_codes (code, trainer_id) values (${code}, ${trainerId})`);
}

const register = async (email: string, firstName: string, trainerCode = "") => {
  const r = await registerCustomer(conn.db, {
    lastName: "Teszt", firstName, email, phone: "+36 30 111 2222", password: PASSWORD, passwordConfirm: PASSWORD,
    trainerCode, acceptTerms: true, acceptHealthData: true,
  });
  expect(r.ok).toBe(true);
};

/** A trainer's diet for a guest, with one meal, in one transaction. */
function trainerMeal(
  trainer: AuthUser,
  customerId: number,
  meal: { kind?: "recept" | "osszeallitott"; recipeId: number | null; factor?: number; items: { ingredientId: number; amount: number; recipeItemId?: number }[] },
  status = "piszkozat",
) {
  return withContext(conn.db, ctx(trainer), async (tx) => {
    const [diet] = (
      await tx.execute(sql`insert into diets (customer_id, trainer_id, title, valid_from, valid_to, status, source)
        values (${customerId}, ${trainer.trainerId}, 'Edzői terv', '2027-01-04', '2027-01-31', ${status}, 'edzo') returning id`)
    ).rows as { id: number }[];
    const [m] = (
      await tx.execute(sql`insert into diet_meals (diet_id, day, slot, name, recipe_id, kind, portion_factor)
        values (${diet.id}, 'hetfo', 'ebed', 'Ebéd', ${meal.recipeId}, ${meal.kind ?? "recept"}, ${meal.factor ?? 1}) returning id`)
    ).rows as { id: number }[];
    for (const it of meal.items) {
      await tx.execute(sql`insert into diet_meal_items (meal_id, ingredient_id, amount, recipe_item_id)
        values (${m.id}, ${it.ingredientId}, ${it.amount}, ${it.recipeItemId ?? null})`);
    }
    return { dietId: Number(diet.id), mealId: Number(m.id) };
  }).catch(unwrap);
}

const r1Items = (csirke = 150, rizs = 100) => [
  { ingredientId: id.csirke, amount: csirke, recipeItemId: id.R1csirke },
  { ingredientId: id.rizs, amount: rizs, recipeItemId: id.R1rizs },
];

let orderSeq = 0;
/** An order placed (by the admin, for the guest) with the given acknowledgement and coupon. */
const placeOrder = (customerId: number, ackId: number | null, couponId: number | null = null) =>
  one(
    { role: "admin", userId: u.ADMIN.userId },
    sql`insert into orders (number, customer_id, mode, time_slot_id, time_slot_label, frequency, packaging, first_date, last_date,
      meal_count, meals_subtotal, packaging_total, drop_count, delivery_total, discount_total, total, pricing_settings_id,
      risk_acknowledgement_id, coupon_rule_id)
    values (${`AF-4A-${++orderSeq}`}, ${customerId}, 'kiszallitas', 'reggel-6-8', '6:00 – 8:00', 'naponta', 'komposztalhato',
      '2030-01-07', '2030-01-07', 1, 3490, 0, 1, 990, 0, 4480, ${id.pricing}, ${ackId}, ${couponId}) returning id`,
  );
const acknowledge = (user: AuthUser, severe = false, noticeId = id.notice) =>
  one(ctx(user), sql`insert into risk_acknowledgements (customer_id, notice_id, severe) values (${user.customerId}, ${noticeId}, ${severe}) returning id`);
const addItem = (orderId: number, source: "terv" | "etlap", recipeId: number | null, snapshot: unknown[] = []) =>
  raw(
    { role: "admin", userId: u.ADMIN.userId },
    sql`insert into order_items (order_id, date, slot, meal_name, items_snapshot, unit_price, source, recipe_id)
      values (${orderId}, '2030-01-07', 'ebed', 'Ebéd', ${JSON.stringify(snapshot)}::jsonb, 3490, ${source}, ${recipeId}) returning id, status`,
  );

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await makeTrainer("t1@pelda.hu", "ELSO-24");
  await makeTrainer("t2@pelda.hu", "MASODIK-24");
  await register("a@pelda.hu", "Anna", "ELSO-24");
  await register("b@pelda.hu", "Béla");
  await register("c@pelda.hu", "Cili", "ELSO-24");
  await createAdmin(conn.db, { email: "admin@pelda.hu", lastName: "Admin", firstName: "Anikó", password: PASSWORD });
  for (const k of ["A", "B", "C", "T1", "T2", "ADMIN"] as const) u[k] = await login(`${k.toLowerCase()}@pelda.hu`);

  id.K = await one(SYS, sql`insert into users (email, password_hash, role, last_name, first_name) values ('k@pelda.hu', 'x', 'konyha', 'Konyha', 'Vezető') returning id`);
  const ing = (slug: string, allergens: string | null, standalone: boolean) =>
    one(SYS, sql`insert into ingredients (slug, name, kcal, protein, carbs, fat, allergens, standalone)
      values (${slug}, ${slug}, 100, 10, 10, 1, ${allergens}::allergen[], ${standalone}) returning id`);
  id.csirke = await ing("t_csirke", "{}", true);
  id.rizs = await ing("t_rizs", "{}", true);
  id.tejfol = await ing("t_tejfol", "{tej}", false);
  id.ismeretlen = await ing("t_ismeretlen", null, true);

  const recipe = (name: string) => one(SYS, sql`insert into recipes (name, slot) values (${name}, 'ebed') returning id`);
  const item = (rid: number, iid: number, amount: number, min: number | null, max: number | null) =>
    one(SYS, sql`insert into recipe_items (recipe_id, ingredient_id, amount, min_amount, max_amount) values (${rid}, ${iid}, ${amount}, ${min}, ${max}) returning id`);
  id.R1 = await recipe("Csirke rizzsel");
  id.R1csirke = await item(id.R1, id.csirke, 150, 120, 180);
  id.R1rizs = await item(id.R1, id.rizs, 100, 80, 150);
  id.R2 = await recipe("Tejfölös csirke");
  id.R2csirke = await item(id.R2, id.csirke, 150, null, null);
  id.R2tejfol = await item(id.R2, id.tejfol, 30, null, null);
  id.R3 = await recipe("Piszkozat");
  await item(id.R3, id.csirke, 150, null, null);
  await raw({ role: "admin", userId: u.ADMIN.userId }, sql`update recipes set status = 'jovahagyva' where id in (${id.R1}, ${id.R2})`);

  id.alap = await one(SYS, sql`select id from catalogs where kind = 'altalanos'`);
  id.etlap = await one(SYS, sql`select id from catalogs where kind = 'etlap'`);
  await raw(SYS, sql`insert into catalog_recipes (catalog_id, recipe_id) values (${id.alap}, ${id.R1}), (${id.alap}, ${id.R2}), (${id.etlap}, ${id.R1})`);
  await raw(SYS, sql`insert into catalog_ingredients (catalog_id, ingredient_id, min_amount, max_amount) values (${id.alap}, ${id.csirke}, 100, 250), (${id.alap}, ${id.rizs}, 50, 200)`);
  await raw(SYS, sql`insert into trainer_catalogs (trainer_id, catalog_id) values (${u.T1.trainerId}, ${id.alap})`);

  id.pricing = await one(SYS, sql`select id from pricing_settings limit 1`);
  id.oldNotice = await one(SYS, sql`insert into risk_notices (version, text, severe_text) values ('teszt-0', 'régi', 'régi') returning id`);
  id.notice = await one(SYS, sql`insert into risk_notices (version, text, severe_text, active, published_at) values ('teszt-1', 'Tájékoztató (teszt)', 'Súlyos (teszt)', true, now()) returning id`);
}, 60_000);

afterAll(async () => {
  await conn.close();
});

describe("restaurants, roles and registration", () => {
  it("has AGORA as restaurant 1 and the three default catalogs", async () => {
    expect(await raw(SYS, sql`select id, name from restaurants`)).toEqual([{ id: 1, name: "AGORA Étterem és Kávézó" }]);
    expect((await raw(SYS, sql`select kind from catalogs order by id`)).map((r) => r.kind)).toEqual(["altalanos", "mi", "etlap"]);
    await expect(raw(SYS, sql`insert into catalogs (kind, name) values ('etlap', 'Második étlap')`)).rejects.toThrow(/catalogs_special_uq/);
  });

  it("records the guest's path and the consents given at registration", async () => {
    const rows = await raw(SYS, sql`select c.path, u.email from customers c join users u on u.id = c.user_id order by u.email`);
    expect(rows).toEqual([
      { path: "edzoi", email: "a@pelda.hu" },
      { path: null, email: "b@pelda.hu" },
      { path: "edzoi", email: "c@pelda.hu" },
    ]);
    const kinds = await raw(ctx(u.A), sql`select kind, version from consents order by kind`);
    expect(kinds).toEqual([
      { kind: "aszf", version: "2026-12" },
      { kind: "adatkezeles", version: "2026-12" },
      { kind: "egeszsegugyi", version: "2026-12" },
    ]);
  });

  it("gives the kitchen role no table at all, only its read functions (fails closed)", async () => {
    const kitchen = contextOf({ ...u.ADMIN, userId: id.K, role: "konyha" });
    expect(kitchen).toEqual({ role: "konyha", userId: id.K });
    for (const table of ["orders", "order_items", "users", "customers", "customer_allergies", "ingredients", "recipes", "audit_log"]) {
      await expect(raw(kitchen, sql.raw(`select 1 from ${table} limit 1`))).rejects.toThrow(/permission denied/);
    }
    await expect(raw(kitchen, sql`update orders set status = 'lemondva'`)).rejects.toThrow(/permission denied/);
    expect(await raw(kitchen, sql`select * from kitchen_day_items(current_date)`)).toEqual(expect.any(Array));
    // A guest or a trainer cannot call the kitchen functions.
    await expect(raw(ctx(u.A), sql`select * from kitchen_day_items(current_date)`)).rejects.toThrow(/permission denied/);
  });
});

describe("recipes and allergen data", () => {
  it("refuses to approve a recipe with an ingredient whose allergens are not filled in", async () => {
    const rid = await one(SYS, sql`insert into recipes (name, slot) values ('Ismeretlen', 'ebed') returning id`);
    await expect(raw(SYS, sql`update recipes set status = 'jovahagyva' where id = ${rid}`)).rejects.toThrow(/összetevők nélkül/);
    await raw(SYS, sql`insert into recipe_items (recipe_id, ingredient_id, amount) values (${rid}, ${id.ismeretlen}, 50)`);
    await expect(raw(SYS, sql`update recipes set status = 'jovahagyva' where id = ${rid}`)).rejects.toThrow(/allergénadata/);
  });

  it("records who approved, and keeps allergen data of used ingredients", async () => {
    const [r] = await raw(SYS, sql`select approved_by, approved_at from recipes where id = ${id.R1}`);
    expect(r.approved_by).toBe(u.ADMIN.userId);
    expect(r.approved_at).not.toBeNull();
    await expect(raw(SYS, sql`update ingredients set allergens = null where id = ${id.csirke}`)).rejects.toThrow(/nem törölhető/);
    await expect(raw(SYS, sql`insert into recipe_items (recipe_id, ingredient_id, amount) values (${id.R1}, ${id.ismeretlen}, 10)`)).rejects.toThrow(
      /kitöltött allergénadatú/,
    );
  });

  it("enforces the min ≤ base ≤ max range", async () => {
    await expect(raw(SYS, sql`insert into recipe_items (recipe_id, ingredient_id, amount, min_amount) values (${id.R3}, ${id.rizs}, 100, 120)`)).rejects.toThrow(
      /recipe_items_range/,
    );
  });
});

describe("severe allergy assessments (four eyes, validity, automatic revocation)", () => {
  const assess = (by: number, approver: number | null, valid = "2099-01-01", allergen = "gluten") =>
    one(
      { role: "admin", userId: u.ADMIN.userId },
      sql`insert into severe_allergy_assessments (recipe_id, allergen, hazards, measures, residual_risk, orderable, prepared_by, approved_by, approved_at, valid_until)
        values (${id.R1}, ${allergen}, 'közös eszközök', 'külön eszköz és sorrend', 'alacsony', ${approver !== null}, ${by}, ${approver},
                ${approver !== null ? sql`now()` : null}, ${approver !== null ? valid : null}) returning id`,
    );
  const ok = async () => (await raw(SYS, sql`select app_recipe_severe_ok(${id.R1}, 'gluten') as ok`))[0].ok;

  it("needs a second person, who is an admin", async () => {
    await expect(assess(u.ADMIN.userId, u.ADMIN.userId)).rejects.toThrow(/saa_four_eyes/);
    await expect(assess(u.ADMIN.userId, id.K)).rejects.toThrow(/aktív admin/);
    expect(await ok()).toBe(false);
    await assess(id.K, null); // prepared, not approved: still not orderable
    expect(await ok()).toBe(false);
  });

  it("is valid only until its review date", async () => {
    await assess(id.K, u.ADMIN.userId, "2020-01-01");
    expect(await ok()).toBe(false);
    await assess(id.K, u.ADMIN.userId);
    expect(await ok()).toBe(true);
  });

  it("is revoked when the cross-contact data or the recipe changes, and cannot be revived", async () => {
    await raw(SYS, sql`insert into recipe_cross_contact (recipe_id, allergen, risk, source, reason) values (${id.R1}, 'gluten', 'nem_azonositott', 'konyhai_folyamat', 'külön sütő')`);
    expect(await ok()).toBe(false);
    const sid = await assess(id.K, u.ADMIN.userId);
    expect(await ok()).toBe(true);
    await raw(SYS, sql`update recipe_items set amount = 151 where id = ${id.R1csirke}`);
    expect(await ok()).toBe(false);
    await expect(raw(SYS, sql`update severe_allergy_assessments set revoked_at = null where id = ${sid}`)).rejects.toThrow(/nem állítható vissza/);
    await raw(SYS, sql`update recipe_items set amount = 150 where id = ${id.R1csirke}`);
  });

  it("is logged, and the log cannot be altered – not even by an admin", async () => {
    const logs = await raw(SYS, sql`select action from audit_log where entity = 'severe_allergy_assessment'`);
    expect(logs.length).toBeGreaterThan(3);
    const admin: DbContext = { role: "admin", userId: u.ADMIN.userId };
    await expect(raw(admin, sql`delete from audit_log`)).rejects.toThrow(/permission denied/);
    await expect(raw(admin, sql`update audit_log set action = 'x'`)).rejects.toThrow(/permission denied/);
  });

  it("is never readable by guests or trainers", async () => {
    await expect(raw(ctx(u.A), sql`select id from severe_allergy_assessments`)).rejects.toThrow(/permission denied/);
    await expect(raw(ctx(u.T1), sql`select id from severe_allergy_assessments`)).rejects.toThrow(/permission denied/);
    await expect(raw(ctx(u.A), sql`select id from audit_log`)).rejects.toThrow(/permission denied/);
  });
});

describe("catalog visibility", () => {
  const names = async (c: DbContext) => (await raw(c, sql`select name from recipes order by name`)).map((r) => r.name);

  it("guests see the menu; a trainer also sees the catalogs assigned to them", async () => {
    expect(await names(ctx(u.B))).toEqual(["Csirke rizzsel"]);
    expect(await names(ctx(u.T1))).toEqual(["Csirke rizzsel", "Tejfölös csirke"]);
    expect(await names(ctx(u.T2))).toEqual(["Csirke rizzsel"]);
    expect((await raw(ctx(u.T2), sql`select kind from catalogs`)).map((r) => r.kind)).toEqual(["etlap"]);
    expect(await raw(ctx(u.T2), sql`select catalog_id from trainer_catalogs`)).toEqual([]);
    expect((await raw(ctx(u.T1), sql`select recipe_id from catalog_recipes where catalog_id = ${id.alap}`)).length).toBe(2);
    expect(await raw(ctx(u.T2), sql`select recipe_id from catalog_recipes where catalog_id = ${id.alap}`)).toEqual([]);
  });

  it("shows the cross-contact entries of visible recipes, but not the purchase prices", async () => {
    expect((await raw(ctx(u.B), sql`select allergen, risk from recipe_cross_contact`)).length).toBe(1);
    await expect(raw(ctx(u.B), sql`select purchase_price_per_kg from ingredients`)).rejects.toThrow(/permission denied/);
    expect((await raw(ctx(u.B), sql`select allergens from ingredients where id = ${id.tejfol}`))[0].allergens).toBe("{tej}");
  });
});

describe("trainer diets: only for own guests, only from the assigned catalog", () => {
  it("composes and publishes a diet for an assigned guest; the guest sees it only once published", async () => {
    const { dietId } = await trainerMeal(u.T1, u.A.customerId!, { recipeId: id.R1, items: r1Items() });
    expect(await raw(ctx(u.A), sql`select id from diets where id = ${dietId}`)).toEqual([]);
    await raw(ctx(u.T1), sql`update diets set status = 'jovahagyva' where id = ${dietId}`);
    const [d] = await raw(ctx(u.A), sql`select source, published_at, created_by, updated_by from diets where id = ${dietId}`);
    expect(d.source).toBe("edzo");
    expect(d.published_at).not.toBeNull();
    expect([d.created_by, d.updated_by]).toEqual([u.T1.userId, u.T1.userId]);
    // The guest now also sees the recipe it is made of.
    expect(await raw(ctx(u.A), sql`select name from recipes where id = ${id.R1}`)).toHaveLength(1);
    // Every change is logged, with who made it.
    const log = await raw(ctx(u.T1), sql`select table_name, changed_role from diet_changes where diet_id = ${dietId} order by id`);
    expect(log.map((r) => r.table_name)).toEqual(["diets", "diet_meals", "diet_meal_items", "diet_meal_items", "diets"]);
    expect(new Set(log.map((r) => r.changed_role))).toEqual(new Set(["edzo"]));
    await expect(raw(ctx(u.T1), sql`delete from diet_changes`)).rejects.toThrow(/permission denied/);
  });

  it("refuses another trainer's guest, a guest without trainer, and a false source", async () => {
    await expect(trainerMeal(u.T1, u.B.customerId!, { recipeId: id.R1, items: r1Items() })).rejects.toThrow(/row-level security/);
    await expect(trainerMeal(u.T2, u.A.customerId!, { recipeId: id.R1, items: r1Items() })).rejects.toThrow(/row-level security/);
    await expect(
      raw(ctx(u.T1), sql`insert into diets (customer_id, trainer_id, title, valid_from, valid_to, status, source)
        values (${u.A.customerId}, ${u.T1.trainerId}, 'x', '2027-01-04', '2027-01-31', 'piszkozat', 'admin')`),
    ).rejects.toThrow(/row-level security/);
    await expect(
      raw(ctx(u.T1), sql`insert into diets (customer_id, trainer_id, title, valid_from, valid_to, status, source)
        values (${u.A.customerId}, ${u.T2.trainerId}, 'x', '2027-01-04', '2027-01-31', 'piszkozat', 'edzo')`),
    ).rejects.toThrow(/row-level security/);
  });

  it("keeps amounts within the recipe's range (× portion factor)", async () => {
    await expect(trainerMeal(u.T1, u.A.customerId!, { recipeId: id.R1, items: r1Items(200) })).rejects.toThrow(/tartományon kívül/);
    await expect(trainerMeal(u.T1, u.A.customerId!, { recipeId: id.R1, items: r1Items(110) })).rejects.toThrow(/tartományon kívül/);
    await expect(trainerMeal(u.T1, u.A.customerId!, { recipeId: id.R1, factor: 1.5, items: r1Items(260, 150) })).resolves.toBeTruthy();
    // An ingredient that is not the recipe line's own.
    await expect(
      trainerMeal(u.T1, u.A.customerId!, { recipeId: id.R1, items: [{ ingredientId: id.rizs, amount: 150, recipeItemId: id.R1csirke }] }),
    ).rejects.toThrow(/tartományon kívül/);
  });

  it("refuses draft and unassigned recipes; composed meals only from standalone catalog components", async () => {
    await expect(trainerMeal(u.T1, u.A.customerId!, { recipeId: id.R3, items: [] })).rejects.toThrow(/jóváhagyott receptje/);
    await expect(
      trainerMeal(u.T1, u.A.customerId!, { kind: "osszeallitott", recipeId: null, items: [{ ingredientId: id.csirke, amount: 200 }, { ingredientId: id.rizs, amount: 150 }] }),
    ).resolves.toBeTruthy();
    await expect(
      trainerMeal(u.T1, u.A.customerId!, { kind: "osszeallitott", recipeId: null, items: [{ ingredientId: id.tejfol, amount: 30 }] }),
    ).rejects.toThrow(/önállóan használható/);
    await expect(
      trainerMeal(u.T1, u.A.customerId!, { kind: "osszeallitott", recipeId: null, items: [{ ingredientId: id.csirke, amount: 400 }] }),
    ).rejects.toThrow(/önállóan használható/);
  });

  it("cannot edit an uploaded diet or another trainer's diet", async () => {
    expect(await raw(ctx(u.T2), sql`update diet_meal_items set amount = 1 returning id`)).toEqual([]);
    expect(await raw(ctx(u.A), sql`update diets set title = 'x' returning id`)).toEqual([]);
  });
});

describe("guest allergies and dislikes", () => {
  it("the guest manages their own; the trainer reads their guests'; nobody else", async () => {
    await raw(ctx(u.A), sql`insert into customer_allergies (customer_id, allergen, severity) values (${u.A.customerId}, 'tej', 'allergia')`);
    await expect(
      raw(ctx(u.A), sql`insert into customer_allergies (customer_id, allergen, severity) values (${u.B.customerId}, 'tej', 'allergia')`),
    ).rejects.toThrow(/row-level security/);
    expect(await raw(ctx(u.T1), sql`select allergen from customer_allergies`)).toEqual([{ allergen: "tej" }]);
    expect(await raw(ctx(u.T2), sql`select allergen from customer_allergies`)).toEqual([]);
    expect(await raw(ctx(u.B), sql`select allergen from customer_allergies`)).toEqual([]);
    await expect(
      raw(ctx(u.T1), sql`insert into customer_allergies (customer_id, allergen, severity) values (${u.A.customerId}, 'hal', 'allergia')`),
    ).rejects.toThrow(/row-level security/);
  });

  it("a dish containing the guest's allergen or avoided ingredient never enters the diet", async () => {
    await expect(
      trainerMeal(u.T1, u.A.customerId!, { recipeId: id.R2, items: [
        { ingredientId: id.csirke, amount: 150, recipeItemId: id.R2csirke },
        { ingredientId: id.tejfol, amount: 30, recipeItemId: id.R2tejfol },
      ] }),
    ).rejects.toThrow(/összetevőként tartalmazza: tej/);
    await raw(ctx(u.A), sql`insert into customer_dislikes (customer_id, ingredient_id) values (${u.A.customerId}, ${id.rizs})`);
    await expect(trainerMeal(u.T1, u.A.customerId!, { recipeId: id.R1, items: r1Items() })).rejects.toThrow(/kerülendő/);
    await raw(ctx(u.A), sql`delete from customer_dislikes where customer_id = ${u.A.customerId}`);
  });

  it("severe allergy: only a dish with a valid approved assessment, never a composed meal", async () => {
    await raw(ctx(u.C), sql`insert into customer_allergies (customer_id, allergen, severity) values (${u.C.customerId}, 'zeller', 'sulyos')`);
    await expect(trainerMeal(u.T1, u.C.customerId!, { recipeId: id.R1, items: r1Items() })).rejects.toThrow(/Súlyos allergia \(zeller\)/);
    await expect(
      trainerMeal(u.T1, u.C.customerId!, { kind: "osszeallitott", recipeId: null, items: [{ ingredientId: id.csirke, amount: 200 }] }),
    ).rejects.toThrow(/Súlyos allergia/);
    await raw(
      { role: "admin", userId: u.ADMIN.userId },
      sql`insert into severe_allergy_assessments (recipe_id, allergen, hazards, measures, residual_risk, orderable, prepared_by, approved_by, approved_at, valid_until)
        values (${id.R1}, 'zeller', 'h', 'm', 'r', true, ${id.K}, ${u.ADMIN.userId}, now(), '2099-01-01')`,
    );
    await expect(trainerMeal(u.T1, u.C.customerId!, { recipeId: id.R1, items: r1Items() })).resolves.toBeTruthy();
  });
});

describe("consents", () => {
  it("can only be withdrawn – once, by their owner", async () => {
    await raw(ctx(u.A), sql`update consents set withdrawn_at = now() where kind = 'egeszsegugyi'`);
    await expect(raw(ctx(u.A), sql`update consents set withdrawn_at = null where kind = 'egeszsegugyi'`)).rejects.toThrow(/csak visszavonható/);
    await expect(raw(ctx(u.A), sql`update consents set version = 'x'`)).rejects.toThrow(/permission denied/);
    expect(await raw(ctx(u.B), sql`update consents set withdrawn_at = now() where user_id = ${u.A.userId} returning id`)).toEqual([]);
    await raw(ctx(u.A), sql`insert into consents (user_id, kind, version) values (${u.A.userId}, 'egeszsegugyi', '2026-12')`);
    await expect(raw(ctx(u.A), sql`insert into consents (user_id, kind, version) values (${u.B.userId}, 'aszf', '2026-12')`)).rejects.toThrow(
      /row-level security/,
    );
  });
});

describe("orders: risk notice, menu items, allergy checks", () => {
  it("needs a fresh acceptance of the active risk notice for every order", async () => {
    await expect(placeOrder(u.B.customerId!, null)).rejects.toThrow(/kockázati tájékoztatót/);
    await expect(acknowledge(u.B, false, id.oldNotice)).rejects.toThrow(/érvényes kockázati/);
    const ack = await acknowledge(u.B);
    await expect(placeOrder(u.A.customerId!, ack)).rejects.toThrow(/kockázati tájékoztatót/); // someone else's acceptance
    await placeOrder(u.B.customerId!, ack);
    await expect(placeOrder(u.B.customerId!, ack)).rejects.toThrow(/orders_risk_ack_uq/); // reused
    await expect(acknowledge(u.A, false).then(() => raw(ctx(u.B), sql`select id from risk_acknowledgements`))).resolves.toHaveLength(1);
  });

  it("a guest with a severe allergy also needs the separate confirmation", async () => {
    await expect(placeOrder(u.C.customerId!, await acknowledge(u.C))).rejects.toThrow(/külön megerősítés/);
    await expect(placeOrder(u.C.customerId!, await acknowledge(u.C, true))).resolves.toBeGreaterThan(0);
  });

  it("menu items must be approved dishes on the active menu; clashing dishes are refused", async () => {
    const order = await placeOrder(u.A.customerId!, await acknowledge(u.A));
    await expect(addItem(order, "etlap", id.R2)).rejects.toThrow(/aktív étlap/);
    await expect(addItem(order, "terv", id.R2)).rejects.toThrow(/tartalmazza: tej/);
    // A plan item recognised from its snapshot; an unknown snapshot item counts as missing allergen data.
    await expect(addItem(order, "terv", null, [{ ingredientId: id.tejfol, ingredient: "Tejföl", amount: 30, unit: "g" }])).rejects.toThrow(/tej/);
    await expect(addItem(order, "terv", null, [{ ingredient: "ismeretlen étel", amount: 30, unit: "g" }])).rejects.toThrow(/allergénadata hiányzik/);
    expect(await addItem(order, "etlap", id.R1)).toEqual([expect.objectContaining({ status: "aktiv" })]);
  });

  it("marks future items that clash when the guest adds an allergy", async () => {
    const order = await placeOrder(u.B.customerId!, await acknowledge(u.B));
    await addItem(order, "etlap", id.R1);
    await raw(ctx(u.B), sql`insert into customer_dislikes (customer_id, ingredient_id) values (${u.B.customerId}, ${id.rizs})`);
    expect(await raw(SYS, sql`select status from order_items where order_id = ${order}`)).toEqual([{ status: "allergia_utkozes" }]);
  });
});

describe("trainer coupons", () => {
  let coupon = 0;
  beforeAll(async () => {
    coupon = await one(
      SYS,
      sql`insert into discount_rules (key, type, label, kind, value, code, trainer_id) values ('kupon-elso', 'kupon', 'Első edző kuponja', 'szazalek', 0.1, 'ELSO10', ${u.T1.trainerId}) returning id`,
    );
  });

  it("is visible only to its trainer and that trainer's guests; the code only to the trainer", async () => {
    const sees = async (c: DbContext) => (await raw(c, sql`select id from discount_rules where id = ${coupon}`)).length;
    expect([await sees(ctx(u.T1)), await sees(ctx(u.A)), await sees(ctx(u.T2)), await sees(ctx(u.B))]).toEqual([1, 1, 0, 0]);
    await expect(raw(ctx(u.A), sql`select code from discount_rules`)).rejects.toThrow(/permission denied/);
    expect(await raw(ctx(u.T1), sql`select code from app_my_coupon_codes()`)).toEqual([{ code: "ELSO10" }]);
    expect(await raw(ctx(u.T2), sql`select code from app_my_coupon_codes()`)).toEqual([]);
    expect(await raw(ctx(u.A), sql`select code from app_my_coupon_codes()`)).toEqual([]);
  });

  it("can be used only by that trainer's guests", async () => {
    await expect(placeOrder(u.B.customerId!, await acknowledge(u.B), coupon)).rejects.toThrow(/kupon/);
    const order = await placeOrder(u.A.customerId!, await acknowledge(u.A), coupon);
    await expect(
      raw({ role: "admin", userId: u.ADMIN.userId }, sql`insert into discount_redemptions (rule_id, customer_id, order_id) values (${coupon}, ${u.B.customerId}, ${order})`),
    ).rejects.toThrow(/saját vendége/);
  });
});

describe("internal check functions are not callable from the app", () => {
  it("cannot probe another guest's allergies", async () => {
    await expect(raw(ctx(u.B), sql`select app_meal_conflict(${u.A.customerId}, '{}', false, null)`)).rejects.toThrow(/permission denied/);
    await expect(raw(ctx(u.B), sql`select app_customer_allergens(${u.A.customerId})`)).rejects.toThrow(/permission denied/);
  });
});
