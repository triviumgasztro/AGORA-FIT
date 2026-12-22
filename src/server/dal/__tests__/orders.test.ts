import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext, type DbContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, registerCustomer, type AuthUser } from "@/server/auth/core";
import { getOrderContext, getMyOrderDetail, placeMyOrder, quoteMyOrder, type OrderRequest } from "@/server/dal/orders";
import { listMyOrders, saveMyDeliveryProfile } from "@/server/dal/customer";
import { validateDeliveryPreferences } from "@/lib/delivery-rules";
import { addDays, dayKeyOf, todayIso } from "@/lib/ordering/calendar";
import { PREPAID_UNAVAILABLE } from "@/lib/ordering/prepayment";
import * as arak from "@/server/dal/admin-arak";
import * as kinalat from "@/server/dal/admin-kinalat";
import type { MealSlot } from "@/lib/types";

/*
 * Stage 4d: ordering from the plan and the menu, end to end on the demo data – the server's checks
 * (application layer) and, with raw SQL in the guest's own context, the database's (drizzle/0005).
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = todayIso(Date.now());
const d = (n: number) => addDays(today, n);
const u = {} as Record<"bence" | "eszter" | "reka" | "uj", AuthUser>;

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

const base = (over: Partial<OrderRequest> = {}): OrderRequest => ({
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
const plan = (date: string, ...slots: MealSlot[]) => slots.map((slot) => ({ date, slot, source: "terv" as const, recipeId: null }));

/** Days inside the guest's plan (or the window) with no meal ordered yet. */
async function freeDays(user: AuthUser, inPlan = true) {
  const ctx = await getOrderContext(conn.db, user);
  const takenDays = new Set(ctx.taken.map((k) => k.split("|")[0]));
  const last = inPlan && ctx.diet && ctx.diet.validTo < ctx.window.last ? ctx.diet.validTo : ctx.window.last;
  const out: string[] = [];
  for (let x = ctx.window.first; x <= last; x = addDays(x, 1)) if (!takenDays.has(x)) out.push(x);
  return out;
}

async function place(user: AuthUser, req: OrderRequest, over: { acceptRisk?: boolean; acceptSevere?: boolean; expectedTotal?: number } = {}) {
  const ctx = await getOrderContext(conn.db, user);
  const q = await quoteMyOrder(conn.db, user, req);
  return placeMyOrder(conn.db, user, {
    ...req,
    riskNoticeId: ctx.riskNotice?.id ?? 0,
    acceptRisk: over.acceptRisk ?? true,
    acceptSevere: over.acceptSevere ?? false,
    expectedTotal: over.expectedTotal ?? q.quote?.total ?? 0,
  });
}

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.bence = await login("toth.bence@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.reka = await login("nagy.reka@example.hu");
  const r = await registerCustomer(conn.db, {
    lastName: "Új", firstName: "Vendég", email: "uj.vendeg@teszt.hu", phone: "+36 30 123 4567", password: PASSWORD,
    passwordConfirm: PASSWORD, trainerCode: "", acceptTerms: true, acceptHealthData: true,
  });
  expect(r.ok).toBe(true);
  u.uj = await login("uj.vendeg@teszt.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("what the guest can order", () => {
  it("offers the approved plan and the menu, with prices from the active pricing version", async () => {
    const ctx = await getOrderContext(conn.db, u.bence);
    expect(ctx.blockedReason).toBeNull();
    expect(ctx.window).toEqual({ first: d(2), last: d(28) });
    expect(ctx.diet?.title).toBe("Tömegnövelő alapétrend");
    const [version] = await sys(sql`select sample_prices from pricing_settings where active`);
    const prices = version.sample_prices as Record<MealSlot, number>;
    const lunch = ctx.diet!.meals[dayKeyOf(d(2))]!.ebed!;
    expect(lunch.source).toBe("terv");
    expect(lunch.price).toBe(prices.ebed);
    // Menu dishes: the admin's own menu price where set.
    const menuPrices = await sys(sql`select r.id, cr.price from catalog_recipes cr join catalogs c on c.id = cr.catalog_id join recipes r on r.id = cr.recipe_id where c.kind = 'etlap'`);
    for (const dish of Object.values(ctx.menu).flat()) {
      const own = menuPrices.find((m) => m.id === dish.recipeId)?.price as number | null;
      expect(dish.price).toBe(own ?? prices[dish.slot]);
    }
    // No codes or coupons reach the browser.
    expect(JSON.stringify(ctx)).not.toContain("SZABO10");
  });

  it("dims clashing dishes with the reason (allergen, avoided ingredient, severe allergy without assessment)", async () => {
    const bence = await getOrderContext(conn.db, u.bence);
    const all = Object.values(bence.menu).flat();
    expect(all.some((m) => m.blocked === null)).toBe(true);
    for (const m of all.filter((x) => x.allergens.includes("diofelek"))) expect(m.blocked).toMatch(/diófélék/i);
    const reka = await getOrderContext(conn.db, u.reka);
    expect(reka.diet).toBeNull();
    const rekaMenu = Object.values(reka.menu).flat();
    expect(rekaMenu.filter((m) => m.blocked === null).length).toBeGreaterThan(0);
    expect(rekaMenu.some((m) => m.blocked?.includes("Súlyos allergia"))).toBe(true);
    for (const m of rekaMenu.filter((x) => x.blocked === null)) expect(m.warnings.join(" ")).toMatch(/kockázatértékelés/);
  });
});

describe("checking the basket on the server", () => {
  it("refuses an empty basket, a closed or too distant day, two dishes for one meal, and a basket under the minimum", async () => {
    expect((await quoteMyOrder(conn.db, u.bence, base())).errors).toContain("A kosár üres: válassz ki legalább egy étkezést.");
    expect((await quoteMyOrder(conn.db, u.bence, base({ choices: plan(d(1), "ebed") }))).errors.join(" ")).toMatch(/lejárt a rendelési határidő/);
    expect((await quoteMyOrder(conn.db, u.bence, base({ choices: plan(d(29), "ebed") }))).errors.join(" ")).toMatch(/4 hétre előre/);
    const [free] = await freeDays(u.bence);
    const menuLunch = (await getOrderContext(conn.db, u.bence)).menu.ebed.find((m) => m.blocked === null)!;
    const twice = base({ choices: [...plan(free, "ebed"), { date: free, slot: "ebed", source: "etlap", recipeId: menuLunch.recipeId }] });
    expect((await quoteMyOrder(conn.db, u.bence, twice)).errors).toContain("Egy étkezéshez egy étel tartozhat.");
    const small = await quoteMyOrder(conn.db, u.bence, base({ choices: plan(free, "tizorai") }));
    expect(small.ok).toBe(false);
    expect(small.errors.join(" ")).toMatch(/minimális kosárérték 2.?000 Ft/);
    expect(small.quote?.minimumShortfall).toBeGreaterThan(0);
  });

  it("refuses malformed input and a dish that is not on the menu or not in the plan", async () => {
    expect((await quoteMyOrder(conn.db, u.bence, { choices: "x" })).errors).toEqual(["Hibás rendelési adatok."]);
    const [free] = await freeDays(u.bence);
    const notOnMenu = await quoteMyOrder(conn.db, u.bence, base({ choices: [{ date: free, slot: "ebed", source: "etlap", recipeId: 999_999 }] }));
    expect(notOnMenu.errors).toContain("A kiválasztott étel nincs az étlapon ennél az étkezésnél.");
    const noPlan = await quoteMyOrder(conn.db, u.reka, base({ choices: plan(d(3), "ebed", "vacsora") }));
    expect(noPlan.errors.join(" ")).toMatch(/nem szerepel a jóváhagyott étrendedben/);
  });
});

describe("placing an order", () => {
  it("records the plan and the menu dishes with their source, prices, portions and the risk acceptance", async () => {
    const ctx = await getOrderContext(conn.db, u.bence);
    const [a, b] = await freeDays(u.bence);
    const swap = ctx.menu.vacsora.find((m) => m.blocked === null)!;
    const req = base({ choices: [...plan(a, "reggeli", "ebed"), ...plan(b, "ebed"), { date: b, slot: "vacsora", source: "etlap", recipeId: swap.recipeId }] });
    const q = await quoteMyOrder(conn.db, u.bence, req);
    expect(q.errors).toEqual([]);
    const r = await place(u.bence, req);
    if (!r.ok) throw new Error(r.errors.join(" "));
    expect(r.number).toMatch(new RegExp(`^AF-${today.slice(0, 4)}-\\d{4}$`));
    expect(r.total).toBe(q.quote!.total);

    const [o] = await sys(sql`select * from orders where number = ${r.number}`);
    expect(o).toMatchObject({ status: "leadva", payment_status: "fizetesre_var", meal_count: 4, total: q.quote!.total, mode: "szemelyes_atvetel" });
    expect(o.diet_id).not.toBeNull();
    expect(o.risk_acknowledgement_id).not.toBeNull();
    const items = await sys(sql`select date::text as date, slot, source, meal_name, unit_price, items_snapshot from order_items where order_id = ${o.id} order by date, slot`);
    expect(items.map((i) => i.source).sort()).toEqual(["etlap", "terv", "terv", "terv"]);
    expect(items.find((i) => i.source === "etlap")?.meal_name).toBe(swap.name);
    expect((items[0].items_snapshot as unknown[]).length).toBeGreaterThan(0);
    const [ack] = await sys(sql`select a.customer_id, n.version from risk_acknowledgements a join risk_notices n on n.id = a.notice_id where a.id = ${o.risk_acknowledgement_id}`);
    expect(ack.customer_id).toBe(u.bence.customerId);

    // The guest sees it, also after a reload (a new read), with its lines.
    expect((await listMyOrders(conn.db, u.bence)).map((x) => x.id)).toContain(r.number);
    const detail = await getMyOrderDetail(conn.db, u.bence, r.number);
    expect(detail?.items).toHaveLength(4);
    expect(detail?.items.find((i) => i.source === "etlap")?.portion).toBeTruthy();
    expect(await getMyOrderDetail(conn.db, u.eszter, r.number)).toBeNull();

    // One meal – one dish, across orders too.
    const again = await place(u.bence, base({ choices: plan(a, "ebed", "vacsora", "reggeli") }));
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.errors.join(" ")).toMatch(/már van rendelésed/);
  });

  it("needs the risk notice accepted, and records nothing when the price shown is no longer right", async () => {
    const [c] = await freeDays(u.bence);
    const req = base({ choices: plan(c, "ebed", "vacsora") });
    const before = (await sys(sql`select count(*)::int as n from orders`))[0].n;
    const noRisk = await place(u.bence, req, { acceptRisk: false });
    expect(noRisk.ok).toBe(false);
    if (!noRisk.ok) expect(noRisk.errors).toContain("A rendeléshez el kell fogadnod a kockázati tájékoztatót.");
    const stale = await place(u.bence, req, { expectedTotal: 1 });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.errors.join(" ")).toMatch(/Az ár időközben megváltozott/);
    expect((await sys(sql`select count(*)::int as n from orders`))[0].n).toBe(before);
  });

  it("checks the trainer's coupon and the referral code on the server", async () => {
    // Réka has no trainer: neither the trainer's coupon nor a referral discount.
    const [c] = await freeDays(u.bence);
    const rekaDish = (await getOrderContext(conn.db, u.reka)).menu.ebed.find((m) => m.blocked === null);
    if (rekaDish) {
      const rq = base({ choices: [{ date: d(6), slot: "ebed", source: "etlap", recipeId: rekaDish.recipeId }], discount: "kupon", code: "szabo10" });
      expect((await quoteMyOrder(conn.db, u.reka, rq)).errors).toContain("Ezt a kupont csak az edző saját vendégei használhatják.");
    }
    const wrong = await quoteMyOrder(conn.db, u.bence, base({ choices: plan(c, "ebed", "vacsora"), discount: "kupon", code: "NINCS-ILYEN" }));
    expect(wrong.errors).toContain("Nincs ilyen érvényes kupon.");
    const badRef = await quoteMyOrder(conn.db, u.bence, base({ choices: plan(c, "ebed", "vacsora"), discount: "edzoi_ajanlas", code: "MOLNAR-K" }));
    expect(badRef.errors).toContain("Ez nem a te edződ érvényes ajánlói kódja.");
    const ref = await quoteMyOrder(conn.db, u.bence, base({ choices: plan(c, "ebed", "vacsora"), discount: "edzoi_ajanlas", code: "szabo-d-24" }));
    expect(ref.errors).toEqual([]);
    expect(ref.quote?.discounts[0]).toMatchObject({ ruleId: "edzoi_ajanlas" });
    expect(ref.quote?.discountAmount).toBe(Math.round(ref.quote!.mealsSubtotal * 0.1));

    const req = base({ choices: plan(c, "ebed", "vacsora"), discount: "kupon", code: "szabo10" });
    const q = await quoteMyOrder(conn.db, u.bence, req);
    expect(q.errors).toEqual([]);
    expect(q.quote?.discountAmount).toBe(Math.round(q.quote!.mealsSubtotal * 0.1));
    const r = await place(u.bence, req);
    if (!r.ok) throw new Error(r.errors.join(" "));
    const [o] = await sys(sql`select id, coupon_rule_id, discount_total from orders where number = ${r.number}`);
    expect(o.coupon_rule_id).not.toBeNull();
    expect((await sys(sql`select count(*)::int as n from discount_redemptions where order_id = ${o.id}`))[0].n).toBe(1);
    expect((await sys(sql`select label, amount from order_discounts where order_id = ${o.id}`))[0].amount).toBe(o.discount_total);
  });

  it("a guest with a severe allergy needs the separate confirmation and gets only assessed dishes", async () => {
    const ctx = await getOrderContext(conn.db, u.reka);
    const okDish = Object.values(ctx.menu).flat().find((m) => m.blocked === null && (m.price ?? 0) >= 2000) ??
      Object.values(ctx.menu).flat().find((m) => m.blocked === null)!;
    const blocked = Object.values(ctx.menu).flat().find((m) => m.blocked !== null)!;
    const bad = await quoteMyOrder(conn.db, u.reka, base({ choices: [{ date: d(7), slot: blocked.slot, source: "etlap", recipeId: blocked.recipeId }] }));
    expect(bad.errors.join(" ")).toMatch(/nem rendelhető/);
    // Enough days of the assessed dish to reach the minimum.
    const days = Math.ceil(2000 / (okDish.price ?? 1));
    const req = base({ choices: Array.from({ length: days }, (_, i) => ({ date: d(7 + i), slot: okDish.slot, source: "etlap" as const, recipeId: okDish.recipeId })) });
    const noSevere = await place(u.reka, req);
    expect(noSevere.ok).toBe(false);
    if (!noSevere.ok) expect(noSevere.errors).toContain("Súlyos allergia esetén a külön megerősítés is szükséges.");
    const r = await place(u.reka, req, { acceptSevere: true });
    if (!r.ok) throw new Error(r.errors.join(" "));
    const [ack] = await sys(sql`select a.severe from orders o join risk_acknowledgements a on a.id = o.risk_acknowledgement_id where o.number = ${r.number}`);
    expect(ack.severe).toBe(true);
  });

  it("a new guest without a plan orders from the menu (\"Most csak rendelnék\"), with home delivery", async () => {
    const ctx = await getOrderContext(conn.db, u.uj);
    expect(ctx.diet).toBeNull();
    expect(ctx.trainerLinked).toBe(false);
    const lunch = ctx.menu.ebed.find((m) => m.blocked === null)!;
    const dinner = ctx.menu.vacsora.find((m) => m.blocked === null)!;
    const choices = [
      { date: d(2), slot: "ebed" as const, source: "etlap" as const, recipeId: lunch.recipeId },
      { date: d(2), slot: "vacsora" as const, source: "etlap" as const, recipeId: dinner.recipeId },
    ];
    const noAddress = await quoteMyOrder(conn.db, u.uj, base({ choices, mode: "kiszallitas", timeSlotId: "reggel-6-8" }));
    expect(noAddress.errors).toEqual(expect.arrayContaining(["Az irányítószám 4 számjegy.", "Add meg a pontos címet."]));
    const req = base({
      choices,
      mode: "kiszallitas",
      timeSlotId: "reggel-6-8",
      packaging: "visszavalthato",
      address: { postalCode: "1052", city: "Budapest", street: "Teszt utca 1.", note: "" },
    });
    const q = await quoteMyOrder(conn.db, u.uj, req);
    expect(q.errors).toEqual([]);
    const [v] = await sys(sql`select delivery_fee_per_drop, packaging_per_meal from pricing_settings where active`);
    expect(q.quote?.deliveryTotal).toBe(v.delivery_fee_per_drop);
    expect(q.quote?.packagingTotal).toBe(2 * (v.packaging_per_meal as Record<string, number>).visszavalthato);
    const r = await place(u.uj, req);
    if (!r.ok) throw new Error(r.errors.join(" "));
    const [o] = await sys(sql`select address_snapshot, diet_id, trainer_id from orders where number = ${r.number}`);
    expect(o).toMatchObject({ diet_id: null, trainer_id: null });
    expect((o.address_snapshot as { street: string }).street).toBe("Teszt utca 1.");
    // package 6: the order confirmation is in the outbox, written by the same transaction
    const notes = await sys(sql`select event, payload ->> 'total' as total, status::text as status from notifications
      where payload ->> 'orderNumber' = ${r.number} order by id`);
    expect(notes.filter((n) => n.event === "rendeles_leadva")).toEqual([{ event: "rendeles_leadva", total: String(q.quote?.total), status: "varakozik" }]);
    // Changed on purpose in 0022: every admin is also told of the new order – in the app only (status belso), never
    // by e-mail. Before 0022 this order had the guest's confirmation alone, so the old expectation listed just that.
    const staff = notes.filter((n) => n.event !== "rendeles_leadva");
    expect(staff.length).toBeGreaterThan(0);
    expect(staff.every((n) => n.event === "uj_rendeles" && n.status === "belso")).toBe(true);
  });

  it("the address from the Preview report (2800 Tatabánya, Szent Borbála tér 1.) is accepted; the order's address leaves the profile's alone", async () => {
    const address = { postalCode: "2800", city: "Tatabánya", street: "Szent Borbála tér 1.", note: "" };
    expect(validateDeliveryPreferences({ mode: "kiszallitas", address, timeSlotId: "reggel-6-8", frequency: "ketnaponta", packaging: "komposztalhato" })).toEqual({});
    // A guest with no saved address starts in Tatabánya, 2800 (both editable).
    const fresh = await getOrderContext(conn.db, u.uj);
    expect(fresh.delivery.address).toEqual({ postalCode: "2800", city: "Tatabánya", street: "", note: "" });
    // The profile's own address: another town, typed by hand.
    const saved = await saveMyDeliveryProfile(conn.db, u.uj, { ...fresh.delivery, address: { postalCode: "1061", city: "Budapest", street: "Teljes utca 8.", note: "" } });
    expect(saved.ok).toBe(true);
    const ctx = await getOrderContext(conn.db, u.uj);
    expect(ctx.delivery.address.city).toBe("Budapest");
    const lunch = ctx.menu.ebed.find((m) => m.blocked === null)!;
    const dinner = ctx.menu.vacsora.find((m) => m.blocked === null)!;
    const req = base({
      choices: [
        { date: d(3), slot: "ebed", source: "etlap", recipeId: lunch.recipeId },
        { date: d(3), slot: "vacsora", source: "etlap", recipeId: dinner.recipeId },
      ],
      mode: "kiszallitas",
      timeSlotId: "reggel-6-8",
      address,
    });
    const r = await place(u.uj, req);
    if (!r.ok) throw new Error(r.errors.join(" "));
    const [o] = await sys(sql`select status, address_snapshot from orders where number = ${r.number}`);
    expect(o).toMatchObject({ status: "leadva", address_snapshot: address });
    const [p] = await sys(sql`select postal_code, city, street from delivery_profiles where customer_id = ${u.uj.customerId}`);
    expect(p).toEqual({ postal_code: "1061", city: "Budapest", street: "Teljes utca 8." });
  });

  it("marks the guest's future items when a new allergy clashes with them", async () => {
    const [item] = await sys(sql`select oi.id, oi.recipe_id from order_items oi join orders o on o.id = oi.order_id
      where o.customer_id = ${u.uj.customerId} and oi.slot = 'ebed'`);
    const [hit] = await sys(sql`select a from recipe_items ri join ingredients i on i.id = ri.ingredient_id, unnest(i.allergens) a
      where ri.recipe_id = ${item.recipe_id} limit 1`);
    if (!hit) return; // the dish has no allergen to clash with
    await raw(contextOf(u.uj), sql`insert into customer_allergies (customer_id, allergen, severity) values (${u.uj.customerId}, ${hit.a}::allergen, 'allergia')`);
    expect((await sys(sql`select status from order_items where id = ${item.id}`))[0].status).toBe("allergia_utkozes");
  });
});

describe("the database's own checks (raw SQL as the guest)", () => {
  const G = () => contextOf(u.eszter);

  async function headerSql(over: Record<string, unknown> = {}) {
    const [p] = await sys(sql`select id, min_order_value from pricing_settings where active`);
    const [n] = await sys(sql`select id from risk_notices where active`);
    return { pricing: p.id as number, notice: n.id as number, min: p.min_order_value as number, ...over };
  }

  it("lets a guest set neither the status nor the payment, nor order for someone else", async () => {
    await expect(
      raw(G(), sql`insert into orders (number, customer_id, status, mode, time_slot_id, time_slot_label, frequency, packaging, first_date, last_date,
        meal_count, meals_subtotal, packaging_total, drop_count, delivery_total, discount_total, total, pricing_settings_id)
        values ('', ${u.eszter.customerId}, 'visszaigazolva', 'szemelyes_atvetel', 'x', 'x', 'naponta', 'komposztalhato', ${d(3)}, ${d(3)}, 1, 3000, 0, 1, 0, 0, 3000, 1)`),
    ).rejects.toThrow(/permission denied/);
    const h = await headerSql();
    await expect(
      raw(G(), sql`with a as (insert into risk_acknowledgements (customer_id, notice_id) values (${u.eszter.customerId}, ${h.notice}) returning id)
        insert into orders (number, customer_id, mode, time_slot_id, time_slot_label, frequency, packaging, first_date, last_date,
        meal_count, meals_subtotal, packaging_total, drop_count, delivery_total, discount_total, total, pricing_settings_id, risk_acknowledgement_id)
        select '', ${u.bence.customerId}, 'szemelyes_atvetel', 'x', 'x', 'naponta', 'komposztalhato', ${d(3)}, ${d(3)}, 1, 3000, 0, 1, 0, 0, 3000, ${h.pricing}, a.id from a`),
    ).rejects.toThrow(/row-level security|saját nevedben|kockázati/);
  });

  it("refuses a closed day, a changed portion, a wrong price and totals that do not add up", async () => {
    const ctx = await getOrderContext(conn.db, u.reka);
    const dish = Object.values(ctx.menu).flat().find((m) => m.blocked === null)!;
    const h = await headerSql();
    const snapshot = JSON.stringify(dish.items.map((i) => ({ ingredientId: i.ingredientId, ingredient: i.slug, amount: i.amount, unit: i.unit })));
    const changed = JSON.stringify(dish.items.map((i) => ({ ingredientId: i.ingredientId, ingredient: i.slug, amount: i.amount * 2, unit: i.unit })));
    const R = contextOf(u.reka);
    // Three statements in one transaction, as the application writes them.
    const order = (date: string, price: number, snap: string, subtotal = price) =>
      withContext(conn.db, R, async (tx) => {
        const a = (await tx.execute(sql`insert into risk_acknowledgements (customer_id, notice_id, severe) values (${u.reka.customerId}, ${h.notice}, true) returning id`)).rows[0] as { id: number };
        const o = (
          await tx.execute(sql`insert into orders (number, customer_id, mode, time_slot_id, time_slot_label, frequency, packaging, first_date, last_date,
            meal_count, meals_subtotal, packaging_total, drop_count, delivery_total, discount_total, total, pricing_settings_id, risk_acknowledgement_id)
            values ('', ${u.reka.customerId}, 'szemelyes_atvetel', 'x', 'x', 'naponta', 'komposztalhato', ${date}, ${date}, 1, ${subtotal}, 0, 1, 0, 0, ${subtotal}, ${h.pricing}, ${a.id})
            returning id`)
        ).rows[0] as { id: number };
        await tx.execute(sql`insert into order_items (order_id, date, slot, meal_name, items_snapshot, unit_price, source, recipe_id)
          values (${o.id}, ${date}, ${dish.slot}, ${dish.name}, ${snap}::jsonb, ${price}, 'etlap', ${dish.recipeId})`);
      }).catch((e: unknown) => {
        throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
      });
    const big = Math.max(dish.price!, h.min);
    await expect(order(d(1), dish.price!, snapshot, big)).rejects.toThrow(/lejárt a rendelési határidő/);
    await expect(order(d(20), dish.price!, changed, big)).rejects.toThrow(/mennyiségei nem egyeznek/);
    await expect(order(d(20), dish.price! + 1, snapshot, big)).rejects.toThrow(/ára nem egyezik/);
    // The item is right, but the order claims more meals' worth than it has.
    await expect(order(d(20), dish.price!, snapshot, big + 500)).rejects.toThrow(/összesítése nem egyezik|minimális kosárérték/);
  });

  it("refuses adding items to an earlier order", async () => {
    const [old] = await sys(sql`select id from orders where customer_id = ${u.bence.customerId} limit 1`);
    await expect(
      raw(contextOf(u.bence), sql`insert into order_items (order_id, date, slot, meal_name, items_snapshot, unit_price, source)
        values (${old.id}, ${d(10)}, 'ebed', 'x', '[]', 1000, 'terv')`),
    ).rejects.toThrow(/éppen leadott saját rendeléshez/);
  });
});

describe("discount and price rules of a placed order", () => {
  it("refuses the prepaid weekly discount while there is no online advance payment, even for a full week", async () => {
    const days = (await freeDays(u.bence)).slice(0, 5);
    const req = base({ choices: days.flatMap((x) => plan(x, "ebed", "vacsora")), discount: "elore_fizetett" });
    const q = await quoteMyOrder(conn.db, u.bence, req);
    expect(q.ok).toBe(false);
    expect(q.errors).toContain(PREPAID_UNAVAILABLE);
    expect(q.quote?.discounts ?? []).toEqual([]);

    const count = async () => (await sys(sql`select count(*)::int as n from orders`))[0].n;
    const before = await count();
    const r = await place(u.bence, req);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toContain(PREPAID_UNAVAILABLE);
    expect(await count()).toBe(before);
    // Without the discount the same order is fine.
    expect((await quoteMyOrder(conn.db, u.bence, { ...req, discount: "nincs" })).errors).toEqual([]);
  });

  it("keeps a placed order's prices when the pricing version or an ingredient's price changes later", async () => {
    const admin = await login("admin@example.hu");
    // Menu dishes on two free days of the order window: the plan's own days run out on some weekdays (the demo
    // plan ends on the Sunday of next week and the tests above take its days), the menu's do not.
    const [c, other] = await freeDays(u.bence, false);
    const menu = (await getOrderContext(conn.db, u.bence)).menu;
    const lunch = menu.ebed.find((m) => m.blocked === null)!;
    const dinner = menu.vacsora.find((m) => m.blocked === null)!;
    const fromMenu = (date: string) => [
      { date, slot: "ebed" as const, source: "etlap" as const, recipeId: lunch.recipeId },
      { date, slot: "vacsora" as const, source: "etlap" as const, recipeId: dinner.recipeId },
    ];
    const r = await place(u.bence, base({ choices: fromMenu(c) }));
    if (!r.ok) throw new Error(r.errors.join(" "));
    const read = async () => {
      const [o] = await sys(sql`select id, meals_subtotal, packaging_total, delivery_total, discount_total, total, pricing_settings_id from orders where number = ${r.number}`);
      const items = await sys(sql`select unit_price, items_snapshot from order_items where order_id = ${o.id} order by id`);
      return { o, items };
    };
    const before = await read();
    const otherReq = base({ choices: fromMenu(other) });
    const quoteBefore = (await quoteMyOrder(conn.db, u.bence, otherReq)).quote!;

    // A new, dearer pricing version takes over, and an ingredient of the order gets twice as expensive.
    const versions = await arak.listPricingVersions(conn.db, admin);
    const current = versions.find((v) => v.active)!;
    const input: arak.PricingInput = {
      ...current,
      note: "Drágább csomagolás és szállítás",
      packagingPerMeal: { komposztalhato: current.packagingPerMeal.komposztalhato + 50, visszavalthato: current.packagingPerMeal.visszavalthato + 50 },
      deliveryFeePerDrop: current.deliveryFeePerDrop + 300,
    };
    const created = await arak.createPricingVersion(conn.db, admin, input, true);
    expect(created.ok).toBe(true);
    const ingredientId = (before.items[0].items_snapshot as { ingredientId?: number }[]).find((x) => typeof x.ingredientId === "number")!.ingredientId!;
    const ing = (await kinalat.getIngredient(conn.db, admin, ingredientId))!;
    const saved = await kinalat.saveIngredient(conn.db, admin, ingredientId, {
      slug: ing.slug,
      name: ing.name,
      unit: ing.unit,
      category: ing.category,
      kcal: ing.kcal,
      protein: ing.protein,
      carbs: ing.carbs,
      fat: ing.fat,
      pieceWeight: ing.pieceWeight,
      purchasePricePerKg: (ing.purchasePricePerKg ?? 1000) * 2,
      yieldFactor: ing.yieldFactor,
      allergens: ing.allergens,
      amountBasis: ing.amountBasis,
      standalone: ing.standalone,
      dietTags: ing.dietTags,
      active: ing.active,
    });
    expect(saved.ok).toBe(true);

    // New orders are priced by the new version ...
    const quoteAfter = (await quoteMyOrder(conn.db, u.bence, otherReq)).quote!;
    expect(quoteAfter.packagingTotal).toBe(quoteBefore.packagingTotal + 50 * 2);
    // ... the placed one keeps every amount and line of its snapshot, for the guest as well.
    expect(await read()).toEqual(before);
    expect((await getMyOrderDetail(conn.db, u.bence, r.number))?.total).toBe(before.o.total);

    expect((await arak.activatePricingVersion(conn.db, admin, current.id)).ok).toBe(true);
  });
});
