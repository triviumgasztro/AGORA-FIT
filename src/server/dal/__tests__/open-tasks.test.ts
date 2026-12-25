import { pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, registerCustomer, resolveSession, type AuthUser } from "@/server/auth/core";
import { cancelHeldItem, listSwapCandidates, releaseHeldItem, swapOrderItem } from "@/server/dal/admin-holds";
import { cancelOrder, setPaymentStatus } from "@/server/dal/admin-orders";
import { setRecipeStatus, updateRecipeItem } from "@/server/dal/admin-kinalat";
import { assignTrainer } from "@/server/dal/admin";
import { closeRefund, getOrderRefunds, prepareRefund } from "@/server/dal/admin-refunds";
import { getRetention, setRetention } from "@/server/dal/admin-retention";
import { deliverNow, listMyNotifications, markNotificationsRead, unreadNotificationCount } from "@/server/dal/notifications";
import { getKitchenDay } from "@/server/dal/kitchen";
import { getMyHealthProfile, saveMyHealthProfile } from "@/server/dal/allergies";
import { getOrderContext, placeMyOrder, quoteMyOrder } from "@/server/dal/orders";
import { addDays, todayIso } from "@/lib/ordering/calendar";

/*
 * 0022 – the open tasks before the trial run:
 *  - a held line cannot be released into a double booking (bug fix);
 *  - the admin's meal swap: menu dish, same meal, 2-day deadline, allergen check, the ordered price kept;
 *  - refunds prepared and recorded by hand (no money moves), never more than paid;
 *  - notifications for every role, each seeing only their own; staff notices never e-mailed;
 *  - the kitchen sees cancelled lines and recipes changed since the order;
 *  - retention: the decision is recorded, nothing is deleted.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
// The swap deadline and the kitchen's lists use the database's own date (app_today()), so the demo is seeded for that
// same day. (Until 2026-12-25 the file moved "today" to the next Monday from Friday to Sunday, while the database
// kept the real date: the 2-day swap deadline then fell between the wrong lines and three tests failed at weekends.)
// TEST_TODAY=YYYY-MM-DD runs the file as on that day (./test-clock.ts), so every weekday can be checked.
const realToday = todayIso(Date.now());
const today = realToday;
const d = (n: number) => addDays(today, n);
const u = {} as Record<"kitchen" | "admin" | "bence" | "eszter" | "reka" | "trainer", AuthUser>;

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const as = (who: AuthUser, q: SQL, note = "kézzel") =>
  withContext(conn.db, contextOf(who), async (tx) => {
    await tx.execute(sql`select set_config('app.status_note', ${note}, true)`);
    return (await tx.execute(q)).rows as Record<string, unknown>[];
  }).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
  });
const statusOf = async (itemId: number) => (await sys(sql`select status::text as s from order_items where id = ${itemId}`))[0].s as string;
const line = async (order: string, date: string, slot: string) =>
  (
    await sys(sql`select oi.id, oi.unit_price, oi.recipe_id from order_items oi join orders o on o.id = oi.order_id
      where o.number = ${order} and oi.date = ${date} and oi.slot = ${slot}::meal_slot and oi.status <> 'lemondva'`)
  )[0] as { id: number; unit_price: number; recipe_id: number | null };
const inbox = async (who: AuthUser) => (await listMyNotifications(conn.db, who)).items;
const outbox = (userId: number, event: string) =>
  sys(sql`select status::text as status, payload from notifications where user_id = ${userId} and event::text = ${event} order by id`);
const menuRecipe = async (name: string) => Number((await sys(sql`select id from recipes where name = ${name}`))[0].id);

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.kitchen = await login("konyha@example.hu");
  u.admin = await login("admin@example.hu");
  u.bence = await login("toth.bence@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.reka = await login("nagy.reka@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("a held line is never released into a double booking (bug fix)", () => {
  it("refuses the release – the screen and a raw update alike – while the guest has another live line for that meal", async () => {
    const held = await line("AF-2026-0421", d(2), "reggeli");
    const health = await getMyHealthProfile(conn.db, u.bence);
    const save = (allergies: Record<string, string>) =>
      saveMyHealthProfile(conn.db, u.bence, { allergies, dislikes: health.dislikes, consent: true });
    // Bence reports an egg allergy (from his own screen): the re-check holds the egg dish.
    expect(await save({ ...health.allergies, tojas: "allergia" })).toMatchObject({ ok: true });
    expect(await statusOf(held.id)).toBe("allergia_utkozes");
    // …and takes it back: the clash is gone, the line waits for the admin.
    expect(await save({ ...health.allergies })).toMatchObject({ ok: true });

    // Meanwhile another live line for the same day and meal (another order of his).
    const [dup] = await sys(sql`insert into orders
      select (jsonb_populate_record(null::orders, to_jsonb(o) || jsonb_build_object(
        'id', nextval(pg_get_serial_sequence('orders', 'id')), 'number', 'AF-TESZT-0001', 'status', 'leadva', 'risk_acknowledgement_id', null))).*
      from orders o where o.number = 'AF-2026-0421' returning id`);
    const [other] = await sys(sql`insert into order_items (order_id, date, slot, meal_name, items_snapshot, ingredient_cost, unit_price, quantity, source, recipe_id, diet_id, status)
      select ${dup.id}, date, slot, meal_name, items_snapshot, ingredient_cost, unit_price, quantity, source, recipe_id, diet_id, 'aktiv'
      from order_items where id = ${held.id} returning id`);

    const r = await releaseHeldItem(conn.db, u.admin, held.id, "Egyeztetve");
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/kettős rendelés/) });
    await expect(as(u.admin, sql`update order_items set status = 'aktiv' where id = ${held.id}`)).rejects.toThrow(/már van másik aktív tétele/);
    expect(await statusOf(held.id)).toBe("allergia_utkozes");

    // The other order is cancelled: now it can be released.
    await sys(sql`update order_items set status = 'lemondva' where id = ${other.id}`);
    expect(await releaseHeldItem(conn.db, u.admin, held.id, "Egyeztetve, a másik rendelés lemondva")).toEqual({ ok: true, value: undefined });
    expect(await statusOf(held.id)).toBe("aktiv");
  });
});

describe("the admin's meal swap", () => {
  it("lists the menu's dishes for the same meal with the database's allergen verdict", async () => {
    const bencesBreakfast = await line("AF-2026-0421", d(2), "reggeli");
    const options = await listSwapCandidates(conn.db, u.admin, bencesBreakfast.id);
    expect(options.length).toBeGreaterThan(0);
    // Bence is allergic to tree nuts: the oat porridge with almonds is offered but refused.
    const nuts = options.find((o) => /mandul/i.test(o.name))!;
    expect(nuts.problem).toBe("Az étel összetevőként tartalmazza: diófélék");
    expect(await swapOrderItem(conn.db, u.admin, bencesBreakfast.id, nuts.recipeId, "teszt")).toMatchObject({ ok: false, error: expect.stringMatching(/nem rendelhető/) });
    expect(await statusOf(bencesBreakfast.id)).toBe("aktiv");
    // Its own dish is not offered.
    expect(options.some((o) => o.recipeId === bencesBreakfast.recipe_id)).toBe(false);
  });

  it("swaps for an approved menu dish: old line cancelled, new one checked, the ordered price kept, the difference recorded", async () => {
    const old = await line("AF-2026-0412", d(2), "ebed");
    const salmon = await menuRecipe("Lazac édesburgonyával és brokkolival");
    const [before] = await sys(sql`select total from orders where number = 'AF-2026-0412'`);
    expect(await swapOrderItem(conn.db, u.admin, old.id, salmon, "  ")).toMatchObject({ ok: false, error: expect.stringMatching(/okát/) });
    // Another meal's dish, or the deadline gone: refused by the database.
    expect(await swapOrderItem(conn.db, u.admin, old.id, await menuRecipe("Spenótos tojásrántotta teljes kiőrlésű kenyérrel"), "x")).toMatchObject({
      ok: false,
      error: expect.stringMatching(/ugyanarra az étkezésre/),
    });
    const tomorrow = await line("AF-2026-0412", d(1), "ebed");
    expect(await swapOrderItem(conn.db, u.admin, tomorrow.id, salmon, "x")).toMatchObject({ ok: false, error: expect.stringMatching(/határidő/) });

    const r = await swapOrderItem(conn.db, u.admin, old.id, salmon, "A vendég kérte telefonon");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [listPrice] = await sys(sql`select cr.price from catalog_recipes cr join catalogs c on c.id = cr.catalog_id
      where cr.recipe_id = ${salmon} and c.kind = 'etlap' and c.active`);
    expect(r.value.difference).toBe(Number(listPrice.price) - old.unit_price);
    expect(await statusOf(old.id)).toBe("lemondva");
    const [n] = await sys(sql`select status::text as status, unit_price, source::text as source, recipe_id, meal_name, date::text as date, slot::text as slot,
      jsonb_array_length(items_snapshot) as parts from order_items where id = ${r.value.newItemId}`);
    expect(n).toMatchObject({ status: "aktiv", unit_price: old.unit_price, source: "etlap", recipe_id: salmon, date: d(2), slot: "ebed" });
    expect(Number(n.parts)).toBeGreaterThan(0);
    // The order's price does not change.
    expect((await sys(sql`select total from orders where number = 'AF-2026-0412'`))[0].total).toBe(before.total);
    // Recorded, logged, the guest told (without prices).
    const [swap] = await sys(sql`select note, kept_price, list_price, difference from order_item_swaps where old_item_id = ${old.id}`);
    expect(swap).toMatchObject({ note: "A vendég kérte telefonon", kept_price: old.unit_price, difference: r.value.difference });
    expect((await sys(sql`select 1 from audit_log where action = 'etel_csere' and entity_id = ${r.value.newItemId}`)).length).toBe(1);
    const told = await outbox(u.eszter.userId, "etel_csere");
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ status: "varakozik", payload: { audience: "vendeg", newMeal: "Lazac édesburgonyával és brokkolival" } });
    expect(JSON.stringify(told[0].payload)).not.toMatch(/price|Ft|note|telefonon/);
    // The cancelled line is final; one live line per meal stays the rule.
    expect(await swapOrderItem(conn.db, u.admin, old.id, salmon, "újra")).toMatchObject({ ok: false });
    await expect(
      sys(sql`insert into order_items (order_id, date, slot, meal_name, items_snapshot, unit_price, quantity, source, status)
        select order_id, date, slot, meal_name, items_snapshot, unit_price, quantity, 'terv', 'aktiv' from order_items where id = ${r.value.newItemId}`),
    ).rejects.toThrow();
  });

  it("only the admin swaps or lists candidates; no one else reaches the database function", async () => {
    const any = await line("AF-2026-0412", d(3), "ebed");
    for (const who of [u.kitchen, u.eszter, u.trainer]) {
      await expect(swapOrderItem(conn.db, who, any.id, 1, "x")).rejects.toThrow();
      await expect(listSwapCandidates(conn.db, who, any.id)).rejects.toThrow();
      await expect(as(who, sql`select app_admin_swap_item(${any.id}, 1, 'x')`)).rejects.toThrow();
      await expect(as(who, sql`select * from order_item_swaps`)).rejects.toThrow();
    }
  });
});

describe("the kitchen: recipe changes and cancelled lines", () => {
  it("flags a dish whose recipe changed after the order, and lists swapped-out lines as not to make", async () => {
    const salmon = await menuRecipe("Lazac édesburgonyával és brokkolival");
    let day = await getKitchenDay(conn.db, u.kitchen, d(2));
    const dish = () => day.dishes.find((x) => x.recipeId === salmon)!;
    expect(dish().changedSinceOrder).toEqual([]);
    expect(day.cancelled.some((c) => c.orderNumber === "AF-2026-0412" && c.slot === "ebed" && /kicserélték/.test(c.reason))).toBe(true);
    expect(day.labels.some((l) => l.orderNumber === "AF-2026-0412" && l.slot === "ebed" && l.name !== dish().name)).toBe(false);

    // The admin edits the recipe (same amount: still a change of the card).
    const [item] = await sys(sql`select id, amount, min_amount, max_amount from recipe_items where recipe_id = ${salmon} order by position, id limit 1`);
    const edit = await updateRecipeItem(conn.db, u.admin, Number(item.id), {
      amount: Number(item.amount),
      minAmount: item.min_amount === null ? null : Number(item.min_amount),
      maxAmount: item.max_amount === null ? null : Number(item.max_amount),
    });
    expect(edit.ok).toBe(true);
    day = await getKitchenDay(conn.db, u.kitchen, d(2));
    expect(dish().changedSinceOrder).toContain("AF-2026-0412");
  });

  it("a withdrawn recipe holds the line, tells the guest, the kitchen and the diets' trainer; a release tells them again", async () => {
    const salmon = await menuRecipe("Lazac édesburgonyával és brokkolival");
    const swapped = await line("AF-2026-0412", d(2), "ebed");
    expect((await setRecipeStatus(conn.db, u.admin, salmon, "archivalt")).ok).toBe(true);
    expect(await statusOf(swapped.id)).toBe("recept_visszavonva");

    const guest = await outbox(u.eszter.userId, "tetel_visszatartva");
    expect(guest.at(-1)).toMatchObject({ status: "varakozik", payload: { audience: "vendeg", kind: "recept", orderNumber: "AF-2026-0412" } });
    const kitchen = (await inbox(u.kitchen)).filter((n) => n.event === "tetel_visszatartva");
    expect(kitchen.length).toBeGreaterThan(0);
    expect(kitchen[0].subject).toMatch(/ne készítsd el/);
    // Kitchen notices are never e-mailed.
    expect((await outbox(u.kitchen.userId, "tetel_visszatartva")).every((n) => n.status === "belso")).toBe(true);
    // The trainer of the diets that use it (Bence's) is told by e-mail; Bence in the app.
    const coach = await outbox(u.trainer.userId, "recept_visszavonva");
    expect(coach).toHaveLength(1);
    expect(coach[0]).toMatchObject({ status: "varakozik", payload: { audience: "edzo", recipeName: "Lazac édesburgonyával és brokkolival" } });
    expect((await outbox(u.bence.userId, "recept_visszavonva"))[0]).toMatchObject({ status: "belso" });

    expect((await setRecipeStatus(conn.db, u.admin, salmon, "jovahagyva")).ok).toBe(true);
    expect(await releaseHeldItem(conn.db, u.admin, swapped.id, "A recept újra jóváhagyva")).toMatchObject({ ok: true });
    expect((await outbox(u.eszter.userId, "tetel_feloldva")).length).toBe(1);
    expect((await inbox(u.kitchen)).some((n) => n.event === "tetel_feloldva")).toBe(true);
  });
});

describe("refunds: prepared and recorded, no money moves", () => {
  it("needs a paid order, a cancelled line or the order, and never more than was paid", async () => {
    const [o] = await sys(sql`select id, total from orders where number = 'AF-2026-0421'`);
    const orderId = Number(o.id);
    const lineToCancel = await line("AF-2026-0421", d(2), "uzsonna");
    expect(await prepareRefund(conn.db, u.admin, orderId, null, 100, "x")).toMatchObject({ ok: false, error: expect.stringMatching(/kifizetett/) });
    expect((await setPaymentStatus(conn.db, u.admin, orderId, "fizetve", "átutalás")).ok).toBe(true);
    // A line still to be made: no.
    expect(await prepareRefund(conn.db, u.admin, orderId, lineToCancel.id, 100, "x")).toMatchObject({ ok: false, error: expect.stringMatching(/lemondott/) });
    // The line is cancelled (held first – withdrawn recipe – then cancelled with a reason).
    expect((await setRecipeStatus(conn.db, u.admin, lineToCancel.recipe_id!, "archivalt")).ok).toBe(true);
    expect(await cancelHeldItem(conn.db, u.admin, lineToCancel.id, "A vendég nem kér helyette mást")).toMatchObject({ ok: true, value: { paid: true } });
    expect((await setRecipeStatus(conn.db, u.admin, lineToCancel.recipe_id!, "jovahagyva")).ok).toBe(true);
    expect((await outbox(u.bence.userId, "tetel_lemondva")).length).toBe(1);

    let view = await getOrderRefunds(conn.db, u.admin, orderId);
    expect(view.canPrepare).toBe(true);
    expect(view.cancelledLines.map((l) => l.itemId)).toContain(lineToCancel.id);
    const price = view.cancelledLines.find((l) => l.itemId === lineToCancel.id)!.price;
    expect(await prepareRefund(conn.db, u.admin, orderId, lineToCancel.id, price + 1, "ár")).toMatchObject({ ok: false, error: expect.stringMatching(/több a tétel/) });
    expect(await prepareRefund(conn.db, u.admin, orderId, lineToCancel.id, 0, "ár")).toMatchObject({ ok: false });
    expect(await prepareRefund(conn.db, u.admin, orderId, lineToCancel.id, price, " ")).toMatchObject({ ok: false });
    const first = await prepareRefund(conn.db, u.admin, orderId, lineToCancel.id, price, "A lemondott uzsonna ára");
    expect(first.ok).toBe(true);
    expect(await prepareRefund(conn.db, u.admin, orderId, lineToCancel.id, 1, "még egyszer")).toMatchObject({ ok: false, error: expect.stringMatching(/már van/) });
    // In all, never more than the order's total.
    expect(await prepareRefund(conn.db, u.admin, orderId, null, Number(o.total) - price + 1, "túl sok")).toMatchObject({
      ok: false,
      error: expect.stringMatching(/végösszegénél/),
    });
    const second = await prepareRefund(conn.db, u.admin, orderId, null, 500, "Csomagolási díj jóváírása");
    expect(second.ok).toBe(true);
    view = await getOrderRefunds(conn.db, u.admin, orderId);
    expect(view.committed).toBe(price + 500);
    expect(view.remaining).toBe(Number(o.total) - price - 500);
    expect(view.cancelledLines.some((l) => l.itemId === lineToCancel.id)).toBe(false);

    // Closing: done only with how it was paid back (the guest is told); discarded only with a reason.
    if (!first.ok || !second.ok) return;
    expect(await closeRefund(conn.db, u.admin, first.value, true, " ", "")).toMatchObject({ ok: false });
    expect(await closeRefund(conn.db, u.admin, first.value, true, "banki átutalás", "")).toEqual({ ok: true, value: undefined });
    expect(await closeRefund(conn.db, u.admin, first.value, false, "", "mégsem")).toMatchObject({ ok: false, error: expect.stringMatching(/le van zárva/) });
    expect(await closeRefund(conn.db, u.admin, second.value, false, "", "")).toMatchObject({ ok: false });
    expect(await closeRefund(conn.db, u.admin, second.value, false, "", "Tévesen rögzítve")).toMatchObject({ ok: true });
    view = await getOrderRefunds(conn.db, u.admin, orderId);
    expect(view.refunds.map((r) => r.status)).toEqual(["teljesitve", "elvetve"]);
    expect(view.committed).toBe(price);
    const told = await outbox(u.bence.userId, "visszaterites");
    expect(told).toHaveLength(1);
    expect(told[0].payload).toMatchObject({ audience: "vendeg", amount: price, orderNumber: "AF-2026-0421" });
    // The payment state stays manual.
    expect((await sys(sql`select payment_status::text as p from orders where id = ${orderId}`))[0].p).toBe("fizetve");
    const logged = await sys(sql`select action from audit_log where entity = 'orders' and entity_id = ${orderId} and action like 'visszaterites%' order by id`);
    expect(logged.map((l) => l.action)).toEqual(["visszaterites_elokeszitve", "visszaterites_elokeszitve", "visszaterites_teljesitve", "visszaterites_elvetve"]);
  });

  it("only the admin reads or records refunds", async () => {
    for (const who of [u.kitchen, u.bence, u.trainer]) {
      await expect(getOrderRefunds(conn.db, who, 1)).rejects.toThrow();
      await expect(prepareRefund(conn.db, who, 1, null, 1, "x")).rejects.toThrow();
      await expect(closeRefund(conn.db, who, 1, true, "x", "")).rejects.toThrow();
      await expect(as(who, sql`select * from refunds`)).rejects.toThrow();
      await expect(as(who, sql`select app_refund_prepare(1, null, 1, 'x')`)).rejects.toThrow();
    }
    await expect(as(u.admin, sql`insert into refunds (order_id, amount, reason) values (1, 1, 'x')`)).rejects.toThrow();
    await expect(as(u.admin, sql`update refunds set amount = 1`)).rejects.toThrow();
  });
});

describe("notifications: every role, each only their own", () => {
  it("a new order tells the admins in the app; a cancelled confirmed order tells the kitchen", async () => {
    const ctx = await getOrderContext(conn.db, u.reka);
    const dish = ctx.menu.vacsora.find((m) => m.blocked === null)!;
    const req = {
      choices: [{ date: d(6), slot: "vacsora" as const, source: "etlap" as const, recipeId: dish.recipeId }],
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
    const fresh = (await inbox(u.admin)).find((n) => n.event === "uj_rendeles" && n.text.includes(placed.number))!;
    expect(fresh.subject).toBe(`Új rendelés: ${placed.number}`);
    expect(fresh.read).toBe(false);
    // Staff notices stay in the app: the outbox does not send them.
    expect((await deliverNow(conn.db, u.admin)).ok).toBe(true);
    expect((await outbox(u.admin.userId, "uj_rendeles")).every((n) => n.status === "belso")).toBe(true);

    // Eszter's confirmed order is cancelled: the kitchen is told; the lines show as "do not make".
    const [o] = await sys(sql`select id from orders where number = 'AF-2026-0412'`);
    expect((await cancelOrder(conn.db, u.admin, Number(o.id), "A vendég lemondta")).ok).toBe(true);
    const notice = (await inbox(u.kitchen)).find((n) => n.event === "rendeles_lemondva")!;
    expect(notice.subject).toMatch(/AF-2026-0412/);
    expect(notice.text).not.toMatch(/Kovács Eszter|kovacs/);
    const day = await getKitchenDay(conn.db, u.kitchen, d(3));
    expect(day.labels.some((l) => l.orderNumber === "AF-2026-0412")).toBe(false);
    expect(day.cancelled.filter((c) => c.orderNumber === "AF-2026-0412").every((c) => c.reason === "a rendelést lemondták")).toBe(true);
    expect(day.cancelled.some((c) => c.orderNumber === "AF-2026-0412")).toBe(true);
  });

  it("a trainer assignment tells the guest and the trainer; a registration with a trainer's code tells the trainer", async () => {
    expect((await assignTrainer(conn.db, u.admin, u.reka.customerId!, 1, "Kérésre")).ok).toBe(true);
    expect((await outbox(u.reka.userId, "edzo_hozzarendelve"))[0]).toMatchObject({ status: "varakozik", payload: { audience: "vendeg" } });
    const coach = (await outbox(u.trainer.userId, "edzo_hozzarendelve")).map((n) => n.payload as Record<string, unknown>);
    expect(coach.some((p) => p.audience === "edzo" && /Nagy Réka/.test(String(p.guest)))).toBe(true);

    const reg = await registerCustomer(conn.db, {
      lastName: "Kódos",
      firstName: "Kata",
      email: "kodos.kata@teszt.hu",
      phone: "+36 30 123 4567",
      password: PASSWORD,
      passwordConfirm: PASSWORD,
      trainerCode: "SZABO-D-24",
      acceptTerms: true,
      acceptHealthData: true,
    });
    expect(reg).toMatchObject({ ok: true, linked: true });
    expect((await inbox(u.trainer)).some((n) => n.event === "edzo_hozzarendelve" && n.subject.includes("Kódos Kata"))).toBe(true);
  });

  it("the inbox shows only the caller's own messages, never a password link; marking read touches only one's own", async () => {
    const reka = await inbox(u.reka);
    const bence = await inbox(u.bence);
    expect(bence.length).toBeGreaterThan(0);
    const rekaIds = new Set(reka.map((n) => n.id));
    expect(bence.some((n) => rekaIds.has(n.id))).toBe(false);
    // Someone else's ids: nothing changes.
    expect(await markNotificationsRead(conn.db, u.reka, bence.map((n) => n.id))).toEqual({ ok: true, value: 0 });
    expect((await inbox(u.bence)).every((n) => !n.read)).toBe(true);
    const before = await unreadNotificationCount(conn.db, u.bence);
    expect(await markNotificationsRead(conn.db, u.bence, [bence[0].id])).toEqual({ ok: true, value: 1 });
    expect(await unreadNotificationCount(conn.db, u.bence)).toBe(before - 1);
    expect(await markNotificationsRead(conn.db, u.bence, null)).toMatchObject({ ok: true });
    expect(await unreadNotificationCount(conn.db, u.bence)).toBe(0);
    // A password-reset link never shows in the inbox.
    await sys(sql`insert into notifications (event, user_id, email, payload) values ('jelszo_visszaallitas', ${u.bence.userId}, 'x@y.hu', '{"link":"https://titok"}')`);
    expect(JSON.stringify(await inbox(u.bence))).not.toMatch(/titok/);
    // Nobody reads the table directly but the staff.
    for (const who of [u.bence, u.trainer, u.kitchen]) await expect(as(who, sql`select * from notifications`)).rejects.toThrow();
    // A guest's messages name no allergen (only "allergen check") and carry no internal note.
    expect(JSON.stringify(bence)).not.toMatch(/diófélék|diofelek|tojas\b|Tévesen rögzítve|A vendég nem kér helyette mást|Egyeztetve/i);
  });
});

describe("retention: the decision is recorded, nothing is deleted", () => {
  it("reports every log, records a period with its basis, and deletes nothing", async () => {
    const rows = await getRetention(conn.db, u.admin);
    // 2026-12-25 (0029): four categories were added on purpose (uploaded diet files, orders, MI profiles, inactive
    // accounts) – the 0022 logs are still all here; the new rules are tested in retention.test.ts.
    expect(rows.map((r) => r.kind).sort()).toEqual(
      ["ai_generations", "ai_profiles", "audit_log", "diet_uploads", "inactive_accounts", "notifications", "order_status_history", "orders", "password_resets", "sessions"],
    );
    expect(rows.every((r) => r.months === null && r.older === null)).toBe(true);
    const audit = rows.find((r) => r.kind === "audit_log")!;
    expect(audit.total).toBeGreaterThan(0);

    expect(await setRetention(conn.db, u.admin, "audit_log", 24, "")).toMatchObject({ ok: false });
    expect(await setRetention(conn.db, u.admin, "audit_log", 0, "x")).toMatchObject({ ok: false });
    // "orders" is a category since 0029, so the unknown one is checked with another name.
    expect(await setRetention(conn.db, u.admin, "nincs_ilyen", 24, "x")).toMatchObject({ ok: false });
    expect(await setRetention(conn.db, u.admin, "notifications", 1, "Jogi vélemény szerint (teszt)")).toEqual({ ok: true, value: undefined });
    const counts = async () => Number((await sys(sql`select count(*)::int as n from notifications`))[0].n);
    const n = await counts();
    const after = (await getRetention(conn.db, u.admin)).find((r) => r.kind === "notifications")!;
    expect(after).toMatchObject({ months: 1, note: "Jogi vélemény szerint (teszt)" });
    expect(after.older).toBe(0);
    expect(await counts()).toBe(n);
    expect((await sys(sql`select details from audit_log where action = 'megorzes_beallitas'`))[0].details).toMatchObject({ kind: "notifications", old: null, new: 1 });
    // Back to "no decision".
    expect(await setRetention(conn.db, u.admin, "notifications", null, "Visszavonva")).toMatchObject({ ok: true });

    for (const who of [u.kitchen, u.bence, u.trainer]) {
      await expect(getRetention(conn.db, who)).rejects.toThrow();
      await expect(as(who, sql`select app_retention_set('audit_log', 1, 'x')`)).rejects.toThrow();
    }
    await expect(as(u.admin, sql`update retention_policies set months = 1`)).rejects.toThrow();
  });
});
