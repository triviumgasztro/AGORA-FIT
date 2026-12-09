import type { Metadata } from "next";
import { connection } from "next/server";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { OrderFlow } from "@/components/order/OrderFlow";
import { LiveOrderFlow } from "@/components/order/live/LiveOrderFlow";
import { liveCustomer } from "@/server/auth/session";
import { getOrderContext } from "@/server/dal/orders";

export const metadata: Metadata = { title: "Rendelés" };

export default async function OrderPage() {
  const live = await liveCustomer();
  if (live) {
    // Per request: the ordering window, the guest's diet, the menu and the prices are read now.
    await connection();
    const ctx = await getOrderContext(live.db, live.user);
    return (
      <Screen>
        <ScreenHeader eyebrow={ctx.diet ? "Új rendelés · étrend és étlap" : "Új rendelés · étlap"} title="Rendelés" />
        <LiveOrderFlow ctx={ctx} />
      </Screen>
    );
  }
  return (
    <Screen>
      <ScreenHeader eyebrow="Új rendelés" title="Rendelés" />
      <OrderFlow />
    </Screen>
  );
}
