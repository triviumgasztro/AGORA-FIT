import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PasswordChangeForm } from "@/components/auth/PasswordChangeForm";
import { isDatabaseConfigured } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Új jelszó" };

/** Not part of the guest screens: reached after an admin-set temporary password (D10). */
export default async function PasswordChangePage() {
  if (!isDatabaseConfigured()) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/belepes");
  return <PasswordChangeForm required={user.mustChangePassword} />;
}
