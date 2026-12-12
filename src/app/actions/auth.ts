"use server";

import { redirect } from "next/navigation";
import { EMAIL_RE } from "@/lib/auth-rules";
import { getDb } from "@/server/db";
import {
  changePassword,
  createSession,
  deleteSession,
  registerCustomer,
  signIn,
  type FieldErrors,
  type PasswordErrors,
} from "@/server/auth/core";
import {
  HOME_OF,
  clearSessionCookie,
  getCurrentUser,
  landingOf,
  readSessionToken,
  setSessionCookie,
} from "@/server/auth/session";
import { requestPasswordReset, resetPassword, type ResetErrors } from "@/server/auth/reset";
import { scheduleDelivery } from "@/server/notifications/schedule";
import { siteOrigin } from "@/server/site";

/*
 * Server actions are public POST endpoints: each one validates its input on the
 * server and never trusts what the form claims. Without a database (preview
 * mode) they refuse to run – the preview never pretends to sign anyone in.
 */

export type AuthFormState = { errors: FieldErrors & { form?: string } } | null;

const NO_DB: AuthFormState = { errors: { form: "Az adatbázis nincs beállítva – ez az előnézet nem kezel valódi fiókokat." } };
const text = (data: FormData, key: string) => {
  const v = data.get(key);
  return typeof v === "string" ? v : "";
};

export async function loginAction(_prev: AuthFormState, data: FormData): Promise<AuthFormState> {
  const db = getDb();
  if (!db) return NO_DB;
  const email = text(data, "email");
  const password = text(data, "password");
  if (!email.trim() || !password) return { errors: { form: "Add meg az e-mail-címed és a jelszavad." } };

  const result = await signIn(db, email, password);
  if (!result.ok) {
    return {
      errors: {
        form:
          result.reason === "zarolva"
            ? "Túl sok sikertelen próbálkozás. A fiókot 15 percre zároltuk – próbáld újra később."
            : "Hibás e-mail-cím vagy jelszó.",
      },
    };
  }
  await setSessionCookie(result.token, result.expiresAt, data.get("remember") === "on");
  redirect(landingOf(result.user));
}

/** Any other value goes to the server's check as given (and is refused there). */
const pathOf = (v: string) => (v === "" ? undefined : (v as "edzoi" | "onallo" | "rendeles"));

export async function registerAction(_prev: AuthFormState, data: FormData): Promise<AuthFormState> {
  const db = getDb();
  if (!db) return NO_DB;
  const result = await registerCustomer(db, {
    lastName: text(data, "lastName"),
    firstName: text(data, "firstName"),
    email: text(data, "email"),
    phone: text(data, "phone"),
    password: text(data, "password"),
    passwordConfirm: text(data, "passwordConfirm"),
    trainerCode: text(data, "trainerCode"),
    acceptTerms: data.get("terms") === "on",
    acceptHealthData: data.get("healthData") === "on",
    path: pathOf(text(data, "path")),
    acceptAiPlanning: data.get("aiPlanning") === "on",
    trainerName: text(data, "trainerName"),
    goal: (text(data, "goal") || undefined) as "fogyas" | "tartas" | "izomepites" | undefined,
  });
  if (!result.ok) return { errors: result.errors };
  scheduleDelivery(db);
  const { token, expiresAt } = await createSession(db, result.userId);
  await setSessionCookie(token, expiresAt, false);
  // Own diet: straight on to the questionnaire (the consent and the goal came with the registration; it
  // cannot be skipped – see liveGuest). Ordering only: straight to the order screen. Trainer: home.
  const chosen = text(data, "path");
  redirect(chosen === "onallo" && !result.linked ? "/etrend-tervezo/kerdoiv" : chosen === "rendeles" && !result.linked ? "/rendeles" : HOME_OF.ugyfel);
}

export async function logoutAction(): Promise<void> {
  const db = getDb();
  if (db) await deleteSession(db, await readSessionToken());
  await clearSessionCookie();
  redirect("/belepes");
}

export type PasswordFormState = { errors: PasswordErrors } | null;

/** The signed-in user's own password. Afterwards every other session is closed and a new one opened. */
export async function changePasswordAction(_prev: PasswordFormState, data: FormData): Promise<PasswordFormState> {
  const db = getDb();
  if (!db) return { errors: { form: "Az adatbázis nincs beállítva." } };
  const user = await getCurrentUser();
  if (!user) redirect("/belepes");
  const result = await changePassword(db, user.userId, {
    current: text(data, "current"),
    next: text(data, "next"),
    confirm: text(data, "confirm"),
  });
  if (!result.ok) return { errors: result.errors };
  const { token, expiresAt } = await createSession(db, user.userId);
  await setSessionCookie(token, expiresAt, false);
  redirect(HOME_OF[user.role]);
}

export type ForgotState = { sent: true } | { sent: false; error: string } | null;

/**
 * Asks for a reset link. The answer is the same whether or not the address has an account (no one can
 * probe which addresses are registered). In Preview mode the message is not sent: it waits in the
 * admin's notification log.
 */
export async function requestPasswordResetAction(_prev: ForgotState, data: FormData): Promise<ForgotState> {
  const db = getDb();
  if (!db) return { sent: false, error: "Az adatbázis nincs beállítva – ez az előnézet nem kezel valódi fiókokat." };
  const email = text(data, "email").trim();
  if (!EMAIL_RE.test(email)) return { sent: false, error: "Adj meg egy érvényes e-mail-címet." };
  await requestPasswordReset(db, email, await siteOrigin());
  scheduleDelivery(db);
  return { sent: true };
}

export type ResetState = { errors: ResetErrors } | null;

/** Sets the new password from a reset link, then sends the user to sign in with it. */
export async function resetPasswordAction(_prev: ResetState, data: FormData): Promise<ResetState> {
  const db = getDb();
  if (!db) return { errors: { form: "Az adatbázis nincs beállítva." } };
  const result = await resetPassword(db, text(data, "token"), { next: text(data, "next"), confirm: text(data, "confirm") });
  if (!result.ok) return { errors: result.errors };
  redirect("/belepes?jelszo=uj");
}
