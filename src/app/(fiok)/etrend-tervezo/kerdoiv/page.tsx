import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { Notice } from "@/components/ui/Notice";
import { OrderOnlyForm } from "@/components/ai/AiForms";
import { ProfileWizard } from "@/components/ai/ProfileWizard";
import { liveCustomer } from "@/server/auth/session";
import { getAiStatus, listPlannerDishes } from "@/server/dal/ai-plan";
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
  const [s, health, dishes] = await Promise.all([getAiStatus(live.db, live.user), getMyHealthProfile(live.db, live.user), listPlannerDishes(live.db, live.user)]);
  // The questionnaire belongs to self-service planning with consent; the hub explains the other cases.
  if (s.hasTrainer || s.path !== "onallo" || !s.consent) redirect("/etrend-tervezo");
  const p = s.profile;
  return (
    <Screen className="max-w-2xl">
      <ScreenHeader
        // The first time it is required (the guest screens wait for it): back to the account, not to the hub.
        back={p ? BACK : { href: "/profil", label: "Fiók" }}
        eyebrow="Személyes adat · bizalmasan kezeljük"
        title={p ? "Adataim módosítása" : "Kérdőív"}
        description={
          p
            ? "A válaszaid alapján számoljuk ki a napi energia- és makrotápanyag-céljaidat."
            : "A saját étrendedhez ez a kérdőív szükséges: a válaszaid alapján számoljuk ki a napi energia- és makrotápanyag-céljaidat."
        }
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
                sports: p.sports,
                dislikedRecipes: p.dislikedRecipes,
              }
            : null
        }
        startGoal={s.startGoal}
        categories={s.categories}
        dishes={dishes}
        health={{ allergies: health.allergies, dislikes: health.dislikes, ingredients: health.ingredients, consent: health.consent !== null }}
      />
      {!p && (
        <div className="mt-10 border-t border-sand-200 pt-6">
          <p className="mb-2 type-small text-muted">Mégsem kérsz saját étrendet? Kérdőív nélkül is rendelhetsz az étlapról.</p>
          <OrderOnlyForm label="Csak ételt szeretnék rendelni" />
        </div>
      )}
    </Screen>
  );
}
