import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { asSystem } from "@/server/db/context";
import * as t from "@/server/db/schema";
import { EMAIL_RE, MIN_PASSWORD_LENGTH } from "@/lib/auth-rules";
import { hashPassword } from "./password";

/*
 * Self-service password reset (package 6). The guest (or trainer) asks with their e-mail; the answer is
 * the same whether or not there is such an account. The link carries a random token; only its hash is
 * stored, it is valid for an hour and once. Staff accounts (admin, kitchen) are not reset this way: the
 * admin gives the kitchen a new temporary password, and admin accounts stay with the owner.
 * The message goes to the outbox; in Preview mode it is not sent, only shown in the admin's log.
 */

export const RESET_MINUTES = 60;
const MAX_PER_HOUR = 3;
const SELF_SERVICE_ROLES = ["ugyfel", "edzo"] as const;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Queues a reset link if the address belongs to an active guest or trainer account. Never says which. */
export async function requestPasswordReset(db: Database, emailInput: string, site: string, now = new Date()): Promise<void> {
  const email = emailInput.trim().toLowerCase();
  if (!EMAIL_RE.test(email) || !/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(site)) return;
  await asSystem(db, async (tx) => {
    const [user] = await tx
      .select({ id: t.users.id, firstName: t.users.firstName })
      .from(t.users)
      .where(and(eq(t.users.email, email), eq(t.users.active, true), inArray(t.users.role, [...SELF_SERVICE_ROLES])));
    if (!user) return;
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(t.passwordResets)
      .where(and(eq(t.passwordResets.userId, user.id), gt(t.passwordResets.createdAt, new Date(now.getTime() - 3_600_000))));
    if (n >= MAX_PER_HOUR) return;
    const token = randomBytes(32).toString("base64url");
    await tx.insert(t.passwordResets).values({
      userId: user.id,
      tokenHash: hash(token),
      createdAt: now,
      expiresAt: new Date(now.getTime() + RESET_MINUTES * 60_000),
    });
    await tx.insert(t.notifications).values({
      event: "jelszo_visszaallitas",
      userId: user.id,
      email,
      payload: { firstName: user.firstName, link: `${site}/jelszo-visszaallitas?token=${token}`, minutes: RESET_MINUTES },
      createdBy: user.id,
    });
  });
}

async function validReset(db: Database, token: string, now: Date) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [row] = await asSystem(db, (tx) =>
    tx
      .select({ id: t.passwordResets.id, userId: t.passwordResets.userId })
      .from(t.passwordResets)
      .innerJoin(t.users, eq(t.users.id, t.passwordResets.userId))
      .where(
        and(
          eq(t.passwordResets.tokenHash, hash(token)),
          isNull(t.passwordResets.usedAt),
          gt(t.passwordResets.expiresAt, now),
          eq(t.users.active, true),
          inArray(t.users.role, [...SELF_SERVICE_ROLES]),
        ),
      ),
  );
  return row ?? null;
}

/** For the page: is the link still usable? */
export async function resetTokenUsable(db: Database, token: string, now = new Date()) {
  return (await validReset(db, token, now)) !== null;
}

export type ResetErrors = Partial<Record<"next" | "confirm" | "form", string>>;

/** Sets the new password, uses up every open link of the account and signs it out everywhere. */
export async function resetPassword(
  db: Database,
  token: string,
  input: { next: string; confirm: string },
  now = new Date(),
): Promise<{ ok: true } | { ok: false; errors: ResetErrors }> {
  if (input.next.length < MIN_PASSWORD_LENGTH) return { ok: false, errors: { next: `Az új jelszó legalább ${MIN_PASSWORD_LENGTH} karakter legyen.` } };
  if (input.next !== input.confirm) return { ok: false, errors: { confirm: "A két jelszó nem egyezik." } };
  const reset = await validReset(db, token, now);
  if (!reset) return { ok: false, errors: { form: "A hivatkozás lejárt vagy már felhasználták. Kérj újat." } };
  const passwordHash = await hashPassword(input.next);
  const used = await asSystem(db, async (tx) => {
    // Only one request can use the link: the first to mark it used wins.
    const marked = await tx
      .update(t.passwordResets)
      .set({ usedAt: now })
      .where(and(eq(t.passwordResets.id, reset.id), isNull(t.passwordResets.usedAt)))
      .returning({ id: t.passwordResets.id });
    if (marked.length === 0) return false;
    await tx.update(t.passwordResets).set({ usedAt: now }).where(and(eq(t.passwordResets.userId, reset.userId), isNull(t.passwordResets.usedAt)));
    await tx
      .update(t.users)
      .set({ passwordHash, mustChangePassword: false, failedLogins: 0, lockedUntil: null })
      .where(eq(t.users.id, reset.userId));
    await tx.delete(t.sessions).where(eq(t.sessions.userId, reset.userId));
    await tx.insert(t.auditLog).values({ userId: reset.userId, role: "system", action: "jelszo_visszaallitas", entity: "users", entityId: reset.userId, details: { via: "email" } });
    return true;
  });
  return used ? { ok: true } : { ok: false, errors: { form: "A hivatkozás lejárt vagy már felhasználták. Kérj újat." } };
}
