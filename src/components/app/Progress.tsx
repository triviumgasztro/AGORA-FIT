import type { CSSProperties } from "react";
import type { Nutrition } from "@/lib/types";
import { cn } from "@/lib/cn";

const fmt = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 0, useGrouping: "always" });

/** Calorie ring: fills once on mount, quietly. */
export function CalorieRing({ value, target, size = 64 }: { value: number; target: number; size?: number }) {
  const stroke = 4.5;
  const r = (size - stroke) / 2;
  const length = 2 * Math.PI * r;
  const share = target > 0 ? Math.min(1, value / target) : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-sand-200" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          className="stroke-forest-800"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - share)}
          style={
            {
              "--ring-length": `${length}px`,
              animation: "ring-fill 900ms var(--ease-out-soft) 150ms both",
            } as CSSProperties
          }
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="font-display text-[13px] font-bold tabular text-ink">{fmt.format(value)}</span>
        <span className="mt-0.5 text-[9.5px] text-muted">kcal</span>
      </span>
      <span className="sr-only">
        {fmt.format(value)} / {fmt.format(target)} kcal
      </span>
    </div>
  );
}

const MACROS = [
  { key: "protein", label: "Fehérje", color: "bg-macro-protein" },
  { key: "carbs", label: "Szénhidrát", color: "bg-macro-carbs" },
  { key: "fat", label: "Zsír", color: "bg-macro-fat" },
] as const;

/** Three thin macro bars – small, never the centre of attention. */
export function MacroBars({ value, target, className }: { value: Nutrition; target: Nutrition; className?: string }) {
  return (
    <dl className={cn("grid gap-2.5", className)}>
      {MACROS.map((m, i) => {
        const v = value[m.key];
        const t = target[m.key];
        const share = t > 0 ? Math.min(1, v / t) : 0;
        return (
          <div key={m.key}>
            <div className="flex items-baseline justify-between text-[12px]">
              <dt className="text-muted">{m.label}</dt>
              <dd className="tabular text-ink-soft">
                {fmt.format(v)} <span className="text-muted">/ {fmt.format(t)} g</span>
              </dd>
            </div>
            <div className="mt-1 h-[3px] overflow-hidden rounded-full bg-sand-200" aria-hidden>
              <div
                className={cn("h-full origin-left rounded-full", m.color)}
                style={{
                  width: `${share * 100}%`,
                  animation: `bar-fill 900ms var(--ease-out-soft) ${200 + i * 70}ms both`,
                }}
              />
            </div>
          </div>
        );
      })}
    </dl>
  );
}

/** One line of the four values – for meal details. */
export function NutritionRow({ value, className }: { value: Nutrition; className?: string }) {
  const items = [
    [fmt.format(value.kcal), "kcal"],
    [`${fmt.format(value.protein)} g`, "fehérje"],
    [`${fmt.format(value.carbs)} g`, "szénhidrát"],
    [`${fmt.format(value.fat)} g`, "zsír"],
  ];
  return (
    <dl className={cn("grid grid-cols-4 gap-3", className)}>
      {items.map(([v, l]) => (
        <div key={l}>
          <dd className="font-display text-[1.125rem] font-bold tabular text-ink">{v}</dd>
          <dt className="text-[12px] text-muted">{l}</dt>
        </div>
      ))}
    </dl>
  );
}
