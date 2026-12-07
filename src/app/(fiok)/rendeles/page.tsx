import type { Metadata } from "next";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { OrderFlow } from "@/components/order/OrderFlow";

export const metadata: Metadata = { title: "Rendelés" };

export default function OrderPage() {
  return (
    <Screen>
      <ScreenHeader eyebrow="Új rendelés" title="Rendelés" />
      <OrderFlow />
    </Screen>
  );
}
