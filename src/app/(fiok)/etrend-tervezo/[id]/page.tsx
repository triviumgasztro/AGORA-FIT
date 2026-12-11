import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { Notice } from "@/components/ui/Notice";
import { PlanEditor } from "@/components/ai/PlanEditor";
import { liveCustomer } from "@/server/auth/session";
import { getAiPlan } from "@/server/dal/ai-plan";

export const metadata: Metadata = { title: "Saját étrend" };

const BACK = { href: "/etrend-tervezo", label: "Céljaim" };

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const live = await liveCustomer();
  if (!live) {
    return (
      <Screen className="max-w-3xl">
        <ScreenHeader back={BACK} title="Saját étrend" />
        <Notice tone="info">Az előnézetben nincs fiók és mentés.</Notice>
      </Screen>
    );
  }
  await connection();
  const { id } = await params;
  const dietId = Number(id);
  if (!Number.isInteger(dietId) || dietId <= 0) notFound();
  const plan = await getAiPlan(live.db, live.user, dietId);
  if (!plan || plan.status === "lejart") notFound();
  return (
    <Screen className="max-w-3xl">
      <ScreenHeader
        back={BACK}
        eyebrow={plan.status === "piszkozat" ? "Piszkozat" : "Aktív"}
        title={plan.title}
        description={`Napi cél: ${plan.targets.kcal} kcal · fehérje ${plan.targets.protein} g · szénhidrát ${plan.targets.carbs} g · zsír ${plan.targets.fat} g`}
      />
      <Notice tone="info" className="mb-6">
        Csak az AGORA által jóváhagyott, a te allergiáidhoz és kerülendő alapanyagaidhoz illő ételek. A tápértékek számított, tájékoztató értékek; az
        allergéninformáció az összetevőkből és a konyhai adatokból származik – teljes allergénmentességet nem garantálunk.
      </Notice>
      <PlanEditor plan={plan} orderable={plan.status === "jovahagyva"} />
    </Screen>
  );
}
