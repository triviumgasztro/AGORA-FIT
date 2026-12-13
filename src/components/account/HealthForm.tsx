"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { SuccessMark } from "@/components/ui/SuccessMark";
import { useHaptic } from "@/lib/interaction/use-haptic";
import { saveHealthAction } from "@/app/actions/account";
import { AllergenFields, DislikeFields } from "./HealthFields";
import type { Allergen } from "@/server/db/schema";
import type { HealthProfile, SaveHealthResult, Severity } from "@/server/dal/allergies";

/**
 * The guest's own allergies (the 14 allergens, each with a severity) and avoided ingredients. What is
 * recorded here decides what the guest may order; it is saved only with the consent to health data.
 */
export function HealthForm({ profile }: { profile: HealthProfile }) {
  const [allergies, setAllergies] = useState(profile.allergies);
  const [dislikes, setDislikes] = useState<number[]>(profile.dislikes);
  const [consent, setConsent] = useState(false);
  const [result, setResult] = useState<SaveHealthResult | null>(null);
  useHaptic("warning", result && !result.ok ? result : null);
  const [pending, start] = useTransition();
  const severe = Object.values(allergies).includes("sulyos");

  const set = (a: Allergen, s: Severity | null) => {
    setResult(null);
    setAllergies((prev) => {
      const next = { ...prev };
      if (s) next[a] = s;
      else delete next[a];
      return next;
    });
  };

  function save() {
    start(async () => setResult(await saveHealthAction({ allergies, dislikes, consent })));
  }

  return (
    <div className="flex flex-col gap-10" data-health-form>
      <Notice tone="rule">
        Az itt megadott adatok alapján szűrjük, mit rendelhetsz: az allergénedet vagy kerülendő alapanyagodat tartalmazó étel nem
        rendelhető. Közös konyhában főzünk, ezért allergénmentességet nem tudunk garantálni – a „nyomokban tartalmazhat” jelölést minden
        ételnél megmutatjuk. A változtatás után a már leadott, jövőbeli étkezéseidet is újra ellenőrizzük. Az adataidat az AGORA és – ha van – a saját edződ látja, hogy az étrendedet ennek megfelelően állítsa össze. A konyha csak súlyos allergiánál látja az érintett allergént, hogy az adagodat a külön eljárás szerint készítse el; más egészségügyi adatodat nem.
      </Notice>

      {profile.conflicts.length > 0 && (
        <div role="status" className="rounded-[var(--radius-control)] bg-brass-light px-4 py-3.5 type-small text-[#5f4718]" data-conflicts>
          <p className="font-semibold">Leadott étkezéseid közül ezek ütköznek a megadott adataiddal</p>
          <ul className="mt-1 list-disc pl-4">
            {profile.conflicts.map((c) => (
              <li key={`${c.number}-${c.date}-${c.slot}`}>
                {c.date} · {c.name} ({c.number})
              </li>
            ))}
          </ul>
          <p className="mt-1">Ezeket megjelöltük; az AGORA munkatársa egyeztet veled, mielőtt elkészülnének.</p>
        </div>
      )}

      <AllergenFields value={allergies} onChange={set} />

      <DislikeFields
        ingredients={profile.ingredients}
        value={dislikes}
        onChange={(next) => {
          setResult(null);
          setDislikes(next);
        }}
      />

      {!profile.consent && (
        <label className="press flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] bg-sand-100 px-3.5 py-3 type-small text-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-forest-700">
          <input type="checkbox" name="consent" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-forest-800)]" />
          <span>
            Kifejezetten hozzájárulok, hogy az AGORA FIT az allergiáimra és a kerülendő alapanyagaimra vonatkozó egészségügyi adataimat az
            étkezéseim összeállításához és elkészítéséhez kezelje.
          </span>
        </label>
      )}

      <div className="flex flex-col gap-3">
        {result && !result.ok && (
          <p role="alert" className="type-small text-danger">
            {result.errors.join(" ")}
          </p>
        )}
        {result?.ok && (
          <p role="status" data-saved className="type-small flex gap-2.5 rounded-[var(--radius-control)] bg-forest-50 px-4 py-3 text-forest-900">
            <SuccessMark className="mt-px size-4.5" signal={result} />
            <span>
              <b className="font-semibold">Mentve.</b>{" "}
              {result.newConflicts > 0
                ? `${result.newConflicts} leadott, jövőbeli étkezésed ütközik az új adatokkal – megjelöltük, az AGORA egyeztet veled.`
                : "A leadott, jövőbeli étkezéseid közül egyik sem ütközik az új adatokkal."}
              {severe && " Súlyos allergiánál csak kockázatértékelt ételt rendelhetsz."}
            </span>
          </p>
        )}
        <Button size="lg" className="w-full sm:w-auto" onClick={save} disabled={pending || (!profile.consent && !consent)}>
          {pending ? "Mentés…" : "Mentés"}
        </Button>
        <p className="type-small text-muted">Az étrend és az étlap nem orvosi kezelés, és nem helyettesíti az orvost vagy a dietetikust.</p>
      </div>
    </div>
  );
}
