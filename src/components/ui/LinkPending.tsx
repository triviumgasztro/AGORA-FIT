"use client";

import { useLinkStatus } from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

/*
 * Instant feedback for links to pages that are rendered on request (admin, trainer, kitchen): until the new page
 * arrives, the clicked link shows that it is on its way. Used inside a <Link>. Fixed size, so nothing moves.
 */

/** The link's icon; while the page loads, a small spinner in its place. */
export function PendingIcon({ icon: Icon, strokeWidth, className }: { icon: LucideIcon; strokeWidth?: number; className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <span className={cn("relative inline-flex size-[17px] shrink-0", className)} data-link-pending={pending || undefined}>
      <Icon className={cn("size-full transition-opacity", pending && "opacity-0")} strokeWidth={strokeWidth} aria-hidden />
      <span
        aria-hidden
        className={cn(
          "absolute inset-[2px] rounded-full border-[1.6px] border-current border-t-transparent opacity-0",
          pending && "animate-spin opacity-100",
        )}
      />
    </span>
  );
}

/** The link's text, gently pulsing while the page loads (for links without an icon). */
export function PendingText({ children, className }: { children: React.ReactNode; className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <span className={cn(pending && "animate-pulse-soft", className)} data-link-pending={pending || undefined}>
      {children}
    </span>
  );
}
