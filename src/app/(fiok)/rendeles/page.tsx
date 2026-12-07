import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";
import { OrderFlow } from "@/components/order/OrderFlow";
import { ORDER_DEADLINE_TEXT } from "@/data/customer";

export const metadata: Metadata = { title: "Heti rendelés" };

export default function OrderPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Heti rendelés"
        title="Rendeld meg a következő heted"
        description={`Rendelési határidő: ${ORDER_DEADLINE_TEXT} a következő hétre. Előre fizetett heti rendelés vagy edzői ajánlás esetén 10% kedvezmény jár – a kettő nem vonható össze.`}
      />
      <OrderFlow />
    </div>
  );
}
