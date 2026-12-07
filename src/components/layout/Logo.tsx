import Image from "next/image";
import Link from "next/link";
import { BRAND } from "@/config/brand";
import { cn } from "@/lib/cn";

type Tone = "dark" | "light";
type Size = "sm" | "md" | "lg";

/** Rendered logo height in px. The original logo includes a tagline, so it needs more height than a plain wordmark. */
const imageHeights: Record<Size, number> = { sm: 40, md: 48, lg: 60 };
const placeholderHeights: Record<Size, number> = { sm: 28, md: 34, lg: 44 };

/**
 * AGORA FIT logo: the original AGORA restaurant logo (from `src/config/brand.ts`)
 * followed by the "FIT" mark. Falls back to a typographic placeholder when no
 * logo file is configured.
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

  const fitMark = (style?: React.CSSProperties) => (
    <span
      aria-hidden
      style={style}
      className={cn(
        "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold leading-none tracking-[0.22em]",
        tone === "dark" ? "bg-forest-800 text-cream" : "bg-cream text-forest-900",
      )}
    >
      FIT
    </span>
  );

  let content: React.ReactNode;
  if (src) {
    const height = imageHeights[size];
    const width = Math.round((height * BRAND.logo.width) / BRAND.logo.height);
    content = (
      <>
        <Image
          src={src}
          alt={BRAND.logo.alt}
          width={width}
          height={height}
          priority
          unoptimized={src.endsWith(".svg")}
          sizes={`${width}px`}
          className="block shrink-0"
          style={{ width, height }}
        />
        {/* Sit the FIT mark on the baseline of the AGORA letters. */}
        {fitMark({ marginBottom: Math.round(height * (1 - BRAND.logo.wordmarkBaseline)) })}
      </>
    );
  } else {
    const height = placeholderHeights[size];
    content = (
      <>
        <span
          className="font-display font-semibold leading-none tracking-[0.14em]"
          style={{ fontSize: Math.round(height * 0.78) }}
        >
          {BRAND.name}
        </span>
        {fitMark()}
      </>
    );
  }

  const classes = cn(
    "inline-flex shrink-0 gap-2",
    src ? "items-end" : "items-center",
    tone === "dark" ? "text-forest-800" : "text-cream",
    className,
  );

  if (href === null) {
    return (
      <span className={classes} role="img" aria-label={`${BRAND.productName} – ${BRAND.logo.alt}`}>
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
