import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { LogOut } from "lucide-react";
import { Logo } from "@/components/layout/Logo";
import { Notice } from "@/components/ui/Notice";
import { KitchenNav } from "@/components/kitchen/KitchenNav";
import { logoutAction } from "@/app/actions/auth";
import { isDatabaseConfigured } from "@/server/db";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: { default: "Konyha", template: "%s · Konyha · AGORA FIT" }, robots: { index: false } };

/**
 * The kitchen's screens (package 4): the day's production, the packing list and the labels. For the
 * kitchen account and, to check them, for admins. Every page reads through the kitchen's own database
 * functions; this layout only frames them. Printing hides the frame.
 */
export default async function KitchenLayout({ children }: { children: React.ReactNode }) {
  if (!isDatabaseConfigured()) {
    return (
      <main className="mx-auto max-w-xl px-6 py-16">
        <Logo size="sm" href="/" />
        <Notice tone="info" title="A konyhai felülethez adatbázis kell" className="mt-8">
          Ez az előnézet adatbázis nélkül fut, ezért nincs gyártási adat.
        </Notice>
      </main>
    );
  }
  const user = await requireUser("konyha", "admin");
  return (
    <div className="min-h-dvh bg-cream print:bg-white">
      <header className="border-b border-sand-200 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-8 print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Logo size="sm" href="/konyha" />
            <span className="rounded-full bg-forest-800 px-2 py-0.5 text-[11px] font-semibold text-cream">Konyha</span>
          </div>
          <div className="flex items-center gap-3 text-[13px] text-ink-soft">
            {user.role === "admin" && (
              <Link href="/admin" className="text-forest-800 hover:underline">
                ← Admin
              </Link>
            )}
            <span className="hidden sm:inline">
              {user.lastName} {user.firstName}
            </span>
            <form action={logoutAction}>
              <button type="submit" className="press flex min-h-10 items-center gap-1.5 rounded-md px-2 text-muted hover:text-ink">
                <LogOut className="size-4" strokeWidth={1.5} aria-hidden /> Kilépés
              </button>
            </form>
          </div>
        </div>
        <div className="mx-auto mt-3 max-w-6xl">
          <Suspense>
            <KitchenNav />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-8 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}
