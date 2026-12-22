"use client";

import { TextField } from "@/components/ui/Field";
import { formatFt } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { DiscountChoice } from "@/server/dal/orders";

export interface DiscountOption {
  id: DiscountChoice;
  label: string;
  description: string;
  /** What it would take off this order, HUF (known only for the discounts that need no code). */
  saving?: number;
  disabled?: string | null;
  /** The discount needs a code (referral or coupon). */
  code?: { label: string; placeholder: string };
  note?: string;
}

/**
 * One discount per order (D6: discounts cannot be combined), so a radio group. The codes are checked on
 * the server only – the browser never learns which codes exist.
 */
export function LiveDiscountSelector({
  options,
  value,
  onChange,
  code,
  onCodeChange,
  codeError,
}: {
  options: DiscountOption[];
  value: DiscountChoice;
  onChange: (id: DiscountChoice) => void;
  code: string;
  onCodeChange: (code: string) => void;
  codeError?: string;
}) {
  return (
    <fieldset>
      <legend className="sr-only">Kedvezmény kiválasztása</legend>
      <ul className="-mx-4 flex flex-col gap-1">
        {options.map((d) => {
          const checked = value === d.id;
          const disabled = !!d.disabled;
          return (
            <li key={d.id} className={cn("rounded-[1.25rem] transition-colors duration-200", checked && "bg-forest-50")}>
              <label
                className={cn(
                  "flex items-start gap-3.5 rounded-[1.25rem] p-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-forest-700",
                  disabled ? "cursor-not-allowed" : "press cursor-pointer",
                )}
              >
                <input type="radio" name="discount" value={d.id} checked={checked} disabled={disabled} onChange={() => onChange(d.id)} className="sr-only" />
                <span
                  aria-hidden
                  className={cn(
                    "mt-0.5 flex size-[22px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors duration-150",
                    checked ? "border-forest-800" : "border-sand-300",
                    disabled && "border-sand-200",
                  )}
                >
                  <span className={cn("size-[11px] rounded-full bg-forest-800", checked ? "animate-pop" : "scale-0")} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("type-body block font-medium", disabled ? "text-muted" : "text-ink")}>{d.label}</span>
                  <span className="type-small mt-0.5 block leading-relaxed text-muted">{d.disabled ?? d.description}</span>
                </span>
                {!disabled && d.saving ? (
                  <span className={cn("type-body shrink-0 font-medium tabular", checked ? "text-brass-ink" : "text-muted")}>−{formatFt(d.saving)}</span>
                ) : null}
              </label>
              {checked && d.code && (
                <div className="animate-rise px-4 pb-4 pl-[3.25rem]">
                  <TextField
                    label={d.code.label}
                    value={code}
                    onChange={(e) => onCodeChange(e.target.value.toUpperCase())}
                    placeholder={d.code.placeholder}
                    hint="A kódot a szerver ellenőrzi, mielőtt az áttekintésre lépsz."
                    error={codeError}
                    autoComplete="off"
                    maxLength={40}
                  />
                </div>
              )}
              {checked && d.note && <p className="animate-rise type-small -mt-1 px-4 pb-4 pl-[3.25rem] leading-relaxed text-[#6b5326]">{d.note}</p>}
            </li>
          );
        })}
      </ul>
      <p className="type-small mt-3 text-muted">
        Egy rendeléshez egy kedvezmény választható, a kedvezmények nem vonhatók össze. A kedvezmény az ételek árára vonatkozik.
      </p>
    </fieldset>
  );
}
