import type { Metadata } from "next";
import { LogOut } from "lucide-react";
import { Logo } from "@/components/layout/Logo";
import { AdminNav } from "@/components/admin/AdminNav";
import { Notice } from "@/components/ui/Notice";
import { logoutAction } from "@/app/actions/auth";
import { isDatabaseConfigured } from "@/server/db";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin · AGORA FIT" }, robots: { index: false } };

/**
 * The AGORA admin area (stage 4b). Every page and the server action check the admin
 * role on the server again; this layout only frames them. Without a database there is
 * nothing to manage – the preview says so instead of showing sample data.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!isDatabaseConfigured()) {
    return (
      <main className="mx-auto max-w-xl px-6 py-16">
        <Logo size="sm" href="/" />
        <Notice tone="info" title="Az adminfelülethez adatbázis kell" className="mt-8">
          Ez az előnézet adatbázis nélkül fut, ezért itt nincs mit kezelni. Az adminfelület adatbázissal működik (lásd README).
        </Notice>
      </main>
    );
  }
  const user = await requireUser("admin");
  return (
    <div className="min-h-dvh bg-cream lg:flex">
      <aside className="border-b border-sand-200 px-4 pb-3 pt-[calc(1rem+env(safe-area-inset-top))] lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:border-b-0 lg:border-r lg:py-7">
        <div className="flex items-center justify-between px-2">
          <Logo size="sm" href="/admin" />
          <span className="rounded-full bg-forest-800 px-2 py-0.5 text-[11px] font-semibold text-cream">Admin</span>
        </div>
        <div className="mt-4 lg:mt-8">
          <AdminNav />
        </div>
        <div className="mt-3 flex items-center gap-2 px-2 lg:mt-auto">
          <span className="min-w-0 flex-1 truncate text-[13px] text-ink-soft">
            {user.lastName} {user.firstName}
          </span>
          <form action={logoutAction}>
            <button type="submit" className="press flex items-center gap-1.5 rounded-md px-2 py-1 text-[13px] text-muted hover:text-ink">
              <LogOut className="size-4" strokeWidth={1.5} aria-hidden /> Kilépés
            </button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 lg:py-10">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
