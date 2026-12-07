import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/LoginForm";
import { isDatabaseConfigured } from "@/server/db";
import { HOME_OF, getCurrentUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Belépés" };

export default async function LoginPage() {
  const live = isDatabaseConfigured();
  const user = live ? await getCurrentUser() : null;
  if (user) redirect(HOME_OF[user.role]);
  return <LoginForm live={live} />;
}
