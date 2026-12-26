"use client";

import Link from "next/link";
import { PendingIcon } from "@/components/ui/LinkPending";
import { usePathname } from "next/navigation";
import { Archive, BadgePercent, Ban, Bell, FileUp, BookOpen, ChefHat, ClipboardList, CookingPot, FileWarning, LayoutGrid, Leaf, OctagonAlert, Receipt, ScrollText, ShieldCheck, Mail, Sparkles, UserRound, Users } from "lucide-react";
import { cn } from "@/lib/cn";

export const ADMIN_NAV = [
  { href: "/admin", label: "Áttekintés", icon: LayoutGrid },
  { href: "/admin/rendelesek", label: "Rendelések", icon: ClipboardList },
  { href: "/admin/lemondasok", label: "Lemondások", icon: Ban },
  { href: "/admin/visszatartott", label: "Visszatartott tételek", icon: OctagonAlert },
  { href: "/konyha", label: "Konyhai nézet", icon: CookingPot },
  { href: "/admin/alapanyagok", label: "Alapanyagok", icon: Leaf },
  { href: "/admin/receptek", label: "Receptek és allergének", icon: ChefHat },
  { href: "/admin/kinalatok", label: "Kínálatok és étlap", icon: BookOpen },
  { href: "/admin/arazas", label: "Árazás", icon: Receipt },
  { href: "/admin/kedvezmenyek", label: "Kedvezmények", icon: BadgePercent },
  { href: "/admin/edzok", label: "Edzők és kuponok", icon: UserRound },
  { href: "/admin/vendegek", label: "Vendégek", icon: Users },
  { href: "/admin/etrend-feltoltesek", label: "Feltöltött étrendek", icon: FileUp },
  { href: "/admin/mi-etrendek", label: "MI-étrendek", icon: Sparkles },
  { href: "/admin/tajekoztato", label: "Kockázati tájékoztató", icon: FileWarning },
  { href: "/admin/postafiok", label: "Postafiók", icon: Bell },
  { href: "/admin/ertesitesek", label: "Értesítésnapló", icon: Mail },
  { href: "/admin/fiokok", label: "Adminfiókok", icon: ShieldCheck },
  { href: "/admin/naplo", label: "Napló", icon: ScrollText },
  { href: "/admin/megorzes", label: "Adatmegőrzés", icon: Archive },
] as const;

const isActive = (pathname: string, href: string) => (href === "/admin" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin navigáció" className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
      {ADMIN_NAV.map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "press flex h-9 shrink-0 items-center gap-2.5 rounded-[10px] px-3 text-[13.5px] font-medium whitespace-nowrap",
              active ? "bg-white text-forest-800 shadow-[0_1px_2px_rgb(24_34_31/0.06)]" : "text-muted hover:text-ink",
            )}
          >
            <PendingIcon icon={Icon} strokeWidth={active ? 1.9 : 1.5} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
