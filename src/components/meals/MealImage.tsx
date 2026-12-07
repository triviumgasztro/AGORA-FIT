import Image from "next/image";
import { Apple, Cherry, Moon, Sunrise, UtensilsCrossed, type LucideIcon } from "lucide-react";
import type { MealSlot } from "@/lib/types";
import { cn } from "@/lib/cn";

/** Calm, food-neutral tones per meal – a placeholder that does not pretend to be a dish. */
const PLACEHOLDER: Record<MealSlot, { bg: string; fg: string; icon: LucideIcon }> = {
  reggeli: { bg: "bg-[#ebe3d4]", fg: "text-[#9a8562]", icon: Sunrise },
  tizorai: { bg: "bg-[#e6e8dc]", fg: "text-[#7f8a63]", icon: Apple },
  ebed: { bg: "bg-[#dfe6e0]", fg: "text-[#5f7d70]", icon: UtensilsCrossed },
  uzsonna: { bg: "bg-[#efe2dc]", fg: "text-[#a8786a]", icon: Cherry },
  vacsora: { bg: "bg-[#dfe1e3]", fg: "text-[#6c7680]", icon: Moon },
};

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
  const Icon = p.icon;
  return (
    <div className={cn("relative overflow-hidden", !src && p.bg, className)}>
      {src ? (
        <Image src={src} alt={alt} fill sizes={sizes} priority={priority} className="object-cover" />
      ) : (
        <div aria-hidden className={cn("absolute inset-0 flex flex-col items-center justify-center gap-2", p.fg)}>
          <Icon className="size-[clamp(18px,22%,44px)] opacity-70" strokeWidth={1.25} />
          {caption && <span className="text-[11px] font-medium tracking-wide opacity-80">Fotó hamarosan</span>}
        </div>
      )}
    </div>
  );
}
