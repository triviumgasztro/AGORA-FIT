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
  visszateritve: "Visszatérítve",
};

/** A small, quiet status label: a coloured dot and a word, no box. */
export function OrderStatusLabel({ status, className }: { status: OrderStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[12.5px] font-medium", status === "folyamatban" ? "text-forest-800" : "text-muted", className)}>
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          status === "folyamatban" ? "bg-forest-700" : status === "teljesitve" ? "bg-sand-300" : "border border-sand-300",
        )}
      />
      {ORDER_STATUS[status]}
    </span>
  );
}

export function PaymentStatusLabel({ status, className }: { status: PaymentStatus; className?: string }) {
  return (
    <span className={cn("text-[12.5px] font-medium", status === "fizetesre_var" ? "text-brass" : "text-muted", className)}>
      {PAYMENT_STATUS[status]}
    </span>
  );
}

/** "december 7. – december 13." for a weekly order, "december 5." for a daily one. */
export function orderPeriod(o: PastOrder) {
  return o.type === "heti" ? formatDateRange(o.from, o.to) : formatDateShort(o.from);
}
