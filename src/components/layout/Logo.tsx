import Image from "next/image";
import Link from "next/link";
import { BRAND } from "@/config/brand";
import { cn } from "@/lib/cn";

type Tone = "dark" | "light";
type Size = "sm" | "md" | "lg";

const heights: Record<Size, number> = { sm: 28, md: 34, lg: 44 };

/**
 * AGORA FIT logo.
 * Renders the original AGORA logo from `src/config/brand.ts` once it is set;
 * until then a typographic placeholder wordmark is shown. The "FIT" mark is
 * always added next to the restaurant logo.
 *
 * `tone="dark"` is for light backgrounds, `tone="light"` for the green background.
 */
export function Logo({
  tone = "dark",
  size = "md",
  href = "/",
  className,
}: {
  tone?: Tone;
  size?: Size;
  href?: string | null;
  className?: string;
}) {
  const src = tone === "dark" ? BRAND.logo.dark : (BRAND.logo.light ?? BRAND.logo.dark);
  const height = heights[size];

  const content = (
    <>
      {src ? (
        <Image
          src={src}
          alt={BRAND.logo.alt}
          width={Math.round((height * BRAND.logo.width) / BRAND.logo.height)}
          height={height}
          priority
          unoptimized={src.endsWith(".svg")}
          className="h-auto w-auto"
          style={{ height }}
        />
      ) : (
        <span
          className="font-serif font-semibold leading-none tracking-[0.14em]"
          style={{ fontSize: Math.round(height * 0.78) }}
        >
          {BRAND.name}
        </span>
      )}
      <span
        className={cn(
          "rounded-full px-2 py-0.5 text-[10px] font-bold leading-none tracking-[0.22em]",
          tone === "dark" ? "bg-forest-800 text-cream" : "bg-cream text-forest-900",
        )}
      >
        FIT
      </span>
    </>
  );

  const classes = cn(
    "inline-flex shrink-0 items-center gap-2",
    tone === "dark" ? "text-forest-800" : "text-cream",
    className,
  );

  if (href === null) {
    return (
      <span className={classes} role="img" aria-label={BRAND.productName}>
        {content}
      </span>
    );
  }
  return (
    <Link href={href} aria-label={`${BRAND.productName} – főoldal`} className={classes}>
      {content}
    </Link>
  );
}
