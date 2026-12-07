import Link from "next/link";
import { cn } from "@/lib/cn";

/**
 * Typographic placeholder wordmark.
 * TODO: replace with the original AGORA restaurant logo once it is provided
 * (put the file at /public/brand/ and render it with next/image here).
 */
export function Logo({
  tone = "dark",
  href = "/",
  className,
}: {
  tone?: "dark" | "light";
  href?: string;
  className?: string;
}) {
  const color = tone === "dark" ? "text-forest-800" : "text-cream";
  return (
    <Link href={href} aria-label="AGORA FIT – főoldal" className={cn("inline-flex items-baseline gap-2", color, className)}>
      <span className="font-serif text-[1.65rem] font-semibold leading-none tracking-[0.14em]">AGORA</span>
      <span
        className={cn(
          "rounded-full px-2 py-0.5 text-[10px] font-bold leading-none tracking-[0.22em]",
          tone === "dark" ? "bg-forest-800 text-cream" : "bg-cream text-forest-900",
        )}
      >
        FIT
      </span>
    </Link>
  );
}
