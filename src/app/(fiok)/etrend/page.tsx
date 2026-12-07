import { Screen } from "@/components/app/Screen";
import type { Metadata } from "next";
import { FileUp } from "lucide-react";
import { ViewSwitch } from "@/components/meals/ViewSwitch";
import { PageHeader } from "@/components/ui/PageHeader";
import { Notice } from "@/components/ui/Notice";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { WeekGrid } from "@/components/meals/WeekGrid";
import { NutritionInline } from "@/components/meals/Nutrition";
import { PREVIEW_TODAY } from "@/data/customer";
import { currentDiet } from "@/data/meal-plan";
import { formatDateRange } from "@/lib/format";
import { addNutrition, dayNutrition, EMPTY_NUTRITION } from "@/lib/nutrition";

export const metadata: Metadata = { title: "Étrend – heti nézet" };

export default function WeeklyPlanPage() {
  const week = currentDiet.days.map(dayNutrition).reduce(addNutrition, EMPTY_NUTRITION);
  const average = {
    kcal: week.kcal / 7,
    protein: week.protein / 7,
    carbs: week.carbs / 7,
    fat: week.fat / 7,
  };

  return (
    <Screen className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Étrend · heti nézet"
        title={currentDiet.title}
        description={
          <div className="flex flex-col gap-3">
            <p>
              Összeállította: <span className="font-semibold text-ink-soft">{currentDiet.trainerName}</span>,{" "}
              {currentDiet.trainerTitle.toLowerCase()} · Érvényes: {formatDateRange(currentDiet.validFrom, currentDiet.validTo)}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="forest">Jóváhagyva</Badge>
              <span className="text-[13px]">Napi átlag:</span>
              <NutritionInline value={average} />
            </div>
          </div>
        }
        actions={
          <>
            <ViewSwitch view="het" />
            <ButtonLink href="/etrend-feltoltes" variant="secondary" size="sm" className="h-[38px]">
              <FileUp className="size-4" aria-hidden /> Új étrend
            </ButtonLink>
          </>
        }
      />

      <Notice tone="rule">
        Az ételeket és a mennyiségeket nem cseréljük és nem módosítjuk. Ha változtatnál, kérj új étrendet az edződtől,
        és töltsd fel.
      </Notice>

      <WeekGrid days={currentDiet.days} today={PREVIEW_TODAY.day} />
    </Screen>
  );
}
