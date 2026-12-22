import Image from "next/image";
import type { CSSProperties } from "react";
import type { MealSlot } from "@/lib/types";
import { cn } from "@/lib/cn";

/**
 * Placeholder tones per meal: a linen background and the soft colours of a
 * plate seen from above. Deliberately abstract – it marks where AGORA's own
 * photo goes and does not pretend to be the dish.
 */
const PLACEHOLDER: Record<MealSlot, { bg: string; a: string; b: string; c: string }> = {
  reggeli: { bg: "#e9dfcd", a: "#dcc497", b: "#b98d5a", c: "#efe2c4" },
  tizorai: { bg: "#e8e6dc", a: "#efe6d2", b: "#d9a27a", c: "#f6f1e6" },
  ebed: { bg: "#e2e4d8", a: "#cfa46c", b: "#7e9a5c", c: "#e8d6b2" },
  uzsonna: { bg: "#efe3dc", a: "#f3e7df", b: "#d88a86", c: "#f8f3ee" },
  vacsora: { bg: "#e3e1dd", a: "#dd9a70", b: "#86a061", c: "#ecc79a" },
};

/** The meal's main placeholder tone – small colour marks (e.g. the order review) use it. */
export const mealTone = (slot: MealSlot) => PLACEHOLDER[slot].b;

/**
 * Dish photo. Shows AGORA's own photo when one is set (src/data/meal-photos.ts);
 * otherwise a quiet tonal placeholder with a thin meal icon – no stock or
 * generated imagery pretending to be the real dish.
 */
export function MealImage({
  src,
  alt,
  slot,
  className,
  sizes = "(min-width: 1024px) 480px, 100vw",
  priority,
  caption = false,
}: {
  src?: string;
  alt: string;
  slot: MealSlot;
  className?: string;
  sizes?: string;
  priority?: boolean;
  /** Large placeholders: a small "photo coming" note. */
  caption?: boolean;
}) {
  const p = PLACEHOLDER[slot];
  return (
    <div
      className={cn("relative overflow-hidden", !src && "meal-placeholder", className)}
      style={src ? undefined : ({ "--ph-bg": p.bg, "--ph-a": p.a, "--ph-b": p.b, "--ph-c": p.c } as CSSProperties)}
    >
      {src ? (
        <Image src={src} alt={alt} fill sizes={sizes} priority={priority} className="object-cover" />
      ) : (
        <>
          <span aria-hidden className="meal-plate" />
          {caption && (
            <span aria-hidden className="absolute bottom-3 left-3 rounded-full bg-paper/85 px-2 py-1 text-[11px] font-medium uppercase tracking-[0.08em] text-ink/75 backdrop-blur-sm">
              AGORA fotó hamarosan
            </span>
          )}
        </>
      )}
    </div>
  );
}
