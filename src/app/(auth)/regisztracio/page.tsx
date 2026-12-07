import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/auth/RegisterForm";
import { isDatabaseConfigured } from "@/server/db";
import { HOME_OF, getCurrentUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Regisztráció" };

export default async function RegisterPage() {
  const live = isDatabaseConfigured();
  const user = live ? await getCurrentUser() : null;
  if (user) redirect(HOME_OF[user.role]);
  return <RegisterForm live={live} />;
}
