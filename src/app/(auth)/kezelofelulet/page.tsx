import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { isDatabaseConfigured } from "@/server/db";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Kezelőfelület" };

/**
 * The kitchen's old landing page. Its screens are ready (package 4, /konyha): this address only forwards
 * there, so saved links keep working. Everyone else is sent to their own start page by requireUser.
 */
export default async function StaffHomePage() {
  if (!isDatabaseConfigured()) notFound();
  await requireUser("konyha");
  redirect("/konyha");
}
