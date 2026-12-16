import { CalendarDays, FileText, House, ReceiptText, ShoppingBag, Target, Truck, UserRound, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  short: string;
  icon: LucideIcon;
}

/** The four everyday sections – the bottom tab bar on phones, the sidebar on large screens. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/vezerlopult", label: "Ma", short: "Ma", icon: House },
  { href: "/etrend", label: "Hét", short: "Hét", icon: CalendarDays },
  { href: "/rendeles", label: "Rendelés", short: "Rendelés", icon: ShoppingBag },
  { href: "/rendeleseim", label: "Rendeléseim", short: "Rendeléseim", icon: ReceiptText },
];

/** Account pages – reached from the avatar (phones) or the sidebar (large screens). */
export const ACCOUNT_ITEMS: NavItem[] = [
  { href: "/profil", label: "Profil", short: "Profil", icon: UserRound },
  { href: "/etrend-tervezo", label: "Céljaim és saját étrend", short: "Céljaim", icon: Target },
  { href: "/szallitas", label: "Szállítás", short: "Szállítás", icon: Truck },
  { href: "/etrend-feltoltes", label: "Étrend feltöltése", short: "Feltöltés", icon: FileText },
];

/** "/etrend" must not light up on "/etrend-feltoltes". */
export function isExactSection(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
