import Link from "next/link";
import { PREVIEW_TODAY } from "@/data/customer";
import type { DayKey } from "@/lib/types";
import { cn } from "@/lib/cn";

/** Segmented control between the daily and the weekly diet view. */
export function ViewSwitch({ view, day = PREVIEW_TODAY.day }: { view: "nap" | "het"; day?: DayKey }) {
  const items = [
    { id: "nap", label: "Nap", href: `/etrend/${day}` },
    { id: "het", label: "Hét", href: "/etrend" },
  ] as const;
  return (
    <nav aria-label="Nézet" className="inline-flex rounded-md border border-sand-200 bg-paper p-1">
      {items.map((item) => (
        <Link
          key={item.id}
          href={item.href}
          aria-current={view === item.id ? "page" : undefined}
          className={cn(
            "rounded-[5px] px-4 py-1.5 text-[13px] font-semibold transition-colors",
            view === item.id ? "bg-forest-800 text-cream" : "text-ink-soft hover:bg-sand-100",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
