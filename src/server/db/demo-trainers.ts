import { eq } from "drizzle-orm";
import { deleteSession, deleteUserSessions, signIn } from "@/server/auth/core";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import type { Database } from "./connect";
import { asSystem } from "./context";
import * as t from "./schema";

/*
 * Preview demo only (called from scripts/preview-db.ts, which runs on Vercel Preview builds alone):
 * the two demo trainer accounts must sign in with the Preview's current DEMO_PASSWORD. The demo data
 * is loaded once, so a DEMO_PASSWORD changed later, or a lock after failed attempts, left them
 * unusable. Nothing is created: a missing account is reported. Only an account with the trainer role
 * gets its password set, with the project's own hashing; other states (inactive, wrong role) are
 * reported and left alone. The password itself is never logged or returned.
 */
export const DEMO_TRAINER_EMAILS = ["szabo.daniel@example.hu", "molnar.kata@example.hu"] as const;

export type DemoTrainerReport =
  | { email: string; exists: false }
  | {
      email: string;
      exists: true;
      role: string;
      active: boolean;
      trainerProfile: "aktiv" | "felfuggesztve" | "nincs";
      /** What was wrong before: the stored password did not match DEMO_PASSWORD, or the account was locked. */
      passwordMatched: boolean;
      wasLocked: boolean;
      reset: boolean;
      /** The real sign-in (the login form's own check) with DEMO_PASSWORD after the repair. */
      login: "sikeres" | "hibas" | "zarolva" | "nem_probaltam";
      mustChangePassword: boolean;
    };

export async function repairDemoTrainers(db: Database, password: string, now = new Date()): Promise<DemoTrainerReport[]> {
  const out: DemoTrainerReport[] = [];
  for (const email of DEMO_TRAINER_EMAILS) {
    const [u] = await asSystem(db, (tx) =>
      tx
        .select({
          id: t.users.id,
          role: t.users.role,
          active: t.users.active,
          passwordHash: t.users.passwordHash,
          lockedUntil: t.users.lockedUntil,
          mustChangePassword: t.users.mustChangePassword,
          trainerActive: t.trainers.active,
        })
        .from(t.users)
        .leftJoin(t.trainers, eq(t.trainers.userId, t.users.id))
        .where(eq(t.users.email, email)),
    );
    if (!u) {
      out.push({ email, exists: false });
      continue;
    }
    const passwordMatched = await verifyPassword(password, u.passwordHash);
    const wasLocked = u.lockedUntil !== null && u.lockedUntil > now;
    // A count of failed attempts below the lock is cleared by the successful sign-in below.
    const reset = u.role === "edzo" && (!passwordMatched || wasLocked);
    if (reset) {
      const passwordHash = await hashPassword(password);
      await asSystem(db, (tx) => tx.update(t.users).set({ passwordHash, failedLogins: 0, lockedUntil: null }).where(eq(t.users.id, u.id)));
      // As after any password change: signed out everywhere.
      if (!passwordMatched) await deleteUserSessions(db, u.id);
    }
    // Tried only where it can succeed: a failed attempt would count towards a lock.
    const tried = u.role === "edzo" && u.active ? await signIn(db, email, password, now) : null;
    if (tried?.ok) await deleteSession(db, tried.token);
    out.push({
      email,
      exists: true,
      role: u.role,
      active: u.active,
      trainerProfile: u.trainerActive === null ? "nincs" : u.trainerActive ? "aktiv" : "felfuggesztve",
      passwordMatched,
      wasLocked,
      reset,
      login: !tried ? "nem_probaltam" : tried.ok ? "sikeres" : tried.reason,
      mustChangePassword: u.mustChangePassword,
    });
  }
  return out;
}

/** One line per account for the build log – no password, no hash. */
export function describeDemoTrainer(r: DemoTrainerReport): string {
  if (!r.exists) return `${r.email}: NINCS ilyen fiók – nem hoztam létre.`;
  const problems = [
    r.role !== "edzo" && `szerepkör: ${r.role} (nem edző – nem módosítottam)`,
    !r.active && "a fiók inaktív (nem módosítottam)",
    r.trainerProfile !== "aktiv" && `edzői profil: ${r.trainerProfile}`,
    !r.passwordMatched && "a jelszó nem egyezett a DEMO_PASSWORD-del",
    r.wasLocked && "a fiók zárolva volt sikertelen próbálkozások miatt",
    r.mustChangePassword && "belépés után jelszócserét kér",
  ].filter(Boolean);
  return (
    `${r.email}: létezik, szerepkör ${r.role}, ${r.active ? "aktív" : "inaktív"}; ` +
    `${r.reset ? "jelszó visszaállítva a DEMO_PASSWORD-re" : "jelszó változatlan (már egyezett)"}; ` +
    `belépés: ${r.login === "nem_probaltam" ? "nem próbáltam (inaktív vagy nem edző)" : r.login}` +
    (problems.length ? `. Talált eltérés: ${problems.join("; ")}.` : ".")
  );
}
