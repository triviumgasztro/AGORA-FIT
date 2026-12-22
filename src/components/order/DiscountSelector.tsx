"use client";

import { TextField } from "@/components/ui/Field";
import { DISCOUNTS } from "@/data/ordering";
import { PREPAID_WEEKLY_RULE } from "@/data/discounts";
import { ONLINE_PREPAYMENT_AVAILABLE, PREPAID_UNAVAILABLE } from "@/lib/ordering/prepayment";
import type { DiscountId } from "@/lib/types";
import { formatFt } from "@/lib/format";
import { cn } from "@/lib/cn";

/**
 * Single-choice discount picker. A radio group is used deliberately:
 * discounts cannot be combined, so only one can ever be selected.
 */
export function DiscountSelector({
  value,
  onChange,
  trainerCode,
  onTrainerCodeChange,
  trainerCodeError,
  amounts,
  prepaidAvailable = true,
}: {
  value: DiscountId;
  onChange: (id: DiscountId) => void;
  trainerCode: string;
  onTrainerCodeChange: (code: string) => void;
  trainerCodeError?: string;
  /** What each discount would take off this order, HUF. */
  amounts: Partial<Record<DiscountId, number>>;
  /** The prepaid discount needs at least one calendar week with enough ordered days. */
  prepaidAvailable?: boolean;
}) {
  return (
    <fieldset>
      <legend className="sr-only">Kedvezmény kiválasztása</legend>
      <ul className="-mx-4 flex flex-col gap-1">
        {DISCOUNTS.map((d) => {
          const disabled = d.id === "elore_fizetett" && !prepaidAvailable;
          const checked = value === d.id;
          const saving = !disabled ? amounts[d.id] : undefined;
          return (
            <li key={d.id} className={cn("rounded-[1.25rem] transition-colors duration-200", checked && "bg-forest-50")}>
              <label
                className={cn(
                  "flex items-start gap-3.5 rounded-[1.25rem] p-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-forest-700",
                  disabled ? "cursor-not-allowed" : "press cursor-pointer",
                )}
              >
                <input
                  type="radio"
                  name="discount"
                  value={d.id}
                  checked={checked}
                  disabled={disabled}
                  onChange={() => onChange(d.id)}
                  className="sr-only"
                />
                <span
                  aria-hidden
                  className={cn(
                    "mt-0.5 flex size-[22px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors duration-150",
                    checked ? "border-forest-800" : "border-sand-300",
                    disabled && "border-sand-200",
                  )}
                >
                  <span
                    className={cn(
                      "size-[11px] rounded-full bg-forest-800",
                      checked ? "animate-pop" : "scale-0",
                    )}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("type-body block font-medium", disabled ? "text-muted" : "text-ink")}>
                    {d.label}
                    {d.rate > 0 && <span className="text-muted"> · −{Math.round(d.rate * 100)}%</span>}
                  </span>
                  <span className="type-small mt-0.5 block leading-relaxed text-muted">
                    {disabled && !ONLINE_PREPAYMENT_AVAILABLE
                      ? PREPAID_UNAVAILABLE
                      : disabled
                        ? `Azokra a hetekre jár, amelyekben legalább ${PREPAID_WEEKLY_RULE.conditions?.minDaysPerWeek ?? 1} napra rendelsz – ebben a rendelésben nincs ilyen hét.`
                        : d.description}
                  </span>
                </span>
                {saving ? (
                  <span className={cn("type-body shrink-0 font-medium tabular", checked ? "text-brass-ink" : "text-muted")}>−{formatFt(saving)}</span>
                ) : null}
              </label>

              {checked && d.id === "edzoi_ajanlas" && (
                <div className="animate-rise px-4 pb-4 pl-[3.25rem]">
                  <TextField
                    label="Személyi edzői ajánlói kód"
                    value={trainerCode}
                    onChange={(e) => onTrainerCodeChange(e.target.value.toUpperCase())}
                    placeholder="pl. SZABO-D-24"
                    hint="A kódot a rendelés véglegesítésekor ellenőrizzük."
                    error={trainerCodeError}
                  />
                </div>
              )}
              {checked && d.id === "elore_fizetett" && (
                <p className="animate-rise type-small -mt-1 px-4 pb-4 pl-[3.25rem] leading-relaxed text-[#6b5326]">
                  Az előre fizetés a teljes rendelés kifizetését jelenti a véglegesítéskor. Az online fizetés a következő
                  fejlesztési fázisban kerül bekötésre.
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="type-small mt-3 text-muted">
        Egy rendeléshez egy kedvezmény választható, a kedvezmények nem vonhatók össze. A kedvezmény az ételek árára
        vonatkozik.
      </p>
    </fieldset>
  );
}
