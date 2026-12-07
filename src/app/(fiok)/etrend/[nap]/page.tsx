import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { WeekView } from "@/components/week/WeekView";
import { currentDiet, dayLabel, isDayKey } from "@/data/meal-plan";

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
  return (
    <Screen>
      <ScreenHeader eyebrow={currentDiet.title} title="Hét" />
      <WeekView initialDay={nap} serverNow={requestTime()} />
    </Screen>
  );
}
