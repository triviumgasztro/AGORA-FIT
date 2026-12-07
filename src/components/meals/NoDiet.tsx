import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";

/** Shown instead of the meals when the customer has no approved diet yet. */
export function NoDiet() {
  return (
    <div className="animate-rise">
      <Notice tone="info" title="Még nincs jóváhagyott étrended">
        Amint az edződ étrendjét feltöltöd és jóváhagyjuk, itt látod a napi étkezéseidet, grammra pontosan.
      </Notice>
      <ButtonLink href="/etrend-feltoltes" variant="secondary" className="mt-5">
        Étrend és feltöltés
      </ButtonLink>
    </div>
  );
}
