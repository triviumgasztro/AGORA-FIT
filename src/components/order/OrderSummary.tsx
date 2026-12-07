import type { ReactNode } from "react";
import { PACKAGING_OPTIONS } from "@/data/ordering";
import type { FulfilmentMode, PackagingId } from "@/lib/types";
import type { OrderQuote } from "@/lib/pricing";
import type { AppliedDiscount } from "@/lib/ordering/discounts";
import { MIN_ORDER_VALUE } from "@/lib/ordering/rules";
import { formatFt } from "@/lib/format";
import { cn } from "@/lib/cn";

function Row({ label, value, muted, accent }: { label: ReactNode; value: string; muted?: boolean; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <dt className={cn(muted ? "text-muted" : "text-ink-soft")}>{label}</dt>
      <dd className={cn("shrink-0 font-semibold tabular", accent ? "text-forest-700" : "text-ink")}>{value}</dd>
    </div>
  );
}

/** "Előre fizetett heti rendelés (−10%, 3 hétből 2-re)" style label for an applied discount. */
export function discountLabel(d: AppliedDiscount, mealsSubtotal: number): string {
  const size = d.kind === "szazalek" ? `−${Math.round(d.value * 100)}%` : `−${formatFt(d.value)}`;
  return `${d.label} (${size}${d.base < mealsSubtotal ? ", a jogosult étkezésekre" : ""})`;
}

export function OrderSummary({
  quote,
  weekLabel,
  mode,
  packaging,
  footer,
}: {
  quote: OrderQuote;
  weekLabel: string;
  mode: FulfilmentMode;
  packaging: PackagingId;
  footer?: ReactNode;
}) {
  const progress = Math.min(1, quote.mealsSubtotal / MIN_ORDER_VALUE);
  const packagingInfo = PACKAGING_OPTIONS.find((p) => p.id === packaging);

  return (
    <div className="rounded-[var(--radius-photo)] bg-white p-6 shadow-[0_1px_2px_rgb(16_22_20/0.04),0_12px_32px_-18px_rgb(16_22_20/0.18)]">
      <p className="eyebrow">Összesítő · {quote.mealCount} adag</p>
      <p className="mt-1 font-display text-[1.0625rem] font-bold text-ink">{weekLabel}</p>

      <dl className="mt-5 border-t border-sand-200 pt-3">
        <Row label={`Ételek (${quote.mealCount} adag)`} value={formatFt(quote.mealsSubtotal)} />
        {quote.packagingTotal > 0 && (
          <Row label={packagingInfo?.label ?? "Csomagolás"} value={formatFt(quote.packagingTotal)} />
        )}
        <Row
          label={mode === "kiszallitas" ? `Kiszállítás (${quote.dropCount} alkalom)` : `Személyes átvétel (${quote.dropCount} alkalom)`}
          value={quote.deliveryTotal ? formatFt(quote.deliveryTotal) : "Ingyenes"}
        />
        {quote.discounts.map((d) => (
          <Row key={d.ruleId} label={discountLabel(d, quote.mealsSubtotal)} value={`−${formatFt(d.amount)}`} accent />
        ))}
      </dl>

      {quote.minimumShortfall > 0 && (
        <div className="mt-3 rounded-[var(--radius-control)] bg-brass-light px-3.5 py-3 text-[13px] text-[#5f4718]" role="status">
          <p>
            Minimális rendelési érték: <strong className="font-semibold">{formatFt(MIN_ORDER_VALUE)}</strong>. Még{" "}
            <strong className="font-semibold tabular">{formatFt(quote.minimumShortfall)}</strong> hiányzik.
          </p>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-brass/20" aria-hidden>
            <div className="h-full bg-brass" style={{ width: `${progress * 100}%` }} />
          </div>
        </div>
      )}

      <div className="mt-3 flex items-baseline justify-between gap-4 border-t border-sand-200 pt-4">
        <span className="text-sm font-semibold text-ink">Fizetendő (becsült)</span>
        <span key={quote.total} className="animate-fade whitespace-nowrap font-display text-2xl font-bold leading-none text-forest-800 tabular">{formatFt(quote.total)}</span>
      </div>
      <p className="mt-2 text-[12px] text-muted">Bruttó árak. A végleges összeget a rendelés véglegesítésekor számoljuk ki.</p>

      {footer && <div className="mt-5">{footer}</div>}
    </div>
  );
}
