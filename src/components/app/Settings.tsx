import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

/** A group of settings rows on one quiet white surface, like a phone's settings list. */
export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section>
      {title && <h2 className="eyebrow mb-2 px-1">{title}</h2>}
      <ul className="overflow-hidden rounded-[var(--radius-photo)] bg-white shadow-[0_1px_2px_rgb(16_22_20/0.04)]">
        {children}
      </ul>
    </section>
  );
}

export function SettingsRow({
  href,
  icon: Icon,
  title,
  detail,
  tone = "default",
}: {
  href: string;
  icon: LucideIcon;
  title: string;
  detail?: string;
  tone?: "default" | "danger";
}) {
  return (
    <li className="border-b border-sand-100 last:border-0">
      <Link
        href={href}
        transitionTypes={["nav-forward"]}
        className="press flex min-h-14 items-center gap-3.5 px-4 py-3 transition-colors hover:bg-sand-100/50"
      >
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-full",
            tone === "danger" ? "bg-danger-light text-danger" : "bg-forest-50 text-forest-800",
          )}
        >
          <Icon className="size-[18px]" strokeWidth={1.6} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block text-[15px] font-medium", tone === "danger" ? "text-danger" : "text-ink")}>{title}</span>
          {detail && <span className="block truncate text-[13px] text-muted">{detail}</span>}
        </span>
        {tone !== "danger" && <ChevronRight className="size-4 shrink-0 text-sand-300" aria-hidden />}
      </Link>
    </li>
  );
}
