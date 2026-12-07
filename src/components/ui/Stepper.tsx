import { Check } from "lucide-react";
import { cn } from "@/lib/cn";

export function Stepper({
  steps,
  current,
  onSelect,
}: {
  steps: string[];
  current: number;
  onSelect?: (index: number) => void;
}) {
  return (
    <ol aria-label="A rendelés lépései" className="flex items-center gap-2 overflow-x-auto pb-1 sm:gap-3">
      {steps.map((step, i) => {
        const done = i < current;
        const active = i === current;
        const clickable = onSelect && i < current;
        return (
          <li key={step} className="flex shrink-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              disabled={!clickable}
              onClick={() => clickable && onSelect(i)}
              aria-current={active ? "step" : undefined}
              className={cn(
                "relative flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-1.5 sm:pr-3.5 text-[13px] font-semibold transition-colors",
                active && "bg-forest-800 pr-3.5 text-cream",
                done && "bg-forest-50 text-forest-800 hover:bg-forest-100",
                !active && !done && "text-muted",
                !clickable && "cursor-default",
              )}
            >
              <span
                className={cn(
                  "flex size-6 items-center justify-center rounded-full text-xs tabular",
                  active && "bg-cream text-forest-900",
                  done && "bg-forest-800 text-cream",
                  !active && !done && "border border-sand-300",
                )}
              >
                {done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
              </span>
              <span className={cn(!active && "sr-only sm:not-sr-only")}>{step}</span>
            </button>
            {i < steps.length - 1 && <span aria-hidden className="h-px w-5 bg-sand-300 sm:w-8" />}
          </li>
        );
      })}
    </ol>
  );
}
