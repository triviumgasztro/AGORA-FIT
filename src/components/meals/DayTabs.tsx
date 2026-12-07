import Link from "next/link";
import { DAYS } from "@/data/meal-plan";
import type { DayKey } from "@/lib/types";
import { cn } from "@/lib/cn";

export function DayTabs({ active }: { active: DayKey }) {
  return (
    <nav aria-label="Napok" className="-mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1.5 rounded-full border border-sand-200 bg-paper p-1.5">
        {DAYS.map((d) => {
          const isActive = d.id === active;
          return (
            <li key={d.id}>
              <Link
                href={`/etrend/${d.id}`}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "block rounded-full px-4 py-2 text-[13.5px] font-semibold transition-colors",
                  isActive ? "bg-forest-800 text-cream" : "text-ink-soft hover:bg-sand-100",
                )}
              >
                {d.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
