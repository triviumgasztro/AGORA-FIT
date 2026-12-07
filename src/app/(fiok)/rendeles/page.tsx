import { Screen } from "@/components/app/Screen";
import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";
import { OrderFlow } from "@/components/order/OrderFlow";

export const metadata: Metadata = { title: "Új rendelés" };

export default function OrderPage() {
  return (
    <Screen className="flex flex-col gap-5">
      <PageHeader
        title="Új rendelés"
        description="Válaszd ki a napokat és az étkezéseket, majd az átvételt és a kedvezményt. Minden napra 2 nappal előtte, 23:59-ig rendelhetsz."
      />
      <OrderFlow />
    </Screen>
  );
}
