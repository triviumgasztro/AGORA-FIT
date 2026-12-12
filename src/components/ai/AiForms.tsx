"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Dumbbell, ShoppingBag, Sparkles } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ChoiceCard } from "@/components/ui/ChoiceCard";
import { Checkbox } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { choosePathAction, consentAction, generateAction } from "@/app/actions/ai";

/** Submits without React resetting the form (the values stay when the server says no). */
function useSubmit(formAction: (d: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const d = new FormData(event.currentTarget);
    startTransition(() => formAction(d));
  };
}

export const AI_CONSENT_TEXT =
  "Hozzájárulok, hogy az AGORA FIT a megadott adataim (életkor, testméretek, cél, aktivitás, étkezési szokások, allergiák) alapján automatikus, szabályalapú étrendtervezővel állítson össze étrendet. Az adatok nem kerülnek külső szolgáltatóhoz; a hozzájárulást bármikor visszavonhatom.";

/**
 * Leaving the own-diet path for ordering only (no questionnaire then). A real path change, so the guest
 * screens open again; the planner can be chosen again any time.
 */
export function OrderOnlyForm({ label = "Inkább csak ételt rendelek" }: { label?: string }) {
  const [state, formAction, pending] = useActionState(choosePathAction, null);
  const onSubmit = useSubmit(formAction);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2" data-order-only>
      <input type="hidden" name="path" value="rendeles" />
      <div>
        <Button type="submit" variant="ghost" disabled={pending}>
          {pending ? "Átváltás…" : label}
        </Button>
      </div>
      {state && !state.ok && (
        <p role="alert" className="type-small text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}

/** The three paths (trainer / own diet with the planner / ordering only), for a guest without a trainer. */
export function PathChooser({ current }: { current: "onallo" | "rendeles" | null }) {
  const [path, setPath] = useState<string>(current ?? "onallo");
  const [state, formAction, pending] = useActionState(choosePathAction, null);
  const onSubmit = useSubmit(formAction);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3" data-path-chooser>
      <ChoiceCard
        name="path"
        value="edzoi"
        checked={path === "edzoi"}
        onChange={setPath}
        icon={<Dumbbell className="size-5" strokeWidth={1.75} aria-hidden />}
        title="Van személyi edzőm"
        description="Az edződtől kapott étrend alapján szeretnék étkezni."
      />
      <ChoiceCard
        name="path"
        value="onallo"
        checked={path === "onallo"}
        onChange={setPath}
        icon={<Sparkles className="size-5" strokeWidth={1.75} aria-hidden />}
        title="Nincs személyi edzőm, saját étrendet szeretnék"
        description="Néhány kérdés után a jóváhagyott AGORA-ételekből összeállítjuk a heti étrendedet, amit szabadon módosíthatsz."
      />
      <ChoiceCard
        name="path"
        value="rendeles"
        checked={path === "rendeles"}
        onChange={setPath}
        icon={<ShoppingBag className="size-5" strokeWidth={1.75} aria-hidden />}
        title="Csak ételt szeretnék rendelni"
        description="Étrend és kérdőív nélkül, közvetlenül az étlapról rendelsz. Később bármikor készíthetsz saját étrendet."
      />
      {path === "edzoi" && (
        <Notice tone="info" title="Edzőhöz kapcsolódás">
          Az edződtől kapott meghívó linkkel vagy ajánlói kóddal kapcsolódhatsz. Ha már regisztráltál kód nélkül, kérd az edződet vagy az AGORA-t,
          hogy kapcsolja hozzád a fiókodat – addig rendelhetsz az étlapról.
        </Notice>
      )}
      {path === "onallo" && (
        <Checkbox name="consent" defaultChecked={false} label="Hozzájárulok az automatikus étrendtervezéshez" description={AI_CONSENT_TEXT} />
      )}
      {state && !state.ok && (
        <p role="alert" className="type-small text-danger">
          {state.error}
        </p>
      )}
      <div className="mt-2">
        <Button type="submit" disabled={pending || path === "edzoi"}>
          {pending ? "Mentés…" : "Tovább"}
        </Button>
      </div>
    </form>
  );
}

/** Gives (or withdraws) the automated planning consent. */
export function ConsentForm({ give }: { give: boolean }) {
  const [state, formAction, pending] = useActionState(consentAction, null);
  const onSubmit = useSubmit(formAction);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" data-consent-form>
      <input type="hidden" name="give" value={give ? "1" : "0"} />
      {give && <Checkbox name="consent" label="Hozzájárulok az automatikus étrendtervezéshez" description={AI_CONSENT_TEXT} />}
      {state && (
        <p role={state.ok ? "status" : "alert"} className={state.ok ? "type-small text-forest-800" : "type-small text-danger"}>
          {state.ok ? state.message : state.error}
        </p>
      )}
      <div>
        <Button type="submit" variant={give ? "primary" : "secondary"} size={give ? "md" : "sm"} disabled={pending}>
          {give ? "Hozzájárulok és tovább" : "Hozzájárulás visszavonása"}
        </Button>
      </div>
    </form>
  );
}

/** Generates a new plan into the guest's draft (1–4 weeks from the first orderable day). */
export function GenerateForm({ hasDraft }: { hasDraft: boolean }) {
  const [state, formAction, pending] = useActionState(generateAction, null);
  const onSubmit = useSubmit(formAction);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" data-generate-form>
      <label className="flex flex-col gap-1.5">
        <span className="type-small font-medium text-ink-soft">Időszak</span>
        <select
          name="weeks"
          defaultValue="1"
          className="h-12 w-full rounded-[var(--radius-control)] border border-sand-200 bg-white px-4 type-small text-ink focus:border-forest-700 focus:outline-none"
        >
          <option value="1">1 hét</option>
          <option value="2">2 hét</option>
          <option value="3">3 hét</option>
          <option value="4">4 hét</option>
        </select>
        <span className="type-small text-muted">A heti étrend a legkorábban rendelhető naptól (2 nap múlva) indul, és hetente ismétlődik.</span>
      </label>
      {hasDraft && <p className="type-small text-muted">A meglévő, még nem aktivált piszkozatodat az új terv felülírja.</p>}
      {state && !state.ok && (
        <Notice tone="warning" title="Most nem készült étrend">
          {state.error}
          <span className="mt-1 block">
            Pontatlan étrendet nem adunk ki. A sikertelen tervezést az AGORA munkatársai látják, és bővíthetik a választható ételek körét; addig is
            rendelhetsz az étlapról, vagy próbáld más étkezésszámmal.
          </span>
        </Notice>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          <Sparkles className="size-[18px]" strokeWidth={1.75} aria-hidden />
          {pending ? "Tervezés…" : "Étrend készítése"}
        </Button>
        {state && !state.ok && (
          <ButtonLink href="/rendeles" variant="secondary">
            Rendelés az étlapról
          </ButtonLink>
        )}
      </div>
    </form>
  );
}
