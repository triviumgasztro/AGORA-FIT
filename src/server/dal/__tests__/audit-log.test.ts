import { pinDatabaseToday } from "./test-clock";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import { AUDIT_PAGE_SIZE, listAuditLog, parseAuditFilter, type AuditFilter } from "@/server/dal/admin-audit";
import { setOrderStatus, setPaymentStatus } from "@/server/dal/admin-orders";
import { setRecipeStatus } from "@/server/dal/admin-kinalat";
import { addDays, mondayOf, todayIso } from "@/lib/ordering/calendar";

/*
 * The admin's log view (2026-12-18): the audit log and the orders' state history in one list, filterable by who,
 * what, when and what it concerned; read only – the screen offers no change and the database refuses one.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const realToday = todayIso(Date.now());
const today = realToday <= addDays(mondayOf(realToday), 3) ? realToday : addDays(mondayOf(realToday), 7);
const u = {} as Record<"kitchen" | "admin" | "bence" | "trainer", AuthUser>;
const none: AuditFilter = { user: null, action: null, target: null, subject: null, from: null, to: null, page: 1 };

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const asAdmin = (q: SQL) =>
  withContext(conn.db, contextOf(u.admin), (tx) => tx.execute(q)).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
  });
const list = (f: Partial<AuditFilter>) => listAuditLog(conn.db, u.admin, { ...none, ...f });

let ingredient = { id: 0, name: "" };
let recipe = { id: 0, name: "" };
let order = { id: 0, number: "" };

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
  // Some logged changes by the admin: an ingredient's allergens, a recipe withdrawn, an order's state and payment.
  const [i] = await sys(sql`select id, name from ingredients where allergens is not null and not ('szezammag' = any(allergens)) order by id limit 1`);
  ingredient = { id: i.id as number, name: i.name as string };
  await asAdmin(sql`update ingredients set allergens = array_append(allergens, 'szezammag'::allergen) where id = ${ingredient.id}`);
  const [r] = await sys(sql`select r.id, r.name from recipes r where r.status = 'jovahagyva' and r.active order by r.id desc limit 1`);
  recipe = { id: r.id as number, name: r.name as string };
  expect((await setRecipeStatus(conn.db, u.admin, recipe.id, "archivalt")).ok).toBe(true);
  const [o] = await sys(sql`select id, number from orders where number = 'AF-2026-0421'`);
  order = { id: o.id as number, number: o.number as string };
  expect((await setOrderStatus(conn.db, u.admin, order.id, "visszaigazolva", "Ellenőrizve")).ok).toBe(true);
  expect((await setPaymentStatus(conn.db, u.admin, order.id, "fizetve", "készpénz")).ok).toBe(true);
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("the admin's log view", () => {
  it("lists both logs, newest first, with who, what and the subject by name", async () => {
    const { entries, total, actions } = await list({});
    expect(total).toBeGreaterThan(4);
    for (let i = 1; i < entries.length; i++) expect(entries[i - 1].at >= entries[i].at).toBe(true);
    expect(actions).toEqual(expect.arrayContaining(["update", "recept_allapot", "allapotvaltas", "fizetes"]));
    const pay = entries.find((e) => e.action === "fizetes" && e.entityId === order.id)!;
    expect(pay).toMatchObject({ subject: order.number, href: `/admin/rendelesek/${order.id}`, userEmail: "admin@example.hu", role: "admin" });
    expect(pay.details).toMatchObject({ from_payment: "fizetesre_var", to_payment: "fizetve", note: "készpénz" });
  });

  it("filters by action, by what it concerned and its name, by who, and by date", async () => {
    // Every change of a recipe's state is logged (0021), not only one that held order lines.
    const withdrawn = await list({ action: "recept_allapot" });
    expect(withdrawn.entries.length).toBeGreaterThan(0);
    expect(withdrawn.entries.every((e) => e.action === "recept_allapot")).toBe(true);
    expect(withdrawn.entries[0]).toMatchObject({ subject: recipe.name, href: `/admin/receptek/${recipe.id}`, userEmail: "admin@example.hu" });
    expect(withdrawn.entries[0].details).toMatchObject({ old: { status: "jovahagyva" }, new: { status: "archivalt" } });

    const ing = await list({ target: "alapanyag", subject: ingredient.name });
    const allergens = ing.entries.find((e) => e.entity === "ingredient_allergens")!;
    expect(allergens).toMatchObject({ subject: ingredient.name, href: `/admin/alapanyagok/${ingredient.id}` });
    expect(allergens.details.new).toContain("szezammag");
    expect(ing.entries.every((e) => ["ingredients", "ingredient_allergens", "ingredient_cross_contact"].includes(e.entity))).toBe(true);

    const ord = await list({ target: "rendeles", subject: order.number });
    expect(ord.entries.map((e) => e.action)).toEqual(expect.arrayContaining(["allapotvaltas", "fizetes"]));
    expect(ord.entries.every((e) => e.subject?.startsWith(order.number))).toBe(true);
    // A recipe's name does not match an order filter.
    expect((await list({ target: "rendeles", subject: recipe.name })).total).toBe(0);

    const byAdmin = await list({ user: "admin@example" });
    expect(byAdmin.total).toBeGreaterThan(0);
    expect(byAdmin.entries.every((e) => e.userEmail === "admin@example.hu")).toBe(true);
    expect((await list({ user: "nincs-ilyen-%" })).total).toBe(0);

    expect((await list({ from: addDays(realToday, 1) })).total).toBe(0);
    expect((await list({ to: "2000-01-01" })).total).toBe(0);
    expect((await list({ from: realToday, action: "fizetes" })).entries.some((e) => e.entityId === order.id)).toBe(true);
  });

  it("pages through the entries without overlap", async () => {
    const first = await list({});
    if (first.total <= AUDIT_PAGE_SIZE) {
      expect(first.entries).toHaveLength(first.total);
      return;
    }
    const second = await list({ page: 2 });
    const keys = new Set(first.entries.map((e) => e.key));
    expect(second.entries.some((e) => keys.has(e.key))).toBe(false);
  });

  it("parses the filter safely", () => {
    expect(parseAuditFilter({ muvelet: "x'; drop", targy: "semmi", oldal: "-3", tol: "2026-13", ig: "tegnap", ki: ["a"] })).toEqual(none);
    expect(parseAuditFilter({ muvelet: "fizetes", targy: "recept", oldal: "3", tol: "2026-12-01", ig: "2026-12-31", ki: " admin ", erintett: " AF " })).toEqual({
      user: "admin",
      action: "fizetes",
      target: "recept",
      subject: "AF",
      from: "2026-12-01",
      to: "2026-12-31",
      page: 3,
    });
  });

  it("is read only: no one edits or deletes a log entry, and only the admin reads the view", async () => {
    await expect(asAdmin(sql`update audit_log set action = 'x'`)).rejects.toThrow();
    await expect(asAdmin(sql`delete from audit_log`)).rejects.toThrow();
    await expect(asAdmin(sql`update order_status_history set note = 'x'`)).rejects.toThrow();
    await expect(asAdmin(sql`delete from order_status_history`)).rejects.toThrow();
    for (const who of [u.kitchen, u.bence, u.trainer]) await expect(listAuditLog(conn.db, who, none)).rejects.toThrow();
    // The admin screens' single server action has no operation on the logs.
    const actions = readFileSync(join(__dirname, "../../../app/actions/admin.ts"), "utf8");
    expect(actions).not.toMatch(/admin-audit|audit_log|auditLog|order_status_history/);
  });
});
