import Image from "next/image";
import { MEAL_SLOTS } from "@/data/meal-plan";
import type { MealSlot } from "@/lib/types";
import { cn } from "@/lib/cn";

/**
 * Dish photo. Shows the dish's photo when `src` is set (see
 * src/data/meal-photos.ts); otherwise a quiet, neutral surface – no icons and
 * no generated imagery pretending to be the real dish.
 */
export function MealImage({
  src,
  alt,
  slot,
  className,
  sizes = "(min-width: 1024px) 320px, 100vw",
}: {
  src?: string;
  alt: string;
  slot: MealSlot;
  className?: string;
  sizes?: string;
}) {
  return (
    <div className={cn("relative overflow-hidden bg-[#e9e4da]", className)}>
      {src ? (
        <Image src={src} alt={alt} fill sizes={sizes} className="object-cover" />
      ) : (
        <div aria-hidden className="absolute inset-0 flex items-end p-3">
          <span className="text-[12px] font-medium text-ink-soft/55">
            {MEAL_SLOTS.find((s) => s.id === slot)?.label} · fotó hamarosan
          </span>
        </div>
      )}
    </div>
  );
}
