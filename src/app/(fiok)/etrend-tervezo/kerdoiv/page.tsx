import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { Notice } from "@/components/ui/Notice";
import { ProfileWizard } from "@/components/ai/ProfileWizard";
import { ALLERGEN_LABEL, SEVERITY_LABEL } from "@/lib/admin-labels";
import { liveCustomer } from "@/server/auth/session";
import { getAiStatus } from "@/server/dal/ai-plan";
import { getMyHealthProfile } from "@/server/dal/allergies";

export const metadata: Metadata = { title: "Céljaim – kérdőív" };

const BACK = { href: "/etrend-tervezo", label: "Céljaim" };

export default async function QuestionnairePage() {
  const live = await liveCustomer();
  if (!live) {
    return (
      <Screen className="max-w-2xl">
        <ScreenHeader back={BACK} title="Kérdőív" />
        <Notice tone="info">Az előnézetben nincs fiók és mentés: a kérdőívet bejelentkezve töltheted ki.</Notice>
      </Screen>
    );
  }
  await connection();
  const [s, health] = await Promise.all([getAiStatus(live.db, live.user), getMyHealthProfile(live.db, live.user)]);
  // The questionnaire belongs to self-service planning with consent; the hub explains the other cases.
  if (s.hasTrainer || s.path !== "onallo" || !s.consent) redirect("/etrend-tervezo");
  const recorded = Object.entries(health.allergies) as [keyof typeof ALLERGEN_LABEL, keyof typeof SEVERITY_LABEL][];
  const summary = [
    recorded.map(([a, sev]) => `${ALLERGEN_LABEL[a].split(" ")[0].toLowerCase()} (${SEVERITY_LABEL[sev]})`).join(", "),
    health.dislikes.length ? `${health.dislikes.length} kerülendő alapanyag` : "",
  ]
    .filter(Boolean)
    .join(" · ") || "Nem adtál meg allergiát, intoleranciát vagy kerülendő alapanyagot.";
  const p = s.profile;
  return (
    <Screen className="max-w-2xl">
      <ScreenHeader
        back={BACK}
        eyebrow="Személyes adat · bizalmasan kezeljük"
        title={p ? "Adataim módosítása" : "Kérdőív"}
        description="A válaszaid alapján számoljuk ki a napi energia- és makrotápanyag-céljaidat."
      />
      <ProfileWizard
        initial={
          p
            ? {
                sex: p.sex,
                age: p.age,
                heightCm: p.heightCm,
                weightKg: p.weightKg,
                targetWeightKg: p.targetWeightKg,
                goal: p.goal,
                pace: p.pace,
                activity: p.activity,
                workType: p.workType,
                trainingPerWeek: p.trainingPerWeek,
                trainingType: p.trainingType,
                mealsPerDay: p.mealsPerDay,
                dietStyle: p.dietStyle,
                likedCategories: p.likedCategories,
              }
            : null
        }
        categories={s.categories}
        allergySummary={summary}
      />
    </Screen>
  );
}
