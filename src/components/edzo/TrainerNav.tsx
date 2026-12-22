"use client";

import Link from "next/link";
import { PendingIcon } from "@/components/ui/LinkPending";
import { usePathname } from "next/navigation";
import { Bell, ReceiptText, TicketPercent, Users } from "lucide-react";
import { cn } from "@/lib/cn";

const TRAINER_NAV = [
  { href: "/edzo", label: "Vendégeim", icon: Users },
  { href: "/edzo/rendelesek", label: "Rendelések", icon: ReceiptText },
  { href: "/edzo/kupon", label: "Kuponom", icon: TicketPercent },
  { href: "/edzo/ertesitesek", label: "Értesítések", icon: Bell },
] as const;

/** A guest's page and a diet belong under "Vendégeim". */
const isActive = (pathname: string, href: string) =>
  href === "/edzo"
    ? pathname === href || pathname.startsWith("/edzo/vendegek") || pathname.startsWith("/edzo/etrendek")
    : pathname === href || pathname.startsWith(`${href}/`);

export function TrainerNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Edzői navigáció" className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
      {TRAINER_NAV.map(({ href, label, icon: Icon }) => {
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
