import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, registerCustomer, type AuthUser } from "@/server/auth/core";
import * as ai from "@/server/dal/ai-plan";
import { decideAiTargets, getAiReview, setAiReviewSettings } from "@/server/dal/admin-ai";
import { todayIso } from "@/lib/ordering/calendar";
import {
  ACTIVITIES,
  ACTIVITY_FACTOR,
  activitySupported,
  computeTargets,
  suggestedActivity,
  WORK_TYPES,
  type ProfileInput,
  type Screening,
} from "@/lib/ai-planner/targets";

/*
 * The 6880 kcal daily target (found 2026-12-22 in the boundary grid) and the professional review of the targets (0025).
 *  - The formula is right: the number comes from an extreme but valid input. Checked against hand-computed values.
 *  - No health limit is invented: until the admin records a range (with its basis), every target waits for a person;
 *    outside the range it waits; an activity level the guest's own answers do not support waits too.
 *  - Waiting or refused targets give no plan; only an admin decides, with a basis, logged; the guest cannot set it.
 * The ranges below are TEST DATA, not proposals for the real values.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = todayIso(Date.now());
const u = {} as Record<"admin" | "big" | "plain" | "eager" | "trainer" | "kitchen", AuthUser>;
const noRisk: Screening = { pregnancy: false, chronicDisease: false, eatingDisorder: false, medicalDiet: false, recentSurgery: false, anaphylaxis: false };

/** The input of the 6880 kcal target: man, 18, 230 cm, 211 kg (BMI 39.9), very active, muscle gain. */
const BIG: ProfileInput = {
  sex: "ferfi",
  age: 18,
  heightCm: 230,
  weightKg: 211,
  targetWeightKg: null,
  goal: "izomepites",
  pace: "lassu",
  activity: "nagyon_aktiv",
  workType: "fizikai",
  trainingPerWeek: 6,
  trainingType: "ero",
  mealsPerDay: 5,
  dietStyle: "mindenevo",
  likedCategories: [],
};
/** An ordinary profile whose activity level its answers support. */
const PLAIN: ProfileInput = { ...BIG, age: 35, heightCm: 178, weightKg: 80, goal: "tartas", activity: "mersekelt", workType: "ulo", trainingPerWeek: 3, mealsPerDay: 3 };

const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const as = (who: AuthUser, q: SQL) =>
  withContext(conn.db, contextOf(who), async (tx) => (await tx.execute(q)).rows as Record<string, unknown>[]).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
  });
async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
async function selfGuest(email: string) {
  const r = await registerCustomer(conn.db, {
    lastName: "Célérték",
    firstName: "Vendég",
    email,
    phone: "+36 30 123 4567",
    password: PASSWORD,
    passwordConfirm: PASSWORD,
    trainerCode: "",
    acceptTerms: true,
    acceptHealthData: true,
    path: "onallo",
    acceptAiPlanning: true,
    goal: "tartas",
  });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return login(email);
}
const review = async (who: AuthUser) => (await ai.getAiStatus(conn.db, who, today)).profile!.review;
const allowed = async (who: AuthUser) => (await ai.getAiStatus(conn.db, who, today)).allowed;

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.admin = await login("admin@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
  u.kitchen = await login("konyha@example.hu");
  u.big = await selfGuest("celertek.nagy@teszt.hu");
  u.plain = await selfGuest("celertek.atlag@teszt.hu");
  u.eager = await selfGuest("celertek.aktiv@teszt.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("the 6880 kcal target: the formula", () => {
  it("is Mifflin–St Jeor × the standard activity factor + the capped surplus, in kg, cm and years", () => {
    const r = computeTargets(BIG);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 10 × 211 + 6.25 × 230 − 5 × 18 + 5 = 3462.5; × 1.9 = 6578.75; + min(10 %, 300) = 6878.75 → 6880
    expect(r.targets.bmr).toBe(3463);
    expect(r.targets.tdee).toBe(6579);
    expect(r.targets.kcal).toBe(6880);
    // A textbook check of the same formula: 70 kg, 175 cm, 30 years, man → 1648.75 kcal; woman → 1482.75 kcal.
    const ref = { ...PLAIN, weightKg: 70, heightCm: 175, age: 30, activity: "ulo" as const, goal: "tartas" as const };
    const man = computeTargets({ ...ref, sex: "ferfi" });
    const woman = computeTargets({ ...ref, sex: "no" });
    expect(man.ok && man.targets.bmr).toBe(1649);
    expect(woman.ok && woman.targets.bmr).toBe(1483);
    expect(man.ok && man.targets.tdee).toBe(Math.round(1648.75 * 1.2));
    expect(ACTIVITY_FACTOR).toEqual({ ulo: 1.2, enyhe: 1.375, mersekelt: 1.55, aktiv: 1.725, nagyon_aktiv: 1.9 });
  });
});

describe("the activity level the guest's own answers support", () => {
  it("is the same in the database as the questionnaire's suggestion, for every answer", async () => {
    const pairs = WORK_TYPES.flatMap((w) => Array.from({ length: 15 }, (_, n) => [w, n] as const));
    const db = await sys(sql.raw(`select w, n, app_ai_supported_level(w, n) as lvl from (values ${pairs.map(([w, n]) => `('${w}', ${n})`).join(",")}) v(w, n)`));
    for (const row of db) {
      expect(ACTIVITIES[Number(row.lvl)], `${row.w}/${row.n}`).toBe(suggestedActivity(row.w as (typeof WORK_TYPES)[number], Number(row.n)));
    }
    for (const a of ACTIVITIES) {
      const [r] = await sys(sql`select app_ai_activity_level(${a}) as l`);
      expect(Number(r.l)).toBe(ACTIVITIES.indexOf(a));
    }
    expect(activitySupported("nagyon_aktiv", "fizikai", 6)).toBe(true);
    expect(activitySupported("nagyon_aktiv", "ulo", 0)).toBe(false);
  });
});

describe("no range recorded: every target waits for a person", () => {
  it("the 6880 and an ordinary target both wait; no plan is made; the guest is told why", async () => {
    const big = await ai.saveAiProfile(conn.db, u.big, BIG, noRisk);
    expect(big).toMatchObject({ ok: true, risk: false, review: "felulvizsgalatra_var" });
    const plain = await ai.saveAiProfile(conn.db, u.plain, PLAIN, noRisk);
    expect(plain).toMatchObject({ ok: true, risk: false, review: "felulvizsgalatra_var" });
    expect((await review(u.plain)).reasons).toEqual(["tartomany_nincs_beallitva"]);
    expect(await allowed(u.big)).toBe(false);
    expect(await allowed(u.plain)).toBe(false);
    const gen = await ai.generatePlan(conn.db, u.plain, { weeks: 1 });
    expect(gen.ok).toBe(false);
    expect(await sys(sql`select id from diets where source = 'ai'`)).toEqual([]);
  });
});

describe("a recorded range (TEST DATA) and the activity check", () => {
  it("only the admin records it, with a basis; the undecided profiles are evaluated again", async () => {
    expect(await setAiReviewSettings(conn.db, u.admin, 1200, 4000, "  ")).toMatchObject({ ok: false });
    expect(await setAiReviewSettings(conn.db, u.admin, 4000, 1200, "teszt")).toMatchObject({ ok: false });
    for (const who of [u.trainer, u.kitchen, u.plain]) {
      await expect(as(who, sql`select app_ai_review_settings_set(1, 100000, 'x')`)).rejects.toThrow();
      await expect(as(who, sql`select * from ai_target_review_settings`)).rejects.toThrow(/permission denied/);
    }
    const r = await setAiReviewSettings(conn.db, u.admin, 1200, 4000, "TESZTADAT – nem szakmai érték");
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.value).toBeGreaterThanOrEqual(2);
    // The ordinary target is now inside: planning may go on. The 6880 one is above: it still waits.
    expect(await review(u.plain)).toMatchObject({ status: "nem_kell", reasons: [] });
    expect(await allowed(u.plain)).toBe(true);
    expect(await review(u.big)).toMatchObject({ status: "felulvizsgalatra_var", reasons: ["energia_felso_hatar_felett"] });
    expect(await allowed(u.big)).toBe(false);
    const [log] = await sys(sql`select details from audit_log where action = 'mi_celertek_tartomany' order by id desc limit 1`);
    expect(log.details).toMatchObject({ new: [1200, 4000] });
  });

  it("an activity level above what the guest's answers support waits, even inside the range", async () => {
    const res = await ai.saveAiProfile(conn.db, u.eager, { ...PLAIN, activity: "aktiv", workType: "ulo", trainingPerWeek: 1 }, noRisk);
    expect(res).toMatchObject({ ok: true, review: "felulvizsgalatra_var" });
    expect((await review(u.eager)).reasons).toEqual(["aktivitas_nem_alatamasztott"]);
    expect(await allowed(u.eager)).toBe(false);
  });

  it("a narrower range sends an accepted target back for review", async () => {
    expect((await setAiReviewSettings(conn.db, u.admin, 1200, 2000, "TESZTADAT – szűkebb")).ok).toBe(true);
    expect((await review(u.plain)).status).toBe("felulvizsgalatra_var");
    expect((await setAiReviewSettings(conn.db, u.admin, 1200, 4000, "TESZTADAT – vissza")).ok).toBe(true);
    expect((await review(u.plain)).status).toBe("nem_kell");
  });
});

describe("the decision", () => {
  it("cannot be made or forged by the guest, the trainer or the kitchen", async () => {
    const [big] = await sys(sql`select c.id from customers c join users us on us.id = c.user_id where us.email = 'celertek.nagy@teszt.hu'`);
    for (const who of [u.big, u.trainer, u.kitchen]) {
      await expect(as(who, sql`select app_ai_target_review_decide(${big.id}, true, 'x')`)).rejects.toThrow();
    }
    // The guest has no right to the column, and the trigger would keep the stored decision anyway.
    await expect(as(u.big, sql`update ai_profiles set target_review = 'jovahagyva'`)).rejects.toThrow(/permission denied/);
    await as(u.big, sql`update ai_profiles set sports = 'kosárlabda'`);
    expect((await review(u.big)).status).toBe("felulvizsgalatra_var");
    expect(await decideAiTargets(conn.db, u.admin, Number(big.id), true, "   ")).toMatchObject({ ok: false });
  });

  it("the admin's list shows the formula's steps and the reasons, without health answers", async () => {
    const { settings, rows } = await getAiReview(conn.db, u.admin);
    expect(settings).toMatchObject({ kcalMin: 1200, kcalMax: 4000 });
    const big = rows.find((r) => r.email === "celertek.nagy@teszt.hu")!;
    expect(big).toMatchObject({ status: "felulvizsgalatra_var", kcal: 6880, bmr: 3463, tdee: 6579, activityFactor: 1.9, bmi: 39.9 });
    expect(big.reasons).toEqual(["energia_felso_hatar_felett"]);
    expect(JSON.stringify(rows)).not.toMatch(/pregnancy|chronic|eating|medical|surgery|anaphyl/i);
  });

  it("approval lets the guest plan; it is logged; changing the data makes it lapse", async () => {
    const [eager] = await sys(sql`select c.id from customers c join users us on us.id = c.user_id where us.email = 'celertek.aktiv@teszt.hu'`);
    const ok = await decideAiTargets(conn.db, u.admin, Number(eager.id), true, "Edzői igazolás alapján aktív (teszt)");
    expect(ok).toMatchObject({ ok: true });
    expect(await review(u.eager)).toMatchObject({ status: "jovahagyva", note: "Edzői igazolás alapján aktív (teszt)" });
    expect(await allowed(u.eager)).toBe(true);
    expect((await decideAiTargets(conn.db, u.admin, Number(eager.id), true, "még egyszer")).ok).toBe(false);
    const [log] = await sys(sql`select action, details from audit_log where action like 'mi_celertek_%' and entity = 'ai_profiles' order by id desc limit 1`);
    expect(log).toMatchObject({ action: "mi_celertek_jovahagyva", details: { customer: Number(eager.id) } });
    // The same answers saved again: the decision stands.
    await ai.saveAiProfile(conn.db, u.eager, { ...PLAIN, activity: "aktiv", workType: "ulo", trainingPerWeek: 1 }, noRisk);
    expect((await review(u.eager)).status).toBe("jovahagyva");
    // A changed weight: evaluated again.
    await ai.saveAiProfile(conn.db, u.eager, { ...PLAIN, weightKg: 82, activity: "aktiv", workType: "ulo", trainingPerWeek: 1 }, noRisk);
    expect((await review(u.eager)).status).toBe("felulvizsgalatra_var");
    expect(await allowed(u.eager)).toBe(false);
  });

  it("refusal keeps planning closed and tells the guest the reason", async () => {
    const [big] = await sys(sql`select c.id from customers c join users us on us.id = c.user_id where us.email = 'celertek.nagy@teszt.hu'`);
    const r = await decideAiTargets(conn.db, u.admin, Number(big.id), false, "Személyes egyeztetés szükséges (teszt)");
    expect(r).toMatchObject({ ok: true });
    expect(await review(u.big)).toMatchObject({ status: "elutasitva", note: "Személyes egyeztetés szükséges (teszt)" });
    expect(await allowed(u.big)).toBe(false);
    expect((await ai.generatePlan(conn.db, u.big, { weeks: 1 })).ok).toBe(false);
  });
});
