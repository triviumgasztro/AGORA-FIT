import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, CONSENT_VERSION, createSession, registerCustomer, resolveSession, type AuthUser } from "@/server/auth/core";
import { getMyHealthProfile, parseHealthInput, saveMyHealthProfile } from "@/server/dal/allergies";
import { getOrderContext } from "@/server/dal/orders";
import { todayIso } from "@/lib/ordering/calendar";

/* Package 2: the guest records their own allergies and avoided ingredients; future orders are re-checked. */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = todayIso(Date.now());
const u = {} as Record<"bence" | "eszter" | "uj", AuthUser>;
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.bence = await login("toth.bence@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  const r = await registerCustomer(conn.db, {
    lastName: "Új", firstName: "Vendég", email: "uj.allergia@teszt.hu", phone: "+36 30 123 4567", password: PASSWORD,
    passwordConfirm: PASSWORD, trainerCode: "", acceptTerms: true, acceptHealthData: true,
  });
  expect(r.ok).toBe(true);
  u.uj = await login("uj.allergia@teszt.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("the guest's allergy profile", () => {
  it("shows what the guest recorded, the ingredient list and the active health-data consent", async () => {
    const p = await getMyHealthProfile(conn.db, u.bence);
    expect(p.allergies).toEqual({ diofelek: "allergia" });
    expect(p.dislikes.length).toBe(1);
    expect(p.ingredients.find((i) => i.id === p.dislikes[0])?.name).toMatch(/zeller/i);
    expect(p.consent?.version).toBeTruthy();
    expect(p.conflicts).toEqual([]);
  });

  it("refuses unknown allergens, severities and ingredients", async () => {
    expect(parseHealthInput({ allergies: { kakao: "allergia" }, dislikes: [] })).toBeNull();
    expect(parseHealthInput({ allergies: { tej: "nagyon" }, dislikes: [] })).toBeNull();
    expect(parseHealthInput({ allergies: {}, dislikes: [-1] })).toBeNull();
    expect(await saveMyHealthProfile(conn.db, u.uj, { allergies: {}, dislikes: [999999], consent: false })).toEqual({ ok: false, errors: ["Ismeretlen alapanyag."] });
  });

  it("a new allergy re-checks the future orders: the clashing meals are marked and can no longer be ordered", async () => {
    const before = await getMyHealthProfile(conn.db, u.bence);
    const r = await saveMyHealthProfile(conn.db, u.bence, { allergies: { ...before.allergies, tojas: "allergia" }, dislikes: before.dislikes, consent: false });
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.newConflicts).toBeGreaterThan(0);
    const after = await getMyHealthProfile(conn.db, u.bence);
    expect(after.allergies).toEqual({ diofelek: "allergia", tojas: "allergia" });
    expect(after.conflicts.length).toBe(r.conflicts);
    expect(after.conflicts.every((c) => c.number === "AF-2026-0421" && c.date > today)).toBe(true);
    const ctx = await getOrderContext(conn.db, u.bence);
    const eggDishes = Object.values(ctx.menu).flat().filter((d) => d.allergens.includes("tojas"));
    expect(eggDishes.length).toBeGreaterThan(0);
    expect(eggDishes.every((d) => d.blocked !== null)).toBe(true);
    // The change is logged (who, when) by the database.
    const [log] = await sys(sql`select count(*)::int as n from audit_log where entity = 'customer_allergies' and entity_id = ${u.bence.customerId}`);
    expect(log.n as number).toBeGreaterThan(0);
  });

  it("removes what the guest no longer gives, and changes the severity", async () => {
    const r = await saveMyHealthProfile(conn.db, u.bence, { allergies: { tojas: "sulyos" }, dislikes: [], consent: false });
    expect(r.ok).toBe(true);
    const p = await getMyHealthProfile(conn.db, u.bence);
    expect(p.allergies).toEqual({ tojas: "sulyos" });
    expect(p.dislikes).toEqual([]);
    // Another guest's data is untouched.
    expect((await getMyHealthProfile(conn.db, u.eszter)).allergies).toMatchObject({ rakfelek: "allergia" });
  });

  it("needs an active consent to the processing of health data; it can be given on the page", async () => {
    await sys(sql`update consents set withdrawn_at = now() where user_id = ${u.uj.userId} and kind = 'egeszsegugyi'`);
    expect((await getMyHealthProfile(conn.db, u.uj)).consent).toBeNull();
    const refused = await saveMyHealthProfile(conn.db, u.uj, { allergies: { tej: "intolerancia" }, dislikes: [], consent: false });
    expect(refused.ok).toBe(false);
    expect((await getMyHealthProfile(conn.db, u.uj)).allergies).toEqual({});
    const saved = await saveMyHealthProfile(conn.db, u.uj, { allergies: { tej: "intolerancia" }, dislikes: [], consent: true });
    expect(saved.ok).toBe(true);
    const p = await getMyHealthProfile(conn.db, u.uj);
    expect(p.consent?.version).toBe(CONSENT_VERSION);
    expect(p.allergies).toEqual({ tej: "intolerancia" });
  });
});
