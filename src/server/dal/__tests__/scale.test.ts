import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { seedReference } from "@/server/db/seed";
import { createAdmin } from "@/server/db/admin";
import { DEMO_EMAILS, DEMO_EMAIL_RESERVED } from "@/server/db/demo-accounts";
import { authenticate, createSession, registerCustomer, resolveSession, type AuthUser } from "@/server/auth/core";
import * as edzok from "../admin-edzok";
import { listCustomers } from "../admin";
import { listMyCustomers } from "../trainer";

/*
 * There is no fixed number of trainers or guests: an admin adds as many trainers as needed, and any
 * number of guests register, with or without a trainer's code. And the demo's addresses stay reserved
 * for the demo: no real account can take them.
 */
let conn: Connection;
let admin: AuthUser;
const PASSWORD = "teszt-jelszo-123";
const TRAINERS = 15;
const GUESTS = 60;

async function login(email: string, password = PASSWORD) {
  const r = await authenticate(conn.db, email, password);
  if (!r.ok) throw new Error(`login ${email}`);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}

const guest = (email: string, trainerCode: string) =>
  registerCustomer(conn.db, {
    lastName: "Vendég",
    firstName: email.split("@")[0],
    email,
    phone: "+36 30 111 2222",
    password: PASSWORD,
    passwordConfirm: PASSWORD,
    trainerCode,
    acceptTerms: true,
    acceptHealthData: true,
  });

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await seedReference(conn.db);
  await createAdmin(conn.db, { email: "admin@pelda.hu", lastName: "Admin", firstName: "Anikó", password: PASSWORD });
  admin = await login("admin@pelda.hu");
}, 60_000);

afterAll(async () => {
  await conn?.close();
});

describe("no fixed limit on trainers and guests", () => {
  const passwords: string[] = [];

  it(`adds ${TRAINERS} trainers and ${GUESTS} guests, and lists every one of them`, async () => {
    for (let i = 1; i <= TRAINERS; i++) {
      const n = String(i).padStart(2, "0");
      const r = await edzok.createTrainer(conn.db, admin, {
        email: `edzo${n}@pelda.hu`,
        lastName: "Edző",
        firstName: n,
        displayName: `Edző ${n}`,
        title: "",
        code: `EDZO-${n}`,
      });
      if (!r.ok) throw new Error(r.error);
      passwords.push(r.value.temporaryPassword);
    }
    for (let i = 1; i <= GUESTS; i++) {
      // Every third guest without a trainer; the rest spread over all the trainers.
      const code = i % 3 === 0 ? "" : `EDZO-${String(((i - 1) % TRAINERS) + 1).padStart(2, "0")}`;
      const r = await guest(`vendeg${String(i).padStart(3, "0")}@pelda.hu`, code);
      if (!r.ok) throw new Error(JSON.stringify(r.errors));
    }

    const trainers = await edzok.listTrainers(conn.db, admin);
    expect(trainers).toHaveLength(TRAINERS);
    expect(trainers.reduce((sum, tr) => sum + tr.guests, 0)).toBe(GUESTS - GUESTS / 3);
    expect(await edzok.listGuests(conn.db, admin)).toHaveLength(GUESTS);
    expect(await listCustomers(conn.db, admin)).toHaveLength(GUESTS);

    // Each trainer sees exactly their own guests.
    for (const [i, tr] of trainers.entries()) {
      const n = tr.email.slice(4, 6);
      const me = await login(tr.email, passwords[Number(n) - 1]);
      const mine = await listMyCustomers(conn.db, me);
      expect(mine.length, tr.email).toBe(tr.guests);
      if (i === 0) expect(mine.length).toBeGreaterThan(0);
    }
  }, 180_000);
});

describe("demo addresses are reserved for the demo", () => {
  it("refuses them at registration, when adding a trainer and for an admin", async () => {
    for (const email of DEMO_EMAILS) {
      const r = await guest(email.toUpperCase(), "");
      expect(r.ok, email).toBe(false);
      if (!r.ok) expect(r.errors.email).toBe(DEMO_EMAIL_RESERVED);
    }
    expect(
      await edzok.createTrainer(conn.db, admin, { email: "Szabo.Daniel@example.hu", lastName: "Szabó", firstName: "Dániel", displayName: "Szabó Dániel", title: "", code: "" }),
    ).toEqual({ ok: false, error: DEMO_EMAIL_RESERVED });
    await expect(createAdmin(conn.db, { email: "admin3@example.hu", lastName: "Kiss", firstName: "Gábor", password: PASSWORD })).rejects.toThrow(DEMO_EMAIL_RESERVED);
    // Other example.hu addresses are fine.
    expect((await guest("valaki@example.hu", "")).ok).toBe(true);
  }, 60_000);
});
