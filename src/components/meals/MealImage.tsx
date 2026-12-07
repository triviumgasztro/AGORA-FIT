import Image from "next/image";
import { Apple, Coffee, Grape, Soup, UtensilsCrossed, type LucideIcon } from "lucide-react";
import type { MealSlot } from "@/lib/types";
import { cn } from "@/lib/cn";

const slotIcons: Record<MealSlot, LucideIcon> = {
  reggeli: Coffee,
  tizorai: Apple,
  ebed: UtensilsCrossed,
  uzsonna: Grape,
  vacsora: Soup,
};

/**
 * Dish photo. Shows the restaurant's real photo when `src` is set
 * (e.g. /images/meals/<meal>.jpg); otherwise a quiet, branded placeholder –
 * we deliberately do not use stock or generated food imagery.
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
  const Icon = slotIcons[slot];
  return (
    <div className={cn("relative overflow-hidden bg-sand-100", className)}>
      {src ? (
        <Image src={src} alt={alt} fill sizes={sizes} className="object-cover" />
      ) : (
        <div
          aria-hidden
          className="absolute inset-0 flex items-center justify-center"
          style={{
            backgroundImage:
              "radial-gradient(circle at 50% 50%, rgba(26,73,63,0.07) 0 34%, transparent 34.5%), repeating-linear-gradient(135deg, rgba(26,73,63,0.045) 0 1px, transparent 1px 9px)",
          }}
        >
          <Icon className="size-7 text-forest-800/45" strokeWidth={1.25} />
        </div>
      )}
    </div>
  );
}
