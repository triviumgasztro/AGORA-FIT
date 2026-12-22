import type { Metadata } from "next";
import { connection } from "next/server";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { WeekView } from "@/components/week/WeekView";
import { NoDiet } from "@/components/meals/NoDiet";
import { currentDiet } from "@/data/meal-plan";
import { todayIso } from "@/lib/ordering/calendar";
import { liveGuestWith } from "@/server/auth/session";
import { getMyActiveDiet } from "@/server/dal/customer";

export const metadata: Metadata = { title: "Hét" };

function requestTime() {
  return Date.now();
}

export default async function WeekPage() {
  // Per request: "today" follows the clock.
  await connection();
  const now = requestTime();
  // The diet and the questionnaire check are read side by side.
  const live = await liveGuestWith(({ db, user }) => getMyActiveDiet(db, user, todayIso(now)));
  const diet = live ? live.data : currentDiet;
  // Trainer path, not linked yet: say so instead of the general "no diet" text.
  const pending = live?.onboarding.path === "edzoi" && !live.onboarding.hasTrainer ? (live.onboarding.requestedTrainerName ?? "") : null;
  return (
    <Screen>
      <ScreenHeader eyebrow={diet?.title} title="Hét" />
      {diet ? <WeekView serverNow={now} diet={diet} /> : <NoDiet pendingTrainer={pending} />}
    </Screen>
  );
}
