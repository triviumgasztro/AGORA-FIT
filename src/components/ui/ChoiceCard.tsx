import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Selectable card used for radio groups (single choice) and checkbox groups.
 * Renders a native input so keyboard and screen-reader behaviour is correct.
 */
export function ChoiceCard({
  type = "radio",
  name,
  value,
  checked,
  onChange,
  title,
  description,
  meta,
  icon,
  disabled,
  className,
}: {
  type?: "radio" | "checkbox";
  name: string;
  value: string;
  checked: boolean;
  onChange: (value: string) => void;
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "group relative flex cursor-pointer gap-3.5 rounded-2xl border bg-white p-4 transition-all",
        checked
          ? "border-forest-800 shadow-[0_0_0_1px_var(--color-forest-800)]"
          : "border-sand-200 hover:border-sand-300",
        disabled && "cursor-not-allowed opacity-50",
        className,
      )}
    >
      <input
        type={type}
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={() => onChange(value)}
        className="peer sr-only"
      />
      {icon && (
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl transition-colors",
            checked ? "bg-forest-800 text-cream" : "bg-sand-100 text-forest-800",
          )}
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex flex-col gap-0.5 min-[400px]:flex-row min-[400px]:items-start min-[400px]:justify-between min-[400px]:gap-3">
          <span className="text-[15px] font-semibold text-ink">{title}</span>
          {meta && <span className="shrink-0 text-sm font-semibold text-forest-800 tabular">{meta}</span>}
        </span>
        {description && <span className="mt-1 block text-[13px] leading-relaxed text-muted">{description}</span>}
      </span>
      <span
        aria-hidden
        className={cn(
          "absolute -right-2 -top-2 flex size-5 items-center justify-center rounded-full bg-forest-800 text-cream transition-opacity",
          checked ? "opacity-100" : "opacity-0",
        )}
      >
        <Check className="size-3" strokeWidth={3} />
      </span>
      <span className="pointer-events-none absolute inset-0 rounded-2xl peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-forest-700" />
    </label>
  );
}
