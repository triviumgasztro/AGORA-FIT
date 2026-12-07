"use client";

import { BadgePercent, CreditCard, UserCheck } from "lucide-react";
import { ChoiceCard } from "@/components/ui/ChoiceCard";
import { TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { DISCOUNTS } from "@/data/ordering";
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
  mealsSubtotal,
  prepaidAvailable = true,
}: {
  value: DiscountId;
  onChange: (id: DiscountId) => void;
  trainerCode: string;
  onTrainerCodeChange: (code: string) => void;
  trainerCodeError?: string;
  mealsSubtotal: number;
  /** The prepaid discount is only offered for weekly orders. */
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
              description={disabled ? "Csak heti rendelésnél választható." : d.description}
              meta={d.rate && !disabled ? `−${formatFt(mealsSubtotal * d.rate)}` : undefined}
            />
          );
        })}
      </div>

      {value === "edzoi_ajanlas" && (
        <div className="rounded-2xl border border-sand-200 bg-paper p-5">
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
          Az előre fizetés a teljes heti rendelés kifizetését jelenti a véglegesítéskor. Az online fizetés a következő
          fejlesztési fázisban kerül bekötésre.
        </Notice>
      )}
    </fieldset>
  );
}
