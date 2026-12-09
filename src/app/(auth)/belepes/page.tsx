import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/LoginForm";
import { Notice } from "@/components/ui/Notice";
import { isDatabaseConfigured } from "@/server/db";
import { getCurrentUser, landingOf } from "@/server/auth/session";

export const metadata: Metadata = { title: "Belépés" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ jelszo?: string | string[] }> }) {
  const live = isDatabaseConfigured();
  const user = live ? await getCurrentUser() : null;
  if (user) redirect(landingOf(user));
  const changed = (await searchParams).jelszo === "uj";
  return (
    <>
      {changed && (
        <div data-password-reset-done>
          <Notice tone="info" title="Az új jelszavad elmentettük" className="mb-6">
            Lépj be az új jelszóval.
          </Notice>
        </div>
      )}
      <LoginForm live={live} />
    </>
  );
}
