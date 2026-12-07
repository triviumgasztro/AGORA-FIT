import {
  CalendarDays,
  FileUp,
  LayoutGrid,
  ShoppingBag,
  Truck,
  type LucideIcon,
} from "lucide-react";

export const NAV_ITEMS: { href: string; label: string; short: string; icon: LucideIcon }[] = [
  { href: "/vezerlopult", label: "Áttekintés", short: "Áttekintés", icon: LayoutGrid },
  { href: "/etrend", label: "Heti étrend", short: "Étrend", icon: CalendarDays },
  { href: "/rendeles", label: "Heti rendelés", short: "Rendelés", icon: ShoppingBag },
  { href: "/etrend-feltoltes", label: "Étrend feltöltése", short: "Feltöltés", icon: FileUp },
  { href: "/szallitas", label: "Szállítás és átvétel", short: "Szállítás", icon: Truck },
];
