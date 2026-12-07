"use client";

import { BadgePercent, CreditCard, UserCheck } from "lucide-react";
import { ChoiceCard } from "@/components/ui/ChoiceCard";
import { TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { DISCOUNTS } from "@/data/ordering";
import { PREPAID_WEEKLY_RULE } from "@/data/discounts";
import type { DiscountId } from "@/lib/types";
import { formatFt } from "@/lib/format";

const icons = {
  nincs: <BadgePercent className="size-5" strokeWidth={1.5} />,
  elore_fizetett: <CreditCard className="size-5" strokeWidth={1.5} />,
  edzoi_ajanlas: <UserCheck className="size-5" strokeWidth={1.5} />,
};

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
    <fieldset className="flex flex-col gap-4">
      <legend className="sr-only">Kedvezmény kiválasztása</legend>
      <Notice tone="info">
        Egy rendeléshez <strong className="font-semibold">egy kedvezmény</strong> választható – a kedvezmények nem
        vonhatók össze. A kedvezmény az ételek árára vonatkozik.
      </Notice>

      <div className="flex flex-col gap-3">
        {DISCOUNTS.map((d) => {
          const disabled = d.id === "elore_fizetett" && !prepaidAvailable;
          return (
            <ChoiceCard
              key={d.id}
              name="discount"
              value={d.id}
              checked={value === d.id}
              disabled={disabled}
              onChange={() => onChange(d.id)}
              icon={icons[d.id]}
              title={d.rate ? `${d.label} · −${Math.round(d.rate * 100)}%` : d.label}
              description={
                disabled
                  ? `Azokra a hetekre jár, amelyekben legalább ${PREPAID_WEEKLY_RULE.conditions?.minDaysPerWeek ?? 1} napra rendelsz – ebben a kosárban nincs ilyen hét.`
                  : d.description
              }
              meta={!disabled && amounts[d.id] ? `−${formatFt(amounts[d.id]!)}` : undefined}
            />
          );
        })}
      </div>

      {value === "edzoi_ajanlas" && (
        <div className="rounded-lg border border-sand-200 bg-paper p-5">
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

      {value === "elore_fizetett" && (
        <Notice tone="warning">
          Az előre fizetés a teljes rendelés kifizetését jelenti a véglegesítéskor. Az online fizetés a következő
          fejlesztési fázisban kerül bekötésre.
        </Notice>
      )}
    </fieldset>
  );
}
