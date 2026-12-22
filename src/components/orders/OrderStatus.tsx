import type { OrderStatus, PastOrder, PaymentStatus } from "@/data/customer";
import { formatDateRange, formatDateShort } from "@/lib/format";
import { cn } from "@/lib/cn";

export const ORDER_STATUS: Record<OrderStatus, string> = {
  folyamatban: "Folyamatban",
  teljesitve: "Teljesítve",
  lemondva: "Lemondva",
};

export const PAYMENT_STATUS: Record<PaymentStatus, string> = {
  fizetve: "Fizetve",
  fizetesre_var: "Fizetésre vár",
  visszateritesre_var: "Visszatérítésre vár",
  visszateritve: "Visszatérítve",
};

/**
 * What the customer sees. The sample data only knows "folyamatban / teljesítve / lemondva";
 * the per-delivery "Elkészült" state arrives with the database.
 */
export type DisplayStatus = "feldolgozas" | "elkeszult" | "kiszallitva" | "lemondva";

export const DISPLAY_STATUS: Record<DisplayStatus, string> = {
  feldolgozas: "Feldolgozás alatt",
  elkeszult: "Elkészült",
  kiszallitva: "Kiszállítva",
  lemondva: "Lemondva",
};

export const displayStatus = (status: OrderStatus): DisplayStatus =>
  status === "folyamatban" ? "feldolgozas" : status === "teljesitve" ? "kiszallitva" : "lemondva";

const PILL: Record<DisplayStatus, string> = {
  feldolgozas: "bg-brass-light text-[#7a5a24]",
  elkeszult: "bg-[#e6eef6] text-[#3e5a78]",
  kiszallitva: "bg-forest-100 text-forest-800",
  lemondva: "bg-[#ece9e4] text-muted",
};

/** A coloured status pill: brass – processing, muted blue – ready, green – delivered, grey – cancelled. */
export function StatusPill({ status, className }: { status: DisplayStatus; className?: string }) {
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium", PILL[status], className)}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {DISPLAY_STATUS[status]}
    </span>
  );
}

export function OrderStatusLabel({ status, className }: { status: OrderStatus; className?: string }) {
  return <StatusPill status={displayStatus(status)} className={className} />;
}

export function PaymentStatusLabel({ status, className }: { status: PaymentStatus; className?: string }) {
  return (
    <span className={cn("text-[12px] font-medium", status === "fizetesre_var" || status === "visszateritesre_var" ? "text-brass-ink" : "text-muted", className)}>
      {PAYMENT_STATUS[status]}
    </span>
  );
}

const monthShort = new Intl.DateTimeFormat("hu-HU", { month: "short", timeZone: "Europe/Budapest" });
const short = (iso: string) => `${monthShort.format(new Date(`${iso}T12:00:00Z`))} ${Number(iso.slice(8))}.`;

/**
 * "december 7. – december 13." for a weekly order, "december 5." for a daily one;
 * compact: "dec. 7–13.", "nov. 30. – dec. 6.".
 */
export function orderPeriod(o: PastOrder, compact = false) {
  if (!compact) return o.type === "heti" ? formatDateRange(o.from, o.to) : formatDateShort(o.from);
  if (o.from === o.to) return short(o.from);
  return o.from.slice(0, 7) === o.to.slice(0, 7)
    ? `${short(o.from).slice(0, -1)}–${Number(o.to.slice(8))}.`
    : `${short(o.from)} – ${short(o.to)}`;
}
