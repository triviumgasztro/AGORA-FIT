import type { Metadata } from "next";
import { connection } from "next/server";
import { Screen } from "@/components/app/Screen";
import { TodayView } from "@/components/today/TodayView";
import { currentOrder, customer, savedDeliveryPreferences } from "@/data/customer";

export const metadata: Metadata = { title: "Ma" };

/** Request time (the page is rendered per request, after `connection()`). */
function requestTime() {
  return Date.now();
}

export default async function TodayPage() {
  // Rendered per request: the greeting and the next meal follow the clock.
  await connection();
  const serverNow = requestTime();
  const p = savedDeliveryPreferences;
  return (
    <Screen>
      <TodayView
        firstName={customer.firstName}
        serverNow={serverNow}
        delivery={{
          // SAMPLE DATA – the current order's next delivery (see src/data/customer.ts).
          date: currentOrder.nextDelivery.date,
          window: currentOrder.nextDelivery.window,
          detail: p.mode === "kiszallitas" ? `${p.address.street}, ${p.address.city}` : currentOrder.nextDelivery.covers,
        }}
      />
    </Screen>
  );
}
