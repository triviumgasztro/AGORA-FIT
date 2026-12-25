import { pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import { getKitchenDay } from "@/server/dal/kitchen";
import { getOrderContext, placeMyOrder, quoteMyOrder } from "@/server/dal/orders";
import { getOrderForAdmin, setOrderStatus } from "@/server/dal/admin-orders";
import { addRecipeItem, removeRecipeItem, saveIngredientCrossContact } from "@/server/dal/admin-kinalat";
import { getMyHealthProfile } from "@/server/dal/allergies";
import { addDays, mondayOf, todayIso } from "@/lib/ordering/calendar";

/*
 * Orders already placed when allergen data changes (0015). Before, only a change of the guest's own allergies
 * re-checked her future order lines; a changed ingredient, a changed recipe or a revoked severe-allergy
 * assessment left them "active", and the kitchen would have produced them. And the check of a recipe line
 * looked only at the recipe's current ingredients, not at the stored portion the kitchen actually makes.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const realToday = todayIso(Date.now());
const today = realToday <= addDays(mondayOf(realToday), 3) ? realToday : addDays(mondayOf(realToday), 7);
const d = (n: number) => addDays(today, n);
const u = {} as Record<"kitchen" | "admin" | "eszter" | "bence" | "reka", AuthUser>;

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const asAdmin = (q: SQL) => withContext(conn.db, contextOf(u.admin), async (tx) => (await tx.execute(q)).rows as Record<string, unknown>[]);
const statusOf = async (itemId: number) => (await sys(sql`select status::text as s from order_items where id = ${itemId}`))[0].s as string;
const recheckLog = async (entity: string, id: number) =>
  (await sys(sql`select details from audit_log where action = 'allergia_ujraellenorzes' and entity = ${entity} and entity_id = ${id} order by id`)).map(
    (r) => r.details as { reason: string; order_items: number[] },
  );

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.kitchen = await login("konyha@example.hu");
  u.admin = await login("admin@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.bence = await login("toth.bence@example.hu");
  u.reka = await login("nagy.reka@example.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("an ingredient gains an allergen after the order", () => {
  it("the guest's future lines with it are held, the kitchen does not produce them, and it is logged", async () => {
    // Eszter (crustacean allergy): a future, active, recipe-less line of her confirmed 0412, and an ingredient in it.
    const [line] = await sys(sql`select oi.id, oi.date::text as date, (oi.items_snapshot->0->>'ingredientId')::int as ing
      from order_items oi join orders o on o.id = oi.order_id
      where o.number = 'AF-2026-0412' and oi.status = 'aktiv' and oi.date >= ${d(2)} order by oi.date, oi.id limit 1`);
    const ing = line.ing as number;
    const others = await sys(sql`select oi.id from order_items oi join orders o on o.id = oi.order_id join customers c on c.id = o.customer_id
      join users us on us.id = c.user_id where us.email <> 'kovacs.eszter@example.hu' and oi.status = 'aktiv'`);
    expect(await statusOf(line.id as number)).toBe("aktiv");

    await asAdmin(sql`update ingredients set allergens = array_append(coalesce(allergens, '{}'), 'rakfelek') where id = ${ing}`);

    expect(await statusOf(line.id as number)).toBe("allergia_utkozes");
    // Only lines that clash: the other guests (no crustacean allergy) keep theirs.
    for (const o of others) expect(await statusOf(o.id as number)).toBe("aktiv");
    const kitchen = await getKitchenDay(conn.db, u.kitchen, line.date as string);
    expect(kitchen.held.some((h) => h.orderNumber === "AF-2026-0412")).toBe(true);
    const log = await recheckLog("ingredients", ing);
    expect(log.at(-1)?.order_items).toContain(line.id);
    expect(log.at(-1)?.reason).toMatch(/allergénadata megváltozott/);
    // The change itself is in the audit log too – who, what, from what to what (0017).
    const [change] = await sys(sql`select user_id, role, details from audit_log where entity = 'ingredient_allergens' and entity_id = ${ing} order by id desc limit 1`);
    expect(change.user_id).toBe(u.admin.userId);
    expect(change.role).toBe("admin");
    expect((change.details as { new: string[] }).new).toContain("rakfelek");
    expect((change.details as { old: string[] | null }).old ?? []).not.toContain("rakfelek");
    // The guest sees it on her order, the admin too (the item's status).
    const [o] = await sys(sql`select id from orders where number = 'AF-2026-0412'`);
    expect((await getOrderForAdmin(conn.db, u.admin, o.id as number))!.items.find((i) => i.id === line.id)?.status).toBe("allergia_utkozes");
    // No way around it: even the staff role cannot put the clashing line back to "aktiv" with raw SQL.
    await expect(asAdmin(sql`update order_items set status = 'aktiv' where id = ${line.id}`)).rejects.toThrow();
    expect(await statusOf(line.id as number)).toBe("allergia_utkozes");
  });

  it("re-checks today's lines too (Budapest date), but never past or finished ones", async () => {
    const [line] = await sys(sql`select oi.id, (oi.items_snapshot->0->>'ingredientId')::int as ing from order_items oi join orders o on o.id = oi.order_id
      where o.number = 'AF-2026-0412' and oi.status = 'aktiv' order by oi.date desc, oi.id limit 1`);
    const [past] = await sys(sql`select oi.id from order_items oi join orders o on o.id = oi.order_id
      where o.number = 'AF-2026-0412' and oi.status = 'aktiv' and oi.id <> ${line.id} order by oi.date desc, oi.id limit 1`);
    await sys(sql`update order_items set date = app_today() where id = ${line.id}`);
    await sys(sql`update order_items set date = app_today() - 1 where id = ${past.id}`);
    await asAdmin(sql`update ingredients set allergens = array_append(coalesce(allergens, '{}'), 'rakfelek') where id = ${line.ing}`);
    expect(await statusOf(line.id as number)).toBe("allergia_utkozes");
    expect(await statusOf(past.id as number)).toBe("aktiv");
    // The guest's health page lists today's held line too (before: only from tomorrow on).
    const [{ today: dbToday }] = await sys(sql`select app_today()::text as today`);
    const conflicts = (await getMyHealthProfile(conn.db, u.eszter)).conflicts;
    expect(conflicts.some((c) => c.date === dbToday && c.number === "AF-2026-0412")).toBe(true);
  });
});

describe("a recipe changes after the order", () => {
  it("adding an ingredient with the guest's allergen holds the recipe's future lines", async () => {
    // Bence (tree-nut allergy): his placed 0421 has menu/recipe lines.
    const [line] = await sys(sql`select oi.id, oi.recipe_id from order_items oi join orders o on o.id = oi.order_id
      where o.number = 'AF-2026-0421' and oi.recipe_id is not null and oi.status = 'aktiv' and oi.date >= ${d(2)} order by oi.date, oi.id limit 1`);
    const [nut] = await sys(sql`select id from ingredients where 'diofelek' = any(allergens) order by id limit 1`);
    expect(nut).toBeDefined();
    const added = await addRecipeItem(conn.db, u.admin, line.recipe_id as number, { ingredientId: nut.id as number, amount: 5, minAmount: null, maxAmount: null });
    expect(added.ok).toBe(true);
    expect(await statusOf(line.id as number)).toBe("allergia_utkozes");
    expect((await recheckLog("recipes", line.recipe_id as number)).at(-1)?.reason).toMatch(/összetevői megváltoztak/);
    // The recipe change itself is logged (0017), not only its effect on the orders.
    const [itemLog] = await sys(sql`select action, role, details from audit_log where entity = 'recipe_items' and entity_id = ${line.recipe_id} order by id desc limit 1`);
    expect(itemLog.action).toBe("insert");
    expect(itemLog.role).toBe("admin");
    expect((itemLog.details as { new: { ingredient_id: number } }).new.ingredient_id).toBe(nut.id);
    expect((await removeRecipeItem(conn.db, u.admin, (added as { value: number }).value)).ok).toBe(true);
    // Taking it out again does not silently re-activate the line: the admin decides.
    expect(await statusOf(line.id as number)).toBe("allergia_utkozes");
  });

  it("the stored portion counts even after the recipe dropped the ingredient (union, not only the current recipe)", async () => {
    // A recipe line of Bence's 0421 that is still active, and one ingredient of its stored portion.
    const [line] = await sys(sql`select oi.id, oi.recipe_id, (oi.items_snapshot->0->>'ingredientId')::int as ing
      from order_items oi join orders o on o.id = oi.order_id
      where o.number = 'AF-2026-0421' and oi.recipe_id is not null and oi.status = 'aktiv' order by oi.date, oi.id limit 1`);
    const [allergen] = await sys(sql`select a::text as a from unnest(enum_range(null::allergen)) a
      where not exists (select 1 from customer_allergies ca join customers c on c.id = ca.customer_id join users us on us.id = c.user_id
                        where us.email = 'toth.bence@example.hu' and ca.allergen = a)
        and not (a = any(coalesce((select allergens from ingredients where id = ${line.ing}), '{}')))
        and a::text <> 'foldimogyoro' limit 1`);
    // The recipe drops that ingredient (the stored portion keeps it) …
    const [ri] = await sys(sql`select id from recipe_items where recipe_id = ${line.recipe_id} and ingredient_id = ${line.ing} limit 1`);
    // (the recipe line is referenced by diet meals, so it is swapped for an allergen-free ingredient rather than deleted)
    const [plain] = await sys(sql`select id from ingredients where allergens = '{}' and id <> ${line.ing} order by id limit 1`);
    if (ri) await asAdmin(sql`update recipe_items set ingredient_id = ${plain.id} where id = ${ri.id}`);
    expect((await sys(sql`select count(*)::int as n from recipe_items where recipe_id = ${line.recipe_id} and ingredient_id = ${line.ing}`))[0].n).toBe(0);
    expect(await statusOf(line.id as number)).toBe("aktiv");
    // … then the ingredient turns out to carry an allergen Bence then reports: the line is still caught.
    await asAdmin(sql`update ingredients set allergens = array_append(coalesce(allergens, '{}'), ${allergen.a}::allergen) where id = ${line.ing}`);
    await sys(sql`insert into customer_allergies (customer_id, allergen, severity) values (${u.bence.customerId}, ${allergen.a}::allergen, 'intolerancia')`);
    expect(await statusOf(line.id as number)).toBe("allergia_utkozes");
  });
});

describe("severe allergy: an assessment that stops being valid", () => {
  it("revoking it (here through an ingredient's new cross-contact entry) holds the guest's future lines of that recipe", async () => {
    const ctx = await getOrderContext(conn.db, u.reka);
    const dish = Object.values(ctx.menu)
      .flat()
      .find((m) => m.recipeId !== null && m.blocked === null && m.price !== null)!;
    expect(dish).toBeDefined();
    const day = d(6);
    const req = {
      choices: [{ date: day, slot: dish.slot, source: "etlap" as const, recipeId: dish.recipeId }],
      mode: "szemelyes_atvetel" as const,
      frequency: "naponta" as const,
      packaging: "komposztalhato" as const,
      timeSlotId: "atvetel-17-20",
      address: { postalCode: "", city: "", street: "", note: "" },
      discount: "nincs" as const,
      code: "",
    };
    const q = await quoteMyOrder(conn.db, u.reka, req);
    const placed = await placeMyOrder(conn.db, u.reka, { ...req, riskNoticeId: ctx.riskNotice!.id, acceptRisk: true, acceptSevere: true, expectedTotal: q.quote!.total });
    if (!placed.ok) throw new Error(placed.errors.join(" "));
    const [o] = await sys(sql`select id from orders where number = ${placed.number}`);
    await setOrderStatus(conn.db, u.admin, o.id as number, "visszaigazolva");
    const [line] = await sys(sql`select id from order_items where order_id = ${o.id}`);
    expect(await statusOf(line.id as number)).toBe("aktiv");
    expect((await getOrderForAdmin(conn.db, u.admin, o.id as number))!.items[0].warnings.join(" ")).not.toMatch(/nincs érvényes/);

    const ingredientId = dish.items[0].ingredientId;
    const saved = await saveIngredientCrossContact(conn.db, u.admin, ingredientId, {
      allergen: "foldimogyoro",
      risk: "nyomokban",
      source: "alapanyag_dokumentacio",
      reason: "Teszt: beszállítói specifikáció.",
    });
    expect(saved.ok).toBe(true);
    expect(await statusOf(line.id as number)).toBe("allergia_utkozes");
    const kitchen = await getKitchenDay(conn.db, u.kitchen, day);
    expect(kitchen.held.some((h) => h.orderNumber === placed.number)).toBe(true);
    expect(kitchen.severe.some((s) => s.orderNumber === placed.number)).toBe(false); // not produced at all
    // The admin's view says why (no valid assessment), not only that it is held.
    expect((await getOrderForAdmin(conn.db, u.admin, o.id as number))!.items[0].warnings.join(" ")).toMatch(/súlyos.*nincs érvényes/);
    expect((await recheckLog("recipes", dish.recipeId!)).at(-1)?.reason).toMatch(/kockázatértékelés már nem érvényes/);
  });

  it("the guest cannot order a recipe-less meal or a recipe without a valid assessment (server and database)", async () => {
    const ctx = await getOrderContext(conn.db, u.reka);
    const blocked = Object.values(ctx.menu)
      .flat()
      .find((m) => m.blocked !== null && /Súlyos allergia/.test(m.blocked))!;
    expect(blocked).toBeDefined();
    const req = {
      choices: [{ date: d(7), slot: blocked.slot, source: "etlap" as const, recipeId: blocked.recipeId }],
      mode: "szemelyes_atvetel" as const,
      frequency: "naponta" as const,
      packaging: "komposztalhato" as const,
      timeSlotId: "atvetel-17-20",
      address: { postalCode: "", city: "", street: "", note: "" },
      discount: "nincs" as const,
      code: "",
    };
    const q = await quoteMyOrder(conn.db, u.reka, req);
    const placed = await placeMyOrder(conn.db, u.reka, { ...req, riskNoticeId: ctx.riskNotice!.id, acceptRisk: true, acceptSevere: true, expectedTotal: q.quote?.total ?? 0 });
    expect(placed.ok).toBe(false);
    // Even straight into the database (as the app's role would): the trigger refuses it.
    const [o] = await sys(sql`select id from orders where customer_id = ${u.reka.customerId} order by id desc limit 1`);
    await expect(
      sys(sql`insert into order_items (order_id, date, slot, meal_name, items_snapshot, unit_price, quantity, source, recipe_id)
        values (${o.id}, ${d(7)}, ${blocked.slot}::meal_slot, 'x', '[]'::jsonb, 1000, 1, 'etlap', ${blocked.recipeId})`),
    ).rejects.toThrow();
  });
});
