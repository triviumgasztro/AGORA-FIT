import {
  CalendarDays,
  FileUp,
  LayoutGrid,
  ReceiptText,
  ShoppingBag,
  Truck,
  UserRound,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  short: string;
  icon: LucideIcon;
  /** Other routes that belong to this section (for the active state). */
  matches?: string[];
}

/** Primary app sections – the sidebar on desktop, the bottom tab bar on mobile. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/vezerlopult", label: "Áttekintés", short: "Áttekintés", icon: LayoutGrid },
  { href: "/etrend", label: "Étrend", short: "Étrend", icon: CalendarDays, matches: ["/etrend-feltoltes"] },
  { href: "/rendeles", label: "Rendelés", short: "Rendelés", icon: ShoppingBag },
  { href: "/rendeleseim", label: "Rendeléseim", short: "Rendelések", icon: ReceiptText },
  { href: "/profil", label: "Profil", short: "Profil", icon: UserRound, matches: ["/szallitas"] },
];

/** Account shortcuts, shown under the primary sections in the sidebar. */
export const ACCOUNT_ITEMS: NavItem[] = [
  { href: "/etrend-feltoltes", label: "Étrend feltöltése", short: "Feltöltés", icon: FileUp },
  { href: "/szallitas", label: "Szállítási beállítások", short: "Szállítás", icon: Truck },
];

export function isActive(pathname: string, item: NavItem): boolean {
  const own = pathname === item.href || pathname.startsWith(`${item.href}/`);
  return own || (item.matches ?? []).some((m) => pathname === m || pathname.startsWith(`${m}/`));
}
