import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/auth/RegisterForm";
import { isDatabaseConfigured } from "@/server/db";
import { getCurrentUser, landingOf } from "@/server/auth/session";

export const metadata: Metadata = { title: "Regisztráció" };

/** A trainer's invitation link carries the code (?kod=…): it only fills in the field, in the form codes have. */
const inviteCode = (v: string | string[] | undefined) => {
  const code = (Array.isArray(v) ? v[0] : v)?.trim().toUpperCase() ?? "";
  return /^[A-Z0-9-]{1,20}$/.test(code) ? code : "";
};

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ kod?: string | string[] }> }) {
  const live = isDatabaseConfigured();
  const user = live ? await getCurrentUser() : null;
  if (user) redirect(landingOf(user));
  return <RegisterForm live={live} trainerCode={inviteCode((await searchParams).kod)} />;
}
