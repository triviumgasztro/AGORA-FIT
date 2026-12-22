import type { Metadata } from "next";
import { connection } from "next/server";
import { Screen } from "@/components/app/Screen";
import { TodayView } from "@/components/today/TodayView";
import { currentOrder, customer, savedDeliveryPreferences } from "@/data/customer";
import { todayIso } from "@/lib/ordering/calendar";
import { liveGuestWith } from "@/server/auth/session";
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

  // The account, the diet and the questionnaire check are read side by side.
  const live = await liveGuestWith(({ db, user }) => Promise.all([getMyAccount(db, user), getMyActiveDiet(db, user, todayIso(serverNow))]));
  if (live) {
    const [account, diet] = live.data;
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
