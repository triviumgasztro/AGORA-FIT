"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { cn } from "@/lib/cn";
import { BRAND } from "@/config/brand";
import { Logo } from "./Logo";
import { NAV_ITEMS } from "./nav-items";

function isActive(pathname: string, href: string) {
  if (href === "/etrend") return pathname === "/etrend" || pathname.startsWith("/etrend/");
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Sidebar({ customerName, initials }: { customerName: string; initials: string }) {
  const pathname = usePathname();
  return (
    <aside className="sticky top-0 hidden h-dvh w-68 shrink-0 flex-col bg-forest-800 px-5 py-7 text-cream lg:flex">
      <Logo tone="light" size="md" href="/vezerlopult" className="px-2" />
      {!(BRAND.logo.light && BRAND.logo.includesTagline) && (
        <p className="mt-1.5 px-3 text-[11px] tracking-[0.08em] text-cream/55">Étterem és Kávézó</p>
      )}

      <nav aria-label="Fő navigáció" className="mt-10 flex flex-col gap-1">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2.5 text-[14px] font-medium transition-colors",
                active ? "bg-white/10 text-cream shadow-[inset_2px_0_0_var(--color-cream)]" : "text-cream/70 hover:bg-white/5 hover:text-cream",
              )}
            >
              <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto border-t border-white/10 pt-5">
        <div className="flex items-center gap-3 px-3">
          <span className="flex size-9 items-center justify-center rounded-full bg-cream/12 text-xs font-bold tracking-wider">
            {initials}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{customerName}</p>
            <p className="text-xs text-cream/55">Ügyfélfiók</p>
          </div>
        </div>
        <Link
          href="/belepes"
          className="mt-4 flex items-center gap-3 rounded-md px-3 py-2 text-[13px] text-cream/60 transition-colors hover:text-cream"
        >
          <LogOut className="size-4" strokeWidth={1.75} aria-hidden />
          Kijelentkezés
        </Link>
      </div>
    </aside>
  );
}

export function MobileTopBar({ initials }: { initials: string }) {
  return (
    <div className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-sand-200 bg-cream/95 px-5 backdrop-blur lg:hidden">
      <Logo href="/vezerlopult" size="sm" />
      <span className="flex size-9 items-center justify-center rounded-full bg-forest-800 text-xs font-bold tracking-wider text-cream">
        {initials}
      </span>
    </div>
  );
}

export function MobileTabBar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Fő navigáció"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-sand-200 bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <ul className="grid grid-cols-5">
        {NAV_ITEMS.map(({ href, short, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center gap-1 py-2.5 text-[10.5px] font-semibold",
                  active ? "text-forest-800" : "text-muted",
                )}
              >
                <span className={cn("flex h-7 w-12 items-center justify-center rounded-md", active && "bg-forest-100")}>
                  <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
                </span>
                {short}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
