"use client";

import Link from "next/link";
import { PendingText } from "@/components/ui/LinkPending";
import { usePathname, useSearchParams } from "next/navigation";
import { Printer } from "lucide-react";
import { cn } from "@/lib/cn";

const TABS = [
  { href: "/konyha", label: "Gyártás" },
  { href: "/konyha/csomagolas", label: "Csomagolás" },
  { href: "/konyha/cimkek", label: "Címkék" },
  { href: "/konyha/ertesitesek", label: "Értesítések" },
] as const;

/** The kitchen's three views of the same day; the chosen day goes along. */
export function KitchenNav() {
  const pathname = usePathname();
  const day = useSearchParams().get("nap");
  return (
    <nav aria-label="Konyhai nézetek" className="flex gap-1 overflow-x-auto">
      {TABS.map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={day ? `${t.href}?nap=${day}` : t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "press flex h-10 shrink-0 items-center rounded-full px-4 text-[14px] font-medium whitespace-nowrap",
              active ? "bg-forest-800 text-cream" : "text-ink-soft hover:bg-white",
            )}
          >
            <PendingText>{t.label}</PendingText>
          </Link>
        );
      })}
    </nav>
  );
}

export function PrintButton({ label = "Nyomtatás" }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="press inline-flex h-10 items-center gap-2 rounded-full bg-forest-800 px-5 text-[14px] font-semibold text-cream hover:bg-forest-900 print:hidden"
    >
      <Printer className="size-4" aria-hidden />
      {label}
    </button>
  );
}
