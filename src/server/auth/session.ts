import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getDb, isDatabaseConfigured } from "@/server/db";
import type { Database } from "@/server/db/connect";
import { getOnboarding } from "@/server/dal/onboarding";
import { resolveSession, type AuthUser, type Role } from "./core";

/*
 * The session cookie holds a random token; the database stores only its SHA-256
 * hash (see core.ts). HttpOnly: scripts cannot read it. SameSite=Lax: other sites
 * cannot send it along with a form post.
 */
export const SESSION_COOKIE = "agora_session";

/** Where each role lands after signing in. Trainer and admin screens come in stage 4. */
export const HOME_OF: Record<Role, string> = {
  ugyfel: "/vezerlopult",
  edzo: "/edzo",
  admin: "/admin",
  konyha: "/konyha",
};

/** The signed-in user of this request, or null. Looked up once per request. */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  if (!isDatabaseConfigured()) return null;
  // The cookie first: it marks the page as per-request, so a build never opens the database.
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  return token && db ? resolveSession(db, token) : null;
});

/**
 * The signed-in user with one of the given roles. Without a session it sends the
 * visitor to the login page; with another role, to that role's own start page.
 * Every page and server action that touches personal data calls this (or the
 * data access layer, which checks again) – a layout check alone is not enough.
 */
export async function requireUser(...roles: Role[]): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/belepes");
  // A temporary password set by an admin must be replaced before anything else (D10).
  if (user.mustChangePassword) redirect(PASSWORD_CHANGE_PATH);
  if (roles.length > 0 && !roles.includes(user.role)) redirect(HOME_OF[user.role]);
  return user;
}

export const PASSWORD_CHANGE_PATH = "/jelszo-csere";

/** Where a user goes after signing in. */
export const landingOf = (user: Pick<AuthUser, "role" | "mustChangePassword">) => (user.mustChangePassword ? PASSWORD_CHANGE_PATH : HOME_OF[user.role]);

/** Only from a server action. `remember`: keep the cookie for 30 days, otherwise until the browser closes. */
export async function setSessionCookie(token: string, expiresAt: Date, remember: boolean) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    ...(remember ? { expires: expiresAt } : {}),
  });
}

export async function readSessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

/**
 * For the customer screens: null in preview mode (no database – the screens show
 * the sample data), otherwise the signed-in customer, or a redirect.
 */
export async function liveCustomer() {
  if (!isDatabaseConfigured()) return null;
  const user = await requireUser("ugyfel");
  return { db: getDb()!, user };
}

/**
 * For the guest's everyday screens (today, week, ordering, diet upload): the signed-in guest, as
 * liveCustomer. A guest who chose their own (MI) diet and has not filled in the questionnaire yet is sent
 * to it first (docs/regisztracio-kerdoiv.md); the account, delivery and planner pages stay open.
 */
export async function liveGuest() {
  const live = await liveCustomer();
  if (!live) return null;
  const onboarding = await getOnboarding(live.db, live.user);
  if (onboarding.needsQuestionnaire) redirect("/etrend-tervezo/kerdoiv");
  return { ...live, onboarding };
}

/**
 * liveGuest, with the page's own reads started alongside the questionnaire check instead of after it (performance,
 * 2026-12-22: one transaction less on the way – about three database round trips). The gate is the same: a guest who
 * has to fill in the questionnaire is redirected, and nothing read is shown. `load` reads only the guest's own data.
 */
export async function liveGuestWith<T>(load: (live: { db: Database; user: AuthUser }) => Promise<T>) {
  const live = await liveCustomer();
  if (!live) return null;
  const [onboarding, data] = await Promise.all([getOnboarding(live.db, live.user), load(live)]);
  if (onboarding.needsQuestionnaire) redirect("/etrend-tervezo/kerdoiv");
  return { ...live, onboarding, data };
}

/** For the admin pages: the signed-in admin (or a redirect); 404 without a database. */
export async function liveAdmin() {
  if (!isDatabaseConfigured()) notFound();
  const user = await requireUser("admin");
  return { db: getDb()!, user };
}

/** For the kitchen's pages: the kitchen (or an admin, to check them); 404 without a database. */
export async function liveKitchen() {
  if (!isDatabaseConfigured()) notFound();
  const user = await requireUser("konyha", "admin");
  return { db: getDb()!, user };
}

/** For the trainer's pages: the signed-in trainer (or a redirect); 404 without a database. */
export async function liveTrainer() {
  if (!isDatabaseConfigured()) notFound();
  const user = await requireUser("edzo");
  return { db: getDb()!, user };
}
