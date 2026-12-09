import type { Metadata } from "next";
import Link from "next/link";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { Notice } from "@/components/ui/Notice";
import { getDb } from "@/server/db";
import { resetTokenUsable } from "@/server/auth/reset";

export const metadata: Metadata = { title: "Új jelszó beállítása" };

/** The page a reset link opens: the token is checked first, then the new password is asked. */
export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const raw = (await searchParams).token;
  const token = (Array.isArray(raw) ? raw[0] : raw) ?? "";
  const db = getDb();
  const usable = db ? await resetTokenUsable(db, token) : false;
  if (!usable) {
    return (
      <div>
        <h1 className="type-display text-ink">Új jelszó beállítása</h1>
        <div data-reset-invalid>
          <Notice tone="warning" title="A hivatkozás nem használható" className="mt-6">
            Lejárt, már felhasználták, vagy hibás. A hivatkozás egy óráig érvényes, és egyszer használható.
          </Notice>
        </div>
        <Link href="/elfelejtett-jelszo" className="mt-3 -mb-3 inline-block py-3 type-small font-semibold text-forest-800 hover:underline">
          Új hivatkozás kérése
        </Link>
      </div>
    );
  }
  return <ResetPasswordForm token={token} />;
}
