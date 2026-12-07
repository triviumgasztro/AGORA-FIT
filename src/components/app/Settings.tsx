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

const ROW = "press flex min-h-14 w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-sand-100/50";

export function SettingsRow({
  href,
  action,
  icon: Icon,
  title,
  detail,
  tone = "default",
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
  tone?: "default" | "danger";
} & (
  | { href: string; action?: never }
  /** A server action (e.g. logout) – sent as a POST form, never as a link that could be prefetched. */
  | { action: () => Promise<void>; href?: never }
)) {
  const content = (
    <>
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-full",
            tone === "danger" ? "bg-danger-light text-danger" : "bg-forest-50 text-forest-800",
          )}
        >
          <Icon className="size-[18px]" strokeWidth={1.6} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block type-small font-medium", tone === "danger" ? "text-danger" : "text-ink")}>{title}</span>
          {detail && <span className="block truncate type-small text-muted">{detail}</span>}
        </span>
        {tone !== "danger" && <ChevronRight className="size-4 shrink-0 text-sand-300" aria-hidden />}
    </>
  );
  return (
    <li className="border-b border-sand-100 last:border-0">
      {action ? (
        <form action={action}>
          <button type="submit" className={ROW}>
            {content}
          </button>
        </form>
      ) : (
        <Link href={href} transitionTypes={["nav-forward"]} className={ROW}>
          {content}
        </Link>
      )}
    </li>
  );
}
