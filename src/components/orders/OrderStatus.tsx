import { Badge } from "@/components/ui/Badge";
import type { OrderStatus, PaymentStatus } from "@/data/customer";

const ORDER: Record<OrderStatus, { label: string; tone: "forest" | "neutral" | "outline" }> = {
  folyamatban: { label: "Folyamatban", tone: "forest" },
  teljesitve: { label: "Teljesítve", tone: "neutral" },
  lemondva: { label: "Lemondva", tone: "outline" },
};

const PAYMENT: Record<PaymentStatus, { label: string; tone: "forest" | "brass" | "outline" }> = {
  fizetve: { label: "Fizetve", tone: "forest" },
  fizetesre_var: { label: "Fizetésre vár", tone: "brass" },
  visszateritve: { label: "Visszatérítve", tone: "outline" },
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge tone={ORDER[status].tone}>{ORDER[status].label}</Badge>;
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return <Badge tone={PAYMENT[status].tone}>{PAYMENT[status].label}</Badge>;
}
