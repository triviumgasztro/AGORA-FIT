import type { Nutrition } from "@/lib/types";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/cn";

export const MACROS = [
  { key: "protein", label: "Fehérje", short: "F", color: "var(--color-macro-protein)" },
  { key: "carbs", label: "Szénhidrát", short: "Sz", color: "var(--color-macro-carbs)" },
  { key: "fat", label: "Zsír", short: "Zs", color: "var(--color-macro-fat)" },
] as const;

/** Compact line: 486 kcal · Fehérje 21 g · Szénhidrát 62 g · Zsír 14 g */
export function NutritionInline({ value, className }: { value: Nutrition; className?: string }) {
  return (
    <dl className={cn("flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-ink-soft", className)}>
      <div className="flex items-baseline gap-1">
        <dt className="sr-only">Energia</dt>
        <dd className="font-semibold text-ink tabular">{formatNumber(value.kcal)}</dd>
        <span className="text-muted">kcal</span>
      </div>
      {MACROS.map((m) => (
        <div key={m.key} className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: m.color }} />
          <dt className="text-muted">{m.label}</dt>
          <dd className="font-semibold text-ink tabular">{formatNumber(value[m.key])} g</dd>
        </div>
      ))}
    </dl>
  );
}

/** A 2×2 / 4-up grid of nutrition values – used on meal cards. */
export function NutritionGrid({ value, className }: { value: Nutrition; className?: string }) {
  const cells = [
    { label: "Energia", value: formatNumber(value.kcal), unit: "kcal", color: undefined },
    ...MACROS.map((m) => ({ label: m.label, value: formatNumber(value[m.key]), unit: "g", color: m.color })),
  ];
  return (
    <dl className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-sand-200 bg-sand-200 sm:grid-cols-4", className)}>
      {cells.map((c) => (
        <div key={c.label} className="bg-cream px-2 py-2.5 text-center sm:px-3">
          <dt className="flex items-center justify-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted">
            {c.color && <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: c.color }} />}
            <span className="truncate">{c.label}</span>
          </dt>
          <dd className="mt-1 text-[15px] font-semibold text-ink tabular">
            {c.value}
            <span className="ml-0.5 text-[11px] font-medium text-muted">{c.unit}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Daily total vs the trainer's daily target, one thin bar per measure. */
export function NutritionProgress({
  value,
  target,
  className,
}: {
  value: Nutrition;
  target: Nutrition;
  className?: string;
}) {
  const rows = [
    { key: "kcal" as const, label: "Energia", unit: "kcal", color: "var(--color-forest-800)" },
    ...MACROS.map((m) => ({ key: m.key, label: m.label, unit: "g", color: m.color })),
  ];
  return (
    <dl className={cn("flex flex-col gap-4", className)}>
      {rows.map((r) => {
        const pct = target[r.key] > 0 ? (value[r.key] / target[r.key]) * 100 : 0;
        return (
          <div key={r.key}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <dt className="flex items-center gap-2 font-medium text-ink-soft">
                <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: r.color }} />
                {r.label}
              </dt>
              <dd className="tabular text-muted">
                <span className="font-semibold text-ink">{formatNumber(value[r.key])}</span> /{" "}
                {formatNumber(target[r.key])} {r.unit}
              </dd>
            </div>
            <div
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-sand-200"
              role="meter"
              aria-label={`${r.label}: a napi cél ${Math.round(pct)}%-a`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, Math.round(pct))}
            >
              <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, backgroundColor: r.color }} />
            </div>
          </div>
        );
      })}
    </dl>
  );
}
