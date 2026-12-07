import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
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

export const metadata: Metadata = { title: "Heti étrend" };

export default function WeeklyPlanPage() {
  const week = currentDiet.days.map(dayNutrition).reduce(addNutrition, EMPTY_NUTRITION);
  const average = {
    kcal: week.kcal / 7,
    protein: week.protein / 7,
    carbs: week.carbs / 7,
    fat: week.fat / 7,
  };

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Heti étrend"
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
          <ButtonLink href={`/etrend/${PREVIEW_TODAY.day}`}>
            Mai nap részletei <ArrowRight className="size-4" aria-hidden />
          </ButtonLink>
        }
      />

      <Notice tone="rule" title="Pontosan az edződ előírása szerint">
        Az étrendben szereplő ételeket és mennyiségeket nem cseréljük és nem módosítjuk. Ha változtatnál, kérd meg
        az edződet, hogy készítsen új étrendet, és töltsd fel.
      </Notice>

      <WeekGrid days={currentDiet.days} today={PREVIEW_TODAY.day} />
    </div>
  );
}
