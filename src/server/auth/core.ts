import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { asSystem, type DbContext, type Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import { EMAIL_RE, MIN_PASSWORD_LENGTH, PHONE_RE, TRAINER_CODE_RE } from "@/lib/auth-rules";
import { hashPassword, verifyPassword } from "./password";
import { DEMO_EMAIL_RESERVED, isDemoEmail } from "@/server/db/demo-accounts";

/*
 * Registration, login and database sessions – the parts that do not depend on
 * Next.js (cookies are handled in ./session.ts). Everything here runs in the
 * "system" database context; the caller never chooses whose data is touched.
 */

export const SESSION_DAYS = 30;
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

export type Role = "admin" | "ugyfel" | "edzo" | "konyha";

/** The signed-in user as the rest of the server sees it (no password hash, no token). */
export interface AuthUser {
  userId: number;
  role: Role;
  email: string;
  firstName: string;
  lastName: string;
  customerId: number | null;
  trainerId: number | null;
  /** A temporary password set by an admin: nothing else is shown until it is changed (D10). */
  mustChangePassword: boolean;
}

/** The database context for this user's requests. */
export function contextOf(user: AuthUser): DbContext {
  // The kitchen's own, narrow database role: only the production read functions (drizzle/0007).
  if (user.role === "konyha") return { role: "konyha", userId: user.userId };
  if (user.role === "admin") return { role: "admin", userId: user.userId };
  if (user.role === "edzo") {
    if (user.trainerId === null) throw new Error("Az edzői fiókhoz nem tartozik edzői adatlap.");
    return { role: "edzo", userId: user.userId, trainerId: user.trainerId };
  }
  if (user.customerId === null) throw new Error("Az ügyfélfiókhoz nem tartozik ügyféladatlap.");
  return { role: "ugyfel", userId: user.userId, customerId: user.customerId };
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const normalizeEmail = (email: string) => email.trim().toLowerCase();

/* ------------------------------------------------------------ registration */

export interface RegistrationInput {
  lastName: string;
  firstName: string;
  email: string;
  phone: string;
  password: string;
  passwordConfirm: string;
  trainerCode: string;
  acceptTerms: boolean;
  acceptHealthData: boolean;
  /**
   * The guest's path (see docs/ai-etrendtervezes.md): with a trainer (needs the trainer's code), own diet
   * with the rule-based planner (needs the planning consent), or ordering only. Left out: decided later.
   */
  path?: "edzoi" | "onallo" | "rendeles";
  /** The automated (MI) planning consent – required for the "onallo" path. */
  acceptAiPlanning?: boolean;
  /** The trainer's name (trainer path; required there). A note for AGORA – never a link by itself. */
  trainerName?: string;
  /** The goal on the own-diet path (required there): the questionnaire starts from it. */
  goal?: "fogyas" | "tartas" | "izomepites";
}

const START_GOALS = ["fogyas", "tartas", "izomepites"] as const;

export type FieldErrors = Partial<Record<keyof RegistrationInput | "form", string>>;

export function validateRegistration(input: RegistrationInput): FieldErrors {
  const e: FieldErrors = {};
  if (!input.lastName.trim()) e.lastName = "Add meg a vezetékneved.";
  if (!input.firstName.trim()) e.firstName = "Add meg a keresztneved.";
  if (!EMAIL_RE.test(input.email.trim())) e.email = "Adj meg egy érvényes e-mail-címet.";
  else if (isDemoEmail(input.email)) e.email = DEMO_EMAIL_RESERVED;
  if (!PHONE_RE.test(input.phone.trim())) e.phone = "Adj meg egy érvényes telefonszámot, pl. +36 30 123 4567.";
  if (input.password.length < MIN_PASSWORD_LENGTH) e.password = `A jelszó legalább ${MIN_PASSWORD_LENGTH} karakter legyen.`;
  if (input.password !== input.passwordConfirm) e.passwordConfirm = "A két jelszó nem egyezik.";
  const code = input.trainerCode.trim().toUpperCase();
  if (code && !TRAINER_CODE_RE.test(code)) e.trainerCode = "Az ajánlói kód formátuma nem megfelelő.";
  if (!input.acceptTerms) e.acceptTerms = "A regisztrációhoz el kell fogadnod a feltételeket.";
  if (!input.acceptHealthData) e.acceptHealthData = "Az étrend feldolgozásához szükséges a hozzájárulásod.";
  if (input.path !== undefined && !["edzoi", "onallo", "rendeles"].includes(input.path)) e.path = "Válaszd ki, hogyan szeretnéd használni az AGORA FIT-et.";
  const trainerName = (input.trainerName ?? "").trim();
  if (input.path === "edzoi" && (trainerName.length < 2 || trainerName.length > 80)) e.trainerName = "Add meg a személyi edződ nevét.";
  if (input.path === "onallo" && !(START_GOALS as readonly string[]).includes(input.goal ?? "")) e.goal = "Válaszd ki a célodat.";
  if (input.path === "onallo" && !input.acceptAiPlanning) e.acceptAiPlanning = "Az automatikus étrendtervezéshez szükséges a hozzájárulásod.";
  return e;
}

/** Version of the terms / privacy notice the registration form refers to. Raise it when they change. */
export const CONSENT_VERSION = "2026-12";

/** A name compared loosely: case, accents, spacing and the order of the words do not matter. */
const nameKey = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[\s.,-]+/)
    .filter(Boolean)
    .sort()
    .join(" ");

/**
 * The trainer who invited this e-mail address (package 6: the trainer's invitation, recorded in the
 * outbox), when there is exactly one such active trainer with an active code – or, if several invited it,
 * the one whose name the guest gave. Never a trainer the address was not invited by: the name alone links
 * no one, so no guest can reach another trainer's guests or be seen by a trainer they did not choose.
 */
async function invitingTrainer(tx: Tx, email: string, trainerName: string, today: string) {
  const r = await tx.execute(sql`
    select distinct tr.id, tr.display_name as name
    from notifications n
    join trainers tr on tr.user_id = n.created_by and tr.active
    where n.event = 'edzoi_meghivo' and n.email = ${email}
      and exists (select 1 from trainer_codes tc where tc.trainer_id = tr.id and tc.active
        and (tc.valid_from is null or tc.valid_from <= ${today}) and (tc.valid_to is null or tc.valid_to >= ${today}))
    order by tr.id`);
  const rows = r.rows as { id: number; name: string }[];
  const named = rows.filter((x) => nameKey(x.name) === nameKey(trainerName));
  const pick = rows.length === 1 ? rows[0] : named.length === 1 ? named[0] : undefined;
  if (!pick) return undefined;
  const [code] = await tx
    .select({ id: t.trainerCodes.id })
    .from(t.trainerCodes)
    .where(
      and(
        eq(t.trainerCodes.trainerId, pick.id),
        eq(t.trainerCodes.active, true),
        sql`(${t.trainerCodes.validFrom} is null or ${t.trainerCodes.validFrom} <= ${today})`,
        sql`(${t.trainerCodes.validTo} is null or ${t.trainerCodes.validTo} >= ${today})`,
      ),
    )
    .orderBy(t.trainerCodes.id)
    .limit(1);
  return { id: code.id, trainerId: pick.id, reason: "Regisztráció edzői meghívó alapján" };
}

/**
 * Creates a customer account. A valid trainer code – or, on the trainer path, the trainer's invitation to
 * this e-mail address – links the customer to that trainer for good (D6).
 */

export async function registerCustomer(
  db: Database,
  input: RegistrationInput,
  now = new Date(),
): Promise<{ ok: true; userId: number; linked: boolean } | { ok: false; errors: FieldErrors }> {
  const errors = validateRegistration(input);
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const email = normalizeEmail(input.email);
  const code = input.trainerCode.trim().toUpperCase();
  const passwordHash = await hashPassword(input.password);
  const today = now.toISOString().slice(0, 10);

  return asSystem(db, async (tx) => {
    const [taken] = await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, email));
    if (taken) return { ok: false as const, errors: { email: "Ezzel az e-mail-címmel már van fiók. Lépj be, vagy kérj új jelszót." } };

    let trainerCode: { id: number; trainerId: number; reason?: string } | undefined;
    if (code) {
      [trainerCode] = await tx
        .select({ id: t.trainerCodes.id, trainerId: t.trainerCodes.trainerId })
        .from(t.trainerCodes)
        .innerJoin(t.trainers, eq(t.trainers.id, t.trainerCodes.trainerId))
        .where(
          and(
            eq(t.trainerCodes.code, code),
            eq(t.trainerCodes.active, true),
            eq(t.trainers.active, true),
            sql`(${t.trainerCodes.validFrom} is null or ${t.trainerCodes.validFrom} <= ${today})`,
            sql`(${t.trainerCodes.validTo} is null or ${t.trainerCodes.validTo} >= ${today})`,
          ),
        );
      if (!trainerCode) return { ok: false as const, errors: { trainerCode: "Ezt az ajánlói kódot nem ismerjük, vagy már nem érvényes." } };
    } else if (input.path === "edzoi") {
      trainerCode = await invitingTrainer(tx, email, input.trainerName ?? "", today);
    }

    const [user] = await tx
      .insert(t.users)
      .values({ email, passwordHash, role: "ugyfel", lastName: input.lastName.trim(), firstName: input.firstName.trim() })
      .returning();
    const [customer] = await tx
      .insert(t.customers)
      .values({
        userId: user.id,
        phone: input.phone.trim(),
        acceptedTermsAt: now,
        acceptedPrivacyAt: now,
        healthDataConsentAt: now,
        trainerId: trainerCode?.trainerId ?? null,
        trainerCodeId: trainerCode?.id ?? null,
        trainerLinkedAt: trainerCode ? now : null,
        // A trainer's code always means the trainer path; otherwise the path the guest chose (or none yet).
        path: trainerCode ? "edzoi" : (input.path ?? null),
        requestedTrainerName: input.path === "edzoi" ? (input.trainerName ?? "").trim() : null,
        aiGoal: !trainerCode && input.path === "onallo" ? (input.goal ?? null) : null,
      })
      .returning();
    // The consents given on the form, by kind and document version (stage 4: consents table).
    const kinds = ["aszf", "adatkezeles", "egeszsegugyi", ...(!trainerCode && input.path === "onallo" && input.acceptAiPlanning ? (["mi_tervezes"] as const) : [])] as const;
    await tx.insert(t.consents).values(
      kinds.map((kind) => ({
        userId: user.id,
        kind,
        version: CONSENT_VERSION,
        givenAt: now,
      })),
    );
    if (trainerCode) {
      await tx.insert(t.customerTrainerHistory).values({
        customerId: customer.id,
        toTrainerId: trainerCode.trainerId,
        source: "kod",
        reason: trainerCode.reason ?? "Regisztráció ajánlói kóddal",
        changedBy: user.id,
      });
    }
    // The welcome message, in the same transaction (package 6: the outbox; Preview mode sends nothing).
    const [trainer] = trainerCode
      ? await tx.select({ name: t.trainers.displayName }).from(t.trainers).where(eq(t.trainers.id, trainerCode.trainerId))
      : [];
    await tx.insert(t.notifications).values({
      event: "regisztracio",
      userId: user.id,
      email,
      payload: { firstName: input.firstName.trim(), trainerName: trainer?.name ?? "" },
      createdBy: user.id,
    });
    // 0022: the trainer whose code was used learns of the new guest (by e-mail and in the inbox). The guest's own
    // welcome message above already names the trainer.
    if (trainerCode) {
      const [coach] = await tx
        .select({ userId: t.trainers.userId, email: t.users.email })
        .from(t.trainers)
        .innerJoin(t.users, eq(t.users.id, t.trainers.userId))
        .where(and(eq(t.trainers.id, trainerCode.trainerId), eq(t.users.active, true)));
      if (coach)
        await tx.insert(t.notifications).values({
          event: "edzo_hozzarendelve",
          userId: coach.userId,
          email: coach.email,
          payload: { audience: "edzo", guest: `${input.lastName.trim()} ${input.firstName.trim()}` },
          createdBy: user.id,
        });
    }
    return { ok: true as const, userId: user.id, linked: Boolean(trainerCode) };
  });
}

/* ------------------------------------------------------------------ login */

export type LoginResult =
  | { ok: true; userId: number }
  | { ok: false; reason: "hibas" | "zarolva"; until?: Date };

// Verifying against a throw-away hash keeps the timing the same for unknown e-mail addresses.
let dummyHash: Promise<string> | null = null;

/** Checks the password; after 5 failures in a row the account is locked for 15 minutes. */
type CheckedLogin = { ok: true; user: { id: number; role: Role; mustChangePassword: boolean } } | Exclude<LoginResult, { ok: true }>;

/** Checks the e-mail and password (and the lockout). A wrong password is counted here; a correct one changes nothing yet. */
async function checkCredentials(db: Database, emailInput: string, password: string, now: Date): Promise<CheckedLogin> {
  const email = normalizeEmail(emailInput);
  const [user] = await asSystem(db, (tx) =>
    tx
      .select({
        id: t.users.id,
        role: t.users.role,
        mustChangePassword: t.users.mustChangePassword,
        passwordHash: t.users.passwordHash,
        active: t.users.active,
        failedLogins: t.users.failedLogins,
        lockedUntil: t.users.lockedUntil,
      })
      .from(t.users)
      .where(eq(t.users.email, email)),
  );

  if (!user) {
    dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
    await verifyPassword(password, await dummyHash);
    return { ok: false, reason: "hibas" };
  }
  if (user.lockedUntil && user.lockedUntil > now) return { ok: false, reason: "zarolva", until: user.lockedUntil };

  // The password is checked outside any transaction: hashing takes a while and must not hold a connection.
  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid || !user.active) {
    const failed = user.failedLogins + 1;
    const lock = failed >= MAX_FAILED_LOGINS;
    await asSystem(db, (tx) =>
      tx
        .update(t.users)
        .set({ failedLogins: lock ? 0 : failed, lockedUntil: lock ? new Date(now.getTime() + LOCK_MINUTES * 60_000) : null })
        .where(eq(t.users.id, user.id)),
    );
    return { ok: false, reason: "hibas" };
  }
  return { ok: true, user: { id: user.id, role: user.role, mustChangePassword: user.mustChangePassword } };
}

const markLoggedIn = (tx: Tx, userId: number, now: Date) =>
  tx.update(t.users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: now }).where(eq(t.users.id, userId));

export async function authenticate(db: Database, emailInput: string, password: string, now = new Date()): Promise<LoginResult> {
  const checked = await checkCredentials(db, emailInput, password, now);
  if (!checked.ok) return checked;
  await asSystem(db, (tx) => markLoggedIn(tx, checked.user.id, now));
  return { ok: true, userId: checked.user.id };
}

/**
 * Signing in from the login form: the same checks as `authenticate`; on success the login is recorded and the
 * session created in one transaction. Returns the session token and what the landing page depends on.
 */
export async function signIn(db: Database, emailInput: string, password: string, now = new Date()) {
  const checked = await checkCredentials(db, emailInput, password, now);
  if (!checked.ok) return checked;
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  await asSystem(db, async (tx) => {
    await markLoggedIn(tx, checked.user.id, now);
    await tx.insert(t.sessions).values({ id: hashToken(token), userId: checked.user.id, expiresAt });
  });
  return { ok: true as const, token, expiresAt, user: checked.user };
}

/* --------------------------------------------------------------- sessions */

/** Creates a session; returns the raw token for the cookie. Only its SHA-256 hash is stored. */
export async function createSession(db: Database, userId: number, now = new Date()) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  await asSystem(db, (tx) => tx.insert(t.sessions).values({ id: hashToken(token), userId, expiresAt }));
  return { token, expiresAt };
}

/** The user behind a session token, or null when it is unknown, expired or the account is disabled. */
export async function resolveSession(db: Database, token: string | undefined, now = new Date()): Promise<AuthUser | null> {
  if (!token || token.length > 200) return null;
  const [row] = await asSystem(db, (tx) =>
    tx
      .select({
        userId: t.users.id,
        role: t.users.role,
        email: t.users.email,
        firstName: t.users.firstName,
        lastName: t.users.lastName,
        customerId: t.customers.id,
        trainerId: t.trainers.id,
        mustChangePassword: t.users.mustChangePassword,
      })
      .from(t.sessions)
      .innerJoin(t.users, eq(t.users.id, t.sessions.userId))
      .leftJoin(t.customers, eq(t.customers.userId, t.users.id))
      .leftJoin(t.trainers, and(eq(t.trainers.userId, t.users.id), eq(t.trainers.active, true)))
      .where(and(eq(t.sessions.id, hashToken(token)), gt(t.sessions.expiresAt, now), eq(t.users.active, true))),
  );
  return row ?? null;
}

export async function deleteSession(db: Database, token: string | undefined) {
  if (!token) return;
  await asSystem(db, (tx) => tx.delete(t.sessions).where(eq(t.sessions.id, hashToken(token))));
}

/** Signs the user out everywhere (e.g. after a password change or when an admin disables the account). */
export async function deleteUserSessions(db: Database, userId: number) {
  await asSystem(db, (tx) => tx.delete(t.sessions).where(eq(t.sessions.userId, userId)));
}

/* -------------------------------------------------------- password change */

/** A random temporary password an admin hands over in person (no e-mail service yet, D10). */
export function temporaryPassword(): string {
  // No look-alike characters (0/O, 1/l/I); 14 characters ≈ 80 bits.
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(14);
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
}

export type PasswordErrors = Partial<Record<"current" | "next" | "confirm" | "form", string>>;

/**
 * Changes the user's own password after checking the current one. Clears the "must change"
 * flag and signs the user out everywhere; the caller opens a new session.
 */
export async function changePassword(
  db: Database,
  userId: number,
  input: { current: string; next: string; confirm: string },
): Promise<{ ok: true } | { ok: false; errors: PasswordErrors }> {
  const errors: PasswordErrors = {};
  if (input.next.length < MIN_PASSWORD_LENGTH) errors.next = `Az új jelszó legalább ${MIN_PASSWORD_LENGTH} karakter legyen.`;
  else if (input.next !== input.confirm) errors.confirm = "A két jelszó nem egyezik.";
  else if (input.next === input.current) errors.next = "Az új jelszó nem lehet azonos a régivel.";
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const [user] = await asSystem(db, (tx) =>
    tx.select({ passwordHash: t.users.passwordHash }).from(t.users).where(and(eq(t.users.id, userId), eq(t.users.active, true))),
  );
  if (!user || !(await verifyPassword(input.current, user.passwordHash))) {
    return { ok: false, errors: { current: "A jelenlegi jelszó nem megfelelő." } };
  }
  const passwordHash = await hashPassword(input.next);
  await asSystem(db, async (tx) => {
    await tx.update(t.users).set({ passwordHash, mustChangePassword: false }).where(eq(t.users.id, userId));
    await tx.delete(t.sessions).where(eq(t.sessions.userId, userId));
  });
  return { ok: true };
}
