import { pinDatabaseToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import { cancelHeldItem, listHeldItems, parseHoldFilter, releaseHeldItem } from "@/server/dal/admin-holds";
import { setPaymentStatus } from "@/server/dal/admin-orders";
import { setRecipeStatus } from "@/server/dal/admin-kinalat";
import { addDays, mondayOf, todayIso } from "@/lib/ordering/calendar";

/*
 * The admin's list of held order lines (0018, 0019): why, whose, which meal, since when; release only with a reason
 * and only once the cause is gone (the database checks – no override), or cancel with a reason. Every hold and
 * decision is kept and logged. A partial refund is not handled: cancelling a line of a paid order says so.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const realToday = todayIso(Date.now());
const today = realToday <= addDays(mondayOf(realToday), 3) ? realToday : addDays(mondayOf(realToday), 7);
const d = (n: number) => addDays(today, n);
const u = {} as Record<"kitchen" | "admin" | "bence" | "trainer", AuthUser>;

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const asAdmin = (q: SQL) =>
  withContext(conn.db, contextOf(u.admin), async (tx) => {
    await tx.execute(sql`select set_config('app.status_note', 'kézzel', true)`);
    return (await tx.execute(q)).rows;
  }).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
  });
const statusOf = async (itemId: number) => (await sys(sql`select status::text as s from order_items where id = ${itemId}`))[0].s as string;
const open = async (q: string | null = null) => (await listHeldItems(conn.db, u.admin, { state: "nyitott", kind: null, q })).rows;

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.kitchen = await login("konyha@example.hu");
  u.admin = await login("admin@example.hu");
  u.bence = await login("toth.bence@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("held lines: an allergy clash", () => {
  it("is listed with its reason, cannot be released while the clash stands – not even by hand – and only with a reason after", async () => {
    // A future line of Bence's 0421 and an allergen of its stored portion that Bence has not reported.
    const [line] = await sys(sql`select oi.id, a::text as allergen from order_items oi join orders o on o.id = oi.order_id,
        jsonb_array_elements(oi.items_snapshot) e join ingredients i on i.id = (e->>'ingredientId')::int, unnest(i.allergens) a
      where o.number = 'AF-2026-0421' and oi.status = 'aktiv' and oi.date >= ${d(2)}
        and not exists (select 1 from customer_allergies ca where ca.customer_id = ${u.bence.customerId} and ca.allergen = a)
      order by oi.date, oi.id limit 1`);
    expect(line).toBeDefined();
    const itemId = line.id as number;
    // Bence reports it: the re-check holds the line.
    await sys(sql`insert into customer_allergies (customer_id, allergen, severity) values (${u.bence.customerId}, ${line.allergen}::allergen, 'allergia')`);
    expect(await statusOf(itemId)).toBe("allergia_utkozes");

    const held = (await open()).find((h) => h.itemId === itemId)!;
    expect(held).toMatchObject({ kind: "allergia", orderNumber: "AF-2026-0421", resolution: null, heldBy: "rendszer (automatikus ellenőrzés)" });
    expect(held.guestName).toMatch(/Tóth/);
    expect(held.reason.length).toBeGreaterThan(5);
    expect(held.releaseProblem).toMatch(/Allergiaütközés/);
    // Showing allergy reasons is a view of health data: logged.
    const [view] = await sys(sql`select details from audit_log where action = 'megtekintes' and entity = 'customer_allergies'
      and entity_id = ${u.bence.customerId} order by id desc limit 1`);
    expect(view.details).toEqual({ where: "visszatartott_tetelek" });
    // The hold itself is logged too.
    expect((await sys(sql`select 1 from audit_log where action = 'visszatartas' and entity = 'order_items' and entity_id = ${itemId}`)).length).toBe(1);

    // No override: neither the screen's action nor a raw update by the admin, with a reason or without.
    const r = await releaseHeldItem(conn.db, u.admin, itemId, "A vendég szerint nem gond");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/Nem oldható fel: Allergiaütközés/);
    await expect(asAdmin(sql`update order_items set status = 'aktiv' where id = ${itemId}`)).rejects.toThrow(/nem rendelhető/);
    expect(await statusOf(itemId)).toBe("allergia_utkozes");

    // The clash goes away (the report was a mistake): the line stays held until the admin decides, with a reason.
    await sys(sql`delete from customer_allergies where customer_id = ${u.bence.customerId} and allergen = ${line.allergen}::allergen`);
    expect(await statusOf(itemId)).toBe("allergia_utkozes");
    expect((await open()).find((h) => h.itemId === itemId)!.releaseProblem).toBeNull();
    expect(await releaseHeldItem(conn.db, u.admin, itemId, "   ")).toMatchObject({ ok: false, error: expect.stringMatching(/indok/) });
    expect(await releaseHeldItem(conn.db, u.admin, itemId, "A vendég tévesen jelölte, telefonon egyeztetve")).toEqual({ ok: true, value: undefined });
    expect(await statusOf(itemId)).toBe("aktiv");

    const closed = (await listHeldItems(conn.db, u.admin, { state: "lezart", kind: "allergia", q: "AF-2026-0421" })).rows.find((h) => h.itemId === itemId)!;
    expect(closed).toMatchObject({ resolution: "feloldva", resolutionNote: "A vendég tévesen jelölte, telefonon egyeztetve" });
    expect(closed.resolvedBy).toMatch(/\S/);
    expect(closed.resolvedAt).not.toBeNull();
    const [log] = await sys(sql`select details from audit_log where action = 'visszatartas_feloldva' and entity_id = ${itemId}`);
    expect(log.details).toMatchObject({ order_number: "AF-2026-0421", note: "A vendég tévesen jelölte, telefonon egyeztetve" });
    // Released twice? There is nothing to release.
    expect(await releaseHeldItem(conn.db, u.admin, itemId, "még egyszer")).toMatchObject({ ok: false });
  });
});

describe("held lines: a withdrawn recipe", () => {
  it("is released only once the recipe is approved again; cancelled with a reason; a paid order is told that a partial refund is not handled", async () => {
    const [line] = await sys(sql`select oi.id, oi.recipe_id, o.id as order_id from order_items oi join orders o on o.id = oi.order_id
      where o.number = 'AF-2026-0421' and oi.recipe_id is not null and oi.status = 'aktiv' and oi.date >= ${d(2)} order by oi.date desc, oi.id limit 1`);
    const itemId = line.id as number;
    expect((await setRecipeStatus(conn.db, u.admin, line.recipe_id as number, "archivalt")).ok).toBe(true);
    const held = (await listHeldItems(conn.db, u.admin, { state: "nyitott", kind: "recept", q: null })).rows.find((h) => h.itemId === itemId)!;
    expect(held).toMatchObject({ kind: "recept", reason: "a receptet visszavonták" });
    expect(held.releaseProblem).toMatch(/receptjét visszavonták/);
    expect(held.heldBy).toMatch(/\S/);
    // The allergy filter does not show it.
    expect((await listHeldItems(conn.db, u.admin, { state: "nyitott", kind: "allergia", q: null })).rows.some((h) => h.itemId === itemId)).toBe(false);
    expect(await releaseHeldItem(conn.db, u.admin, itemId, "egyeztetve")).toMatchObject({ ok: false, error: expect.stringMatching(/receptjét visszavonták/) });

    // The guest paid (recorded by hand); the admin cancels the line.
    expect((await setPaymentStatus(conn.db, u.admin, line.order_id as number, "fizetve", "készpénz")).ok).toBe(true);
    expect(await cancelHeldItem(conn.db, u.admin, itemId, "")).toMatchObject({ ok: false, error: expect.stringMatching(/okát/) });
    const c = await cancelHeldItem(conn.db, u.admin, itemId, "A recept megszűnt, a vendég nem kér helyette mást");
    expect(c).toMatchObject({ ok: true, value: { paid: true } });
    expect(await statusOf(itemId)).toBe("lemondva");
    // The payment state is not changed by a line: no amount is invented.
    expect((await sys(sql`select payment_status::text as p from orders where id = ${line.order_id}`))[0].p).toBe("fizetve");
    expect((await sys(sql`select 1 from audit_log where action = 'visszatartas_lemondva' and entity_id = ${itemId}`)).length).toBe(1);
    // A cancelled line is final, even with the recipe approved again.
    expect((await setRecipeStatus(conn.db, u.admin, line.recipe_id as number, "jovahagyva")).ok).toBe(true);
    expect(await releaseHeldItem(conn.db, u.admin, itemId, "mégis")).toMatchObject({ ok: false });
    expect(await statusOf(itemId)).toBe("lemondva");
  });

  it("the list finds by guest, order number and meal; the filter is parsed safely", async () => {
    const all = (await listHeldItems(conn.db, u.admin, { state: "mind", kind: null, q: null })).rows;
    expect(all.length).toBeGreaterThan(0);
    const h = all[0];
    for (const q of [h.orderNumber, h.guestEmail, h.mealName.slice(0, 6), "tóth b"]) {
      expect((await listHeldItems(conn.db, u.admin, { state: "mind", kind: null, q })).rows.some((x) => x.holdId === h.holdId)).toBe(true);
    }
    expect((await listHeldItems(conn.db, u.admin, { state: "mind", kind: null, q: "nincs-ilyen-%_" })).rows).toEqual([]);
    expect(parseHoldFilter({ allapot: "x", tipus: "y", q: ["a"] })).toEqual({ state: "nyitott", kind: null, q: null });
    expect(parseHoldFilter({ allapot: "lezart", tipus: "recept", q: " AF " })).toEqual({ state: "lezart", kind: "recept", q: "AF" });
  });
});

describe("held lines: access", () => {
  it("only the admin lists or decides; the precheck function refuses everyone else; nobody writes the hold records by hand", async () => {
    for (const who of [u.kitchen, u.bence, u.trainer]) {
      await expect(listHeldItems(conn.db, who, { state: "nyitott", kind: null, q: null })).rejects.toThrow();
      await expect(releaseHeldItem(conn.db, who, 1, "x")).rejects.toThrow();
      await expect(cancelHeldItem(conn.db, who, 1, "x")).rejects.toThrow();
    }
    for (const who of [u.kitchen, u.bence, u.trainer]) {
      await expect(withContext(conn.db, contextOf(who), (tx) => tx.execute(sql`select app_hold_release_problem(1)`))).rejects.toThrow();
    }
    await expect(asAdmin(sql`insert into order_item_holds (order_item_id, kind, reason) values (1, 'allergia', 'x')`)).rejects.toThrow();
    await expect(asAdmin(sql`update order_item_holds set resolution_note = 'x'`)).rejects.toThrow();
    await expect(asAdmin(sql`delete from order_item_holds`)).rejects.toThrow();
  });
});
