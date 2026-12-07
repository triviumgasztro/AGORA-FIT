import { Clock } from "lucide-react";
import { cn } from "@/lib/cn";

export function TimeSlotPicker({
  name,
  label,
  slots,
  value,
  onChange,
}: {
  name: string;
  label: string;
  slots: { id: string; label: string; period: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      {slots.map((slot) => {
        const checked = slot.id === value;
        return (
          <label
            key={slot.id}
            className={cn(
              "flex cursor-pointer flex-col rounded-xl border px-3.5 py-3 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-forest-700",
              checked ? "border-forest-800 bg-forest-800 text-cream" : "border-sand-200 bg-white hover:border-sand-300",
            )}
          >
            <input
              type="radio"
              name={name}
              value={slot.id}
              checked={checked}
              onChange={() => onChange(slot.id)}
              className="sr-only"
            />
            <span className={cn("flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em]", checked ? "text-cream/70" : "text-muted")}>
              <Clock className="size-3" strokeWidth={2} aria-hidden />
              {slot.period}
            </span>
            <span className="mt-1 text-[15px] font-semibold tabular">{slot.label}</span>
          </label>
        );
      })}
    </div>
  );
}
