import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect, migrate, type Connection, type Database } from "@/server/db/connect";
import { checkEnv, deploymentOf } from "@/server/ops/env-check";
import { errorReport, maskSensitive } from "@/server/ops/error-report";
import { healthCheck, LATEST_MIGRATION_AT, MIGRATION_TAGS } from "@/server/ops/health";

vi.mock("server-only", () => ({}));

/*
 * H10 (2026-12-26): the operations hooks – health check, environment check, server error report. None of them may
 * reveal a secret or personal data: the health check answers in status words, the environment check names variables
 * but never their values, the error report leaves out the request's headers, cookies, body and query string.
 */

const SECRET_URL = "postgresql://neondb_owner:Nagyon-Titkos-Jelszo-123@ep-cool-name-123456.eu-central-1.aws.neon.tech/neondb?sslmode=require";
const PROD = { VERCEL_ENV: "production", NODE_ENV: "production", DATABASE_URL: SECRET_URL };

describe("környezeti változók ellenőrzése", () => {
  it("helyes Production-beállítás: nincs megjegyzés", () => {
    expect(deploymentOf(PROD)).toBe("production");
    expect(checkEnv(PROD)).toEqual([]);
  });

  it("hiányzó, beágyazott vagy ismeretlen adatbázis telepített környezetben hiba; fejlesztésben a hiány nem az", () => {
    expect(checkEnv({ VERCEL_ENV: "production" })).toEqual([expect.objectContaining({ name: "DATABASE_URL", level: "hiba" })]);
    expect(checkEnv({ VERCEL_ENV: "preview", DATABASE_URL: "pglite:./.data/dev" })[0]).toMatchObject({ name: "DATABASE_URL", level: "hiba" });
    expect(checkEnv({ VERCEL_ENV: "preview", DATABASE_URL: "mysql://x" })[0]).toMatchObject({ name: "DATABASE_URL", level: "hiba" });
    expect(checkEnv({ NODE_ENV: "development" })).toEqual([]);
    expect(checkEnv({ NODE_ENV: "development", DATABASE_URL: "pglite:memory" })).toEqual([]);
  });

  it("távoli adatbázis titkosítás nélkül: figyelmeztetés; helyi gépen nem", () => {
    const noSsl = SECRET_URL.replace("?sslmode=require", "");
    expect(checkEnv({ ...PROD, DATABASE_URL: noSsl })).toEqual([expect.objectContaining({ name: "DATABASE_URL", level: "figyelmeztetes" })]);
    expect(checkEnv({ ...PROD, DATABASE_URL: `${noSsl}?sslmode=disable` })[0].level).toBe("figyelmeztetes");
    expect(checkEnv({ ...PROD, DATABASE_URL: "postgres://u:p@localhost:5432/db" })).toEqual([]);
  });

  it("Productionben a demó- és tesztváltozók jelzést kapnak", () => {
    const got = checkEnv({ ...PROD, AGORA_DEMO_SEED: "1", DEMO_PASSWORD: "x", ADMIN_PASSWORD: "y", TEST_TODAY: "2027-01-01" });
    expect(got.map((i) => `${i.name}:${i.level}`)).toEqual([
      "AGORA_DEMO_SEED:hiba",
      "DEMO_PASSWORD:figyelmeztetes",
      "ADMIN_PASSWORD:figyelmeztetes",
      "TEST_TODAY:figyelmeztetes",
    ]);
    expect(checkEnv({ VERCEL_ENV: "preview", DATABASE_URL: SECRET_URL, AGORA_DEMO_SEED: "1", DEMO_PASSWORD: "x" })).toEqual([]);
  });

  it("ismeretlen e-mail-, fizetési és számlázó szolgáltató hiba; az eladó hiányos adatai figyelmeztetés", () => {
    const got = checkEnv({ ...PROD, NOTIFY_TRANSPORT: "valami", PAYMENT_PROVIDER: "valami", INVOICE_PROVIDER: "valami", INVOICE_SELLER_NAME: "Agora Kft." });
    expect(got.map((i) => `${i.name}:${i.level}`)).toEqual([
      "NOTIFY_TRANSPORT:hiba",
      "PAYMENT_PROVIDER:hiba",
      "INVOICE_PROVIDER:hiba",
      "INVOICE_SELLER_TAX_NUMBER:figyelmeztetes",
      "INVOICE_SELLER_ADDRESS:figyelmeztetes",
    ]);
  });

  it("a kimenet soha nem tartalmazza a változók értékét", () => {
    const env = { ...PROD, DATABASE_URL: SECRET_URL.replace("?sslmode=require", ""), DEMO_PASSWORD: "demo-titok-9", ADMIN_PASSWORD: "admin-titok-9", PAYMENT_PROVIDER: "x" };
    const text = JSON.stringify(checkEnv(env));
    for (const secret of ["Nagyon-Titkos-Jelszo-123", "neondb_owner", "ep-cool-name", "demo-titok-9", "admin-titok-9"]) expect(text).not.toContain(secret);
  });
});

describe("szerverhiba-jelentés", () => {
  it("elrejti az e-mail-címet, a telefonszámot, a tokent és a kapcsolódási címet", () => {
    const masked = maskSensitive(
      `Hiba: kovacs.eszter@example.hu, +36 30 123 4567, ${SECRET_URL}, token=abc, ${"a1".repeat(20)} password: hunter2`,
    );
    for (const leak of ["kovacs.eszter", "123 4567", "Nagyon-Titkos", "neon.tech", "a1a1a1a1", "hunter2"]) expect(masked).not.toContain(leak);
    expect(masked).toContain("[e-mail]");
    expect(masked).toContain("[szám]");
    expect(masked).toContain("[cím]");
  });

  it("nincs benne lekérdezési paraméter, fejléc, süti vagy törzs; a hosszú üzenet levágva", () => {
    const err = Object.assign(new Error(`Rendelés nem található ${"x".repeat(500)}`), { digest: "12345" });
    const req = { path: "/jelszo-visszaallitas?token=abcdef&email=a@b.hu#x", method: "POST", headers: { cookie: "agora_session=titkos" } };
    const r = errorReport(err, req, { routePath: "/jelszo-visszaallitas", routeType: "action" }, new Date("2026-12-26T10:00:00Z"));
    expect(r).toMatchObject({ tipus: "szerverhiba", ido: "2026-12-26T10:00:00.000Z", utvonal: "/jelszo-visszaallitas", modszer: "POST", kontextus: "action", digest: "12345", hiba: "Error" });
    expect(r.uzenet.length).toBeLessThanOrEqual(301);
    const text = JSON.stringify(r);
    for (const leak of ["token=abcdef", "a@b.hu", "agora_session", "titkos", "cookie"]) expect(text).not.toContain(leak);
  });

  it("a Next.js hibahorga egy maszkolt JSON-sort ír a naplóba", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { onRequestError } = await import("@/instrumentation");
    await onRequestError(
      new Error("nem sikerült: nagy.reka@example.hu"),
      { path: "/fiok?x=1", method: "GET", headers: { cookie: "agora_session=titkos", authorization: "Bearer zzz" } },
      { routerKind: "App Router", routePath: "/fiok", routeType: "render", renderSource: "server-rendering", revalidateReason: undefined },
    );
    expect(spy).toHaveBeenCalledTimes(1);
    const line = String(spy.mock.calls[0][0]);
    expect(line.startsWith("[agora-hiba] {")).toBe(true);
    expect(JSON.parse(line.slice("[agora-hiba] ".length))).toMatchObject({ utvonal: "/fiok", uzenet: "nem sikerült: [e-mail]" });
    for (const leak of ["nagy.reka", "agora_session", "Bearer", "x=1"]) expect(line).not.toContain(leak);
    spy.mockRestore();
  });
});

describe("állapotellenőrzés (health)", () => {
  let migrated: Connection;
  let empty: Connection;
  const OK_ENV = { NODE_ENV: "test" };

  beforeAll(async () => {
    migrated = connect("pglite:memory");
    await migrate(migrated);
    empty = connect("pglite:memory");
  }, 180_000);

  afterAll(async () => {
    await migrated?.close();
    await empty?.close();
  });

  it("migrált adatbázis: 200, naprakész", async () => {
    expect(MIGRATION_TAGS.length).toBeGreaterThan(30);
    expect(LATEST_MIGRATION_AT).toBe(Math.max(...MIGRATION_TAGS.map((m) => m.when)));
    expect(await healthCheck(migrated.db, OK_ENV)).toEqual({
      status: 200,
      body: { allapot: "ok", adatbazis: "ok", migraciok: "naprakesz", beallitasok: "ok" },
    });
  });

  it("migrálatlan adatbázis: 503, elmaradt; hibás beállítás: 503", async () => {
    expect(await healthCheck(empty.db, OK_ENV)).toEqual({ status: 503, body: { allapot: "hiba", adatbazis: "ok", migraciok: "elmaradt", beallitasok: "ok" } });
    expect((await healthCheck(migrated.db, { VERCEL_ENV: "production", DATABASE_URL: "pglite:memory" })).body).toEqual({
      allapot: "hiba",
      adatbazis: "ok",
      migraciok: "naprakesz",
      beallitasok: "hiba",
    });
  });

  it("nincs adatbázis, vagy nem válaszol: 503, a hiba szövege nélkül", async () => {
    expect(await healthCheck(null, OK_ENV)).toEqual({ status: 503, body: { allapot: "hiba", adatbazis: "nincs_beallitva", migraciok: "ismeretlen", beallitasok: "ok" } });
    const hanging = { execute: () => new Promise(() => {}) } as unknown as Database;
    const failing = { execute: () => Promise.reject(new Error(`connect ECONNREFUSED ${SECRET_URL}`)) } as unknown as Database;
    for (const db of [hanging, failing]) {
      const r = await healthCheck(db, OK_ENV, 50);
      expect(r).toEqual({ status: 503, body: { allapot: "hiba", adatbazis: "nem_elerheto", migraciok: "ismeretlen", beallitasok: "ok" } });
      expect(JSON.stringify(r)).not.toContain("neon");
    }
  });

  it("a valódi útvonal (GET /api/health) adatbázis nélkül 503-at ad, gyorsítótár nélkül", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const { GET } = await import("@/app/api/health/route");
    const res = await GET();
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ allapot: "hiba", adatbazis: "nincs_beallitva" });
    vi.unstubAllEnvs();
  });
});
