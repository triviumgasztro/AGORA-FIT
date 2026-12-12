import { ArrowRight } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";

/**
 * Shown instead of the meals when the customer has no approved diet yet. Ordering from the public
 * menu needs no diet, so it is offered here as well (approved étlap plan, decision 3).
 */
export function NoDiet({ pendingTrainer = null }: { pendingTrainer?: string | null }) {
  return (
    <div className="animate-rise" data-pending-trainer={pendingTrainer !== null || undefined}>
      {pendingTrainer !== null ? (
        // Trainer path without a link yet: AGORA links the guest to the trainer (never by the name alone).
        <Notice tone="info" title="Még nem kapcsoltunk össze az edződdel">
          {pendingTrainer ? `Megadtad, hogy ${pendingTrainer} a személyi edződ. ` : ""}Az AGORA munkatársa ellenőrzi, és összekapcsol vele – utána
          itt látod az edződtől kapott étrendet, grammra pontosan. Addig is rendelhetsz az étlapunkról.
        </Notice>
      ) : (
        <Notice tone="info" title="Még nincs jóváhagyott étrended">
          Amint az edződ étrendjét feltöltöd és jóváhagyjuk, itt látod a napi étkezéseidet, grammra pontosan. Edző nélkül a céljaid alapján saját
          étrendet is készíthetsz. Addig is rendelhetsz az étlapunkról.
        </Notice>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        <ButtonLink href="/rendeles" transitionTypes={["tab"]}>
          Rendelés az étlapról
          <ArrowRight className="size-[18px]" strokeWidth={1.75} aria-hidden />
        </ButtonLink>
        <ButtonLink href="/etrend-tervezo" variant="secondary" data-planner-link>
          Saját étrend készítése
        </ButtonLink>
        <ButtonLink href="/etrend-feltoltes" variant="ghost">
          Étrend és feltöltés
        </ButtonLink>
      </div>
    </div>
  );
}
