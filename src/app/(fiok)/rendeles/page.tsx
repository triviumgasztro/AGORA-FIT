import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";
import { OrderFlow } from "@/components/order/OrderFlow";
import { ORDER_DEADLINE_RULE } from "@/lib/ordering/rules";

export const metadata: Metadata = { title: "Rendelés" };

export default function OrderPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Rendelés"
        title="Rendeld meg az étkezéseidet"
        description={`Rendelhetsz egy napra vagy egy egész hétre. ${ORDER_DEADLINE_RULE} Előre fizetett heti rendelésre vagy edzői ajánlással 10% kedvezmény jár – a kettő nem vonható össze.`}
      />
      <OrderFlow />
    </div>
  );
}
