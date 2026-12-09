/*
 * The accounts of the Preview demo (src/server/db/demo.ts). These addresses are reserved for the demo:
 * no real account may be created with them – not by registration, not by an admin adding a trainer,
 * not by the admin set-up command – so demo and real accounts never mix. No imports: the
 * registration and the admin code use it too.
 */
export const DEMO_ADMIN_EMAIL = "admin@example.hu";
export const DEMO_KITCHEN_EMAIL = "konyha@example.hu";

export const DEMO_EMAILS = [
  DEMO_ADMIN_EMAIL,
  "admin2@example.hu",
  "admin3@example.hu",
  "szabo.daniel@example.hu",
  "molnar.kata@example.hu",
  "kovacs.eszter@example.hu",
  "toth.bence@example.hu",
  "nagy.reka@example.hu",
  DEMO_KITCHEN_EMAIL,
] as const;

export const isDemoEmail = (email: string) => (DEMO_EMAILS as readonly string[]).includes(email.trim().toLowerCase());

export const DEMO_EMAIL_RESERVED = "Ez az e-mail-cím a bemutató (demó) fiókoknak van fenntartva. Adj meg másikat.";
