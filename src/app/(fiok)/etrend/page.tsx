import type { Metadata } from "next";
import { connection } from "next/server";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { WeekView } from "@/components/week/WeekView";
import { currentDiet } from "@/data/meal-plan";

export const metadata: Metadata = { title: "Hét" };

function requestTime() {
  return Date.now();
}

export default async function WeekPage() {
  // Per request: "today" follows the clock.
  await connection();
  return (
    <Screen>
      <ScreenHeader eyebrow={currentDiet.title} title="Hét" />
      <WeekView serverNow={requestTime()} />
    </Screen>
  );
}
