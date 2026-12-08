import { MIN_PASSWORD_LENGTH, hashPassword } from "@/server/auth/password";
import type { Database } from "./connect";
import { asSystem } from "./context";
import { users } from "./schema";
import { DEMO_EMAIL_RESERVED, isDemoEmail } from "./demo-accounts";

/** Creates an admin account. E-mail addresses are stored lower-case and must be unique. */
export async function createAdmin(
  db: Database,
  input: {
    email: string;
    lastName: string;
    firstName: string;
    password: string;
  },
) {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error("Érvénytelen e-mail-cím.");
  if (isDemoEmail(email)) throw new Error(DEMO_EMAIL_RESERVED);
  if (input.password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `A jelszó legalább ${MIN_PASSWORD_LENGTH} karakter legyen.`,
    );
  }
  const passwordHash = await hashPassword(input.password);
  const [row] = await asSystem(db, (tx) =>
    tx
      .insert(users)
      .values({
        email,
        passwordHash,
        role: "admin",
        lastName: input.lastName.trim(),
        firstName: input.firstName.trim(),
      })
      .returning(),
  );
  return { id: row.id, email: row.email };
}
