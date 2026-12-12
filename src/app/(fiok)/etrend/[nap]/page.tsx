import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { WeekView } from "@/components/week/WeekView";
import { NoDiet } from "@/components/meals/NoDiet";
import { currentDiet, dayLabel, isDayKey } from "@/data/meal-plan";
import { todayIso } from "@/lib/ordering/calendar";
import { liveGuest } from "@/server/auth/session";
import { getMyActiveDiet } from "@/server/dal/customer";

type Props = { params: Promise<{ nap: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { nap } = await params;
  return { title: isDayKey(nap) ? `${dayLabel(nap)} – étkezések` : "Étkezések" };
}

function requestTime() {
  return Date.now();
}

/** A deep link to one day of the week view (/etrend/kedd). */
export default async function DayPage({ params }: Props) {
  const { nap } = await params;
  if (!isDayKey(nap)) notFound();
  await connection();
  const now = requestTime();
  const live = await liveGuest();
  const diet = live ? await getMyActiveDiet(live.db, live.user, todayIso(now)) : currentDiet;
  // Trainer path, not linked yet: say so instead of the general "no diet" text.
  const pending = live?.onboarding.path === "edzoi" && !live.onboarding.hasTrainer ? (live.onboarding.requestedTrainerName ?? "") : null;
  return (
    <Screen>
      <ScreenHeader eyebrow={diet?.title} title="Hét" />
      {diet ? <WeekView initialDay={nap} serverNow={now} diet={diet} /> : <NoDiet pendingTrainer={pending} />}
    </Screen>
  );
}
