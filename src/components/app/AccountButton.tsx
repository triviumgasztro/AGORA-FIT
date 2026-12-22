"use client";

import { createContext, useContext, type ReactNode } from "react";
import Link from "next/link";
import { customer } from "@/data/customer";
import { cn } from "@/lib/cn";

/** The signed-in customer's monogram; the preview's sample customer when no account is provided. */
const AccountContext = createContext(`${customer.lastName[0]}${customer.firstName[0]}`);

export function AccountProvider({ initials, children }: { initials: string; children: ReactNode }) {
  return <AccountContext value={initials}>{children}</AccountContext>;
}

/** Round monogram that opens the account (phones; the sidebar does it on large screens). */
export function AccountButton({ className }: { className?: string }) {
  const initials = useContext(AccountContext);
  return (
    <Link
      href="/profil"
      transitionTypes={["nav-forward"]}
      className={cn(
        "press flex size-10 shrink-0 items-center justify-center rounded-full bg-forest-800 text-[13px] font-semibold text-cream lg:hidden",
        className,
      )}
    >
      <span aria-hidden>{initials}</span>
      <span className="sr-only">Fiók és beállítások</span>
    </Link>
  );
}
