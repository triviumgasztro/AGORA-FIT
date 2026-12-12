import type { Metadata } from "next";
import { connection } from "next/server";
import { Screen } from "@/components/app/Screen";
import { TodayView } from "@/components/today/TodayView";
import { currentOrder, customer, savedDeliveryPreferences } from "@/data/customer";
import { todayIso } from "@/lib/ordering/calendar";
import { liveGuest } from "@/server/auth/session";
import { getMyAccount, getMyActiveDiet } from "@/server/dal/customer";

export const metadata: Metadata = { title: "Ma" };

/** Request time (the page is rendered per request, after `connection()`). */
function requestTime() {
  return Date.now();
}

export default async function TodayPage() {
  // Rendered per request: the greeting and the next meal follow the clock.
  await connection();
  const serverNow = requestTime();

  const live = await liveGuest();
  if (live) {
    const [account, diet] = await Promise.all([
      getMyAccount(live.db, live.user),
      getMyActiveDiet(live.db, live.user, todayIso(serverNow)),
    ]);
    return (
      <Screen>
        {/* No order is stored yet (ordering is wired in stage 4), so there is no delivery to show. */}
        <TodayView firstName={account.firstName} serverNow={serverNow} diet={diet} delivery={null} pendingTrainer={live.onboarding.path === "edzoi" && !live.onboarding.hasTrainer ? (live.onboarding.requestedTrainerName ?? "") : null} />
      </Screen>
    );
  }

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
