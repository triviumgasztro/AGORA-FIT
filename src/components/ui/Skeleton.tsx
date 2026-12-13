import { cn } from "@/lib/cn";

/** A loading placeholder block with a faint light sweep (`skeleton`, globals.css). Decorative. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden data-skeleton className={cn("skeleton", className)} />;
}
