"use client";

import { Check } from "lucide-react";
import { Sheet } from "@/components/app/Sheet";
import { Button } from "@/components/ui/Button";
import { MealImage } from "@/components/meals/MealImage";
import { MEAL_SLOTS, dayLabel } from "@/data/meal-plan";
import { buildOrderLines } from "@/lib/pricing";
import { dayKeyOf } from "@/lib/ordering/calendar";
import { formatDateShort, formatFt } from "@/lib/format";
import type { MealSlot } from "@/lib/types";
import { cn } from "@/lib/cn";

/**
 * One chosen day: its five prescribed meals with photo and price, each one
 * switchable. Foods and quantities stay exactly as the diet prescribes.
 */
export function DaySheet({
  date,
  chosen,
  deadline,
  onToggle,
  onRemove,
  onClose,
}: {
  date: string | null;
  chosen: MealSlot[];
  deadline: string;
  onToggle: (slot: MealSlot) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const lines = date ? buildOrderLines(MEAL_SLOTS.map((s) => ({ date, slot: s.id }))) : [];
  const kept = lines.filter((l) => chosen.includes(l.slot));
  const subtotal = kept.reduce((sum, l) => sum + l.lineTotal, 0);

  return (
    <Sheet
      open={date !== null}
      onClose={onClose}
      title={date ? `${dayLabel(dayKeyOf(date))}, ${formatDateShort(date)}` : ""}
      description={deadline ? `Rendelhető eddig: ${deadline}` : undefined}
      footer={
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[13px] text-muted">{kept.length} / 5 étkezés</p>
            <p className="font-display text-[1.0625rem] font-bold text-ink tabular">{formatFt(subtotal)}</p>
          </div>
          <Button onClick={onClose} className="min-w-28">
            Kész
          </Button>
        </div>
      }
    >
      <fieldset>
        <legend className="sr-only">Étkezések ezen a napon</legend>
        <ul>
          {lines.map((line) => {
            const on = chosen.includes(line.slot);
            const time = MEAL_SLOTS.find((s) => s.id === line.slot)?.time;
            return (
              <li key={line.slot} className="border-b border-sand-200 last:border-0">
                <label className="press flex cursor-pointer items-center gap-3.5 py-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-forest-700">
                  <input
                    type="checkbox"
                    name="meal"
                    value={line.slot}
                    checked={on}
                    onChange={() => onToggle(line.slot)}
                    className="sr-only"
                  />
                  <MealImage
                    src={line.meal?.image}
                    alt=""
                    slot={line.slot}
                    sizes="56px"
                    className={cn("size-14 shrink-0 rounded-xl transition-opacity duration-150", !on && "opacity-45")}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] text-muted">
                      {time} · {MEAL_SLOTS.find((s) => s.id === line.slot)?.label}
                    </span>
                    <span
                      className={cn(
                        "mt-0.5 block text-[14.5px] font-medium leading-snug transition-colors duration-150",
                        on ? "text-ink" : "text-muted line-through decoration-sand-300",
                      )}
                    >
                      {line.meal?.name ?? "Nincs előírt étkezés"}
                    </span>
                    <span className="mt-0.5 block text-[13px] text-ink-soft tabular">{formatFt(line.unitPrice)}</span>
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-full border transition-colors duration-150",
                      on ? "border-forest-800 bg-forest-800 text-cream" : "border-sand-300 bg-transparent text-transparent",
                    )}
                  >
                    <Check className="size-4" strokeWidth={2.25} />
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      <p className="mt-4 text-[13px] text-muted">
        Az ételeket és a mennyiségeket az edződ étrendje adja, ezeken nem lehet változtatni – csak azt, mely étkezéseket
        kéred.
      </p>
      <button
        type="button"
        onClick={onRemove}
        className="press mt-5 text-[14px] font-medium text-danger hover:underline"
      >
        Nap eltávolítása a rendelésből
      </button>
    </Sheet>
  );
}
