import type { Nutrition } from "@/lib/types";
import { cn } from "@/lib/cn";

const fmt = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 0, useGrouping: "always" });

const MACROS = [
  { key: "protein", label: "Fehérje", color: "bg-macro-protein" },
  { key: "carbs", label: "Szénhidrát", color: "bg-macro-carbs" },
  { key: "fat", label: "Zsír", color: "bg-macro-fat" },
] as const;

/** Three thin macro bars side by side – small, never the centre of attention. */
export function MacroBars({ value, target, className }: { value: Nutrition; target: Nutrition; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-3 gap-4", className)}>
      {MACROS.map((m, i) => {
        const v = value[m.key];
        const t = target[m.key];
        const share = t > 0 ? Math.min(1, v / t) : 0;
        return (
          <div key={m.key} className="min-w-0">
            <dt className="type-small text-muted">{m.label}</dt>
            <dd className="mt-0.5 tabular">
              <span className="type-body font-medium text-ink">{fmt.format(v)}</span>{" "}
              <span className="type-small text-muted">/ {fmt.format(t)} g</span>
            </dd>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-sand-100" aria-hidden>
              <div
                className={cn("h-full origin-left rounded-full", m.color)}
                style={{
                  width: `${share * 100}%`,
                  animation: `bar-fill 700ms var(--ease-out-soft) ${250 + i * 70}ms both`,
                }}
              />
            </div>
          </div>
        );
      })}
    </dl>
  );
}
