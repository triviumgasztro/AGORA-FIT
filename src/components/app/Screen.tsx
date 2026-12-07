import { ViewTransition, type ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { customer } from "@/data/customer";
import { cn } from "@/lib/cn";

/**
 * One app screen. Animates in on navigation: a soft crossfade between the main
 * tabs, a short directional slide when going deeper ("nav-forward") or back.
 */
export function Screen({ children, className }: { children: ReactNode; className?: string }) {
  const map = { tab: "tab", "nav-forward": "nav-forward", "nav-back": "nav-back", default: "none" };
  return (
    <ViewTransition enter={map} exit={map} default="none">
      <div className={cn("screen-x pt-3 lg:pt-10", className)}>{children}</div>
    </ViewTransition>
  );
}

/** Round monogram that opens the account (phones; the sidebar does it on large screens). */
export function AccountButton({ className }: { className?: string }) {
  return (
    <Link
      href="/profil"
      transitionTypes={["nav-forward"]}
      aria-label="Fiók és beállítások"
      className={cn(
        "press flex size-10 shrink-0 items-center justify-center rounded-full bg-forest-800 text-[13px] font-semibold text-cream lg:hidden",
        className,
      )}
    >
      {customer.lastName[0]}
      {customer.firstName[0]}
    </Link>
  );
}

/** Large, calm screen title. */
export function ScreenHeader({
  eyebrow,
  title,
  description,
  back,
  action,
  account = true,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Sub-pages: a back link instead of the account button. */
  back?: { href: string; label: string };
  action?: ReactNode;
  account?: boolean;
}) {
  return (
    <header className="mb-7 lg:mb-10">
      {back && (
        <Link
          href={back.href}
          transitionTypes={["nav-back"]}
          className="press -ml-1.5 mb-3 inline-flex h-9 items-center gap-0.5 pr-2 text-[14px] font-medium text-forest-800"
        >
          <ChevronLeft className="size-5" strokeWidth={1.75} aria-hidden />
          {back.label}
        </Link>
      )}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h1 className="mt-1 font-display text-[1.875rem] font-bold leading-[1.12] text-ink lg:text-[2.125rem]">
            {title}
          </h1>
          {description && <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-muted">{description}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {action}
          {account && !back && <AccountButton />}
        </div>
      </div>
    </header>
  );
}

/** A quiet section title with an optional trailing link or note. */
export function SectionTitle({ title, trailing, className }: { title: ReactNode; trailing?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-3 flex items-baseline justify-between gap-4", className)}>
      <h2 className="font-display text-[1.0625rem] font-bold text-ink">{title}</h2>
      {trailing && <div className="text-[13.5px] text-muted">{trailing}</div>}
    </div>
  );
}
