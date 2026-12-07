"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { cn } from "@/lib/cn";
import { logoutAction } from "@/app/actions/auth";
import { Logo } from "./Logo";
import { ACCOUNT_ITEMS, NAV_ITEMS, isExactSection, type NavItem } from "./nav-items";

function SidebarLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      transitionTypes={["tab"]}
      aria-current={active ? "page" : undefined}
      className={cn(
        "press flex h-10 items-center gap-3 rounded-[10px] px-3 text-[14px] font-medium",
        active ? "bg-white text-forest-800 shadow-[0_1px_2px_rgb(24_34_31/0.06)]" : "text-muted hover:text-ink",
      )}
    >
      <Icon className="size-[19px] shrink-0" strokeWidth={active ? 1.9 : 1.5} aria-hidden />
      {item.label}
    </Link>
  );
}

/** Large screens: a slim, quiet sidebar. */
export function Sidebar({ customerName, initials, live = false }: { customerName: string; initials: string; live?: boolean }) {
  const pathname = usePathname();
  return (
    <aside
      style={{ viewTransitionName: "app-sidebar" }}
      className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-sand-200 px-4 py-7 lg:flex"
    >
      <Logo size="sm" href="/vezerlopult" className="px-2" />

      <nav aria-label="Fő navigáció" className="mt-10 flex flex-col gap-1">
        {NAV_ITEMS.map((item) => (
          <SidebarLink key={item.href} item={item} active={isExactSection(pathname, item.href)} />
        ))}
      </nav>

      <p className="mt-9 px-3 text-[12px] font-medium text-muted">Fiók</p>
      <nav aria-label="Fiók" className="mt-2 flex flex-col gap-1">
        {ACCOUNT_ITEMS.map((item) => (
          <SidebarLink key={item.href} item={item} active={isExactSection(pathname, item.href)} />
        ))}
      </nav>

      <div className="mt-auto flex items-center gap-3 px-2">
        <span className="flex size-8 items-center justify-center rounded-full bg-forest-800 text-[12px] font-semibold text-cream">
          {initials}
        </span>
        <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-ink">{customerName}</span>
        {live ? (
          <form action={logoutAction}>
            <button type="submit" aria-label="Kijelentkezés" className="press rounded-md p-1.5 text-muted hover:text-ink">
              <LogOut className="size-4" strokeWidth={1.5} aria-hidden />
            </button>
          </form>
        ) : (
          <Link href="/belepes" aria-label="Kijelentkezés" className="press rounded-md p-1.5 text-muted hover:text-ink">
            <LogOut className="size-4" strokeWidth={1.5} aria-hidden />
          </Link>
        )}
      </div>
    </aside>
  );
}

/** Phones and tablets: the bottom tab bar, always within thumb reach. */
export function TabBar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Fő navigáció"
      style={{ viewTransitionName: "app-tabbar" }}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-sand-200 bg-cream/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150 lg:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-4">
        {NAV_ITEMS.map((item) => {
          const active = isExactSection(pathname, item.href);
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                transitionTypes={["tab"]}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "press flex h-[62px] flex-col items-center justify-center gap-1 text-[11px] font-medium",
                  active ? "text-forest-800" : "text-muted",
                )}
              >
                <Icon className="size-[22px]" strokeWidth={active ? 1.9 : 1.5} aria-hidden />
                {item.short}
                <span
                  aria-hidden
                  className={cn(
                    "size-1 rounded-full bg-forest-800 transition-[opacity,transform] duration-200 ease-[var(--ease-out-soft)]",
                    active ? "scale-100 opacity-100" : "scale-0 opacity-0",
                  )}
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
