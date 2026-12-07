"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { cn } from "@/lib/cn";
import { Logo } from "./Logo";
import { ACCOUNT_ITEMS, NAV_ITEMS, isActive, type NavItem } from "./nav-items";

function SidebarLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-10 items-center gap-3 rounded-md px-3 text-[14px] font-medium transition-colors",
        active ? "bg-white/12 text-cream" : "text-cream/70 hover:bg-white/6 hover:text-cream",
      )}
    >
      <Icon className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
      {item.label}
    </Link>
  );
}

/** Persistent desktop navigation. */
export function Sidebar({ customerName, initials }: { customerName: string; initials: string }) {
  const pathname = usePathname();
  const accountActive = ACCOUNT_ITEMS.some((i) => isActive(pathname, i));
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col bg-forest-800 px-4 py-6 text-cream lg:flex">
      <Logo tone="light" size="sm" href="/vezerlopult" className="px-2" />

      <nav aria-label="Fő navigáció" className="mt-8 flex flex-col gap-0.5">
        {NAV_ITEMS.map((item) => (
          <SidebarLink
            key={item.href}
            item={item}
            active={accountActive ? pathname === item.href || pathname.startsWith(`${item.href}/`) : isActive(pathname, item)}
          />
        ))}
      </nav>

      <p className="mt-8 px-3 text-[12px] font-medium text-cream/45">Fiók</p>
      <nav aria-label="Fiókbeállítások" className="mt-1.5 flex flex-col gap-0.5">
        {ACCOUNT_ITEMS.map((item) => (
          <SidebarLink key={item.href} item={item} active={isActive(pathname, item)} />
        ))}
      </nav>

      <div className="mt-auto border-t border-white/10 pt-4">
        <Link href="/profil" className="flex items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-white/6">
          <span className="flex size-8 items-center justify-center rounded-full bg-cream/15 text-[12px] font-semibold">
            {initials}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13.5px] font-semibold">{customerName}</span>
            <span className="block text-[12px] text-cream/55">Ügyfélfiók</span>
          </span>
        </Link>
        <Link
          href="/belepes"
          className="mt-1 flex h-9 items-center gap-3 rounded-md px-3 text-[13px] text-cream/60 transition-colors hover:text-cream"
        >
          <LogOut className="size-4" strokeWidth={1.75} aria-hidden />
          Kijelentkezés
        </Link>
      </div>
    </aside>
  );
}

/** Compact app bar on phones and tablets. */
export function MobileTopBar({ initials }: { initials: string }) {
  return (
    <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-sand-200 bg-cream/95 px-4 backdrop-blur lg:hidden">
      <Logo href="/vezerlopult" size="sm" />
      <Link
        href="/profil"
        aria-label="Profil"
        className="flex size-9 items-center justify-center rounded-full bg-forest-800 text-[12px] font-semibold text-cream"
      >
        {initials}
      </Link>
    </div>
  );
}

/** Persistent bottom navigation on phones and tablets. */
export function MobileTabBar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Fő navigáció"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-sand-200 bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <ul className="grid grid-cols-5">
        {NAV_ITEMS.map((item) => {
          const active = isActive(pathname, item);
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center gap-0.5 pb-2 pt-2.5 text-[11px] font-medium",
                  active ? "text-forest-800" : "text-muted",
                )}
              >
                <Icon className="size-5" strokeWidth={active ? 2 : 1.75} aria-hidden />
                {item.short}
                <span aria-hidden className={cn("mt-0.5 h-0.5 w-5 rounded-full", active ? "bg-forest-800" : "bg-transparent")} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
