"use client";

import { useMemo, useState, useTransition } from "react";
import { Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { ALLERGEN_LABEL } from "@/lib/admin-labels";
import { cn } from "@/lib/cn";
import { saveHealthAction } from "@/app/actions/account";
import type { Allergen } from "@/server/db/schema";
import type { HealthProfile, SaveHealthResult, Severity } from "@/server/dal/allergies";

const LEVELS: { id: Severity | null; label: string }[] = [
  { id: null, label: "Nincs" },
  { id: "intolerancia", label: "Intolerancia" },
  { id: "allergia", label: "Allergia" },
  { id: "sulyos", label: "Súlyos" },
];

/**
 * The guest's own allergies (the 14 allergens, each with a severity) and avoided ingredients. What is
 * recorded here decides what the guest may order; it is saved only with the consent to health data.
 */
export function HealthForm({ profile }: { profile: HealthProfile }) {
  const [allergies, setAllergies] = useState(profile.allergies);
  const [dislikes, setDislikes] = useState<number[]>(profile.dislikes);
  const [consent, setConsent] = useState(false);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SaveHealthResult | null>(null);
  const [pending, start] = useTransition();
  const allergens = Object.keys(ALLERGEN_LABEL) as Allergen[];
  const byId = useMemo(() => new Map(profile.ingredients.map((i) => [i.id, i])), [profile.ingredients]);
  const q = query.trim().toLowerCase();
  const matches = q.length < 2 ? [] : profile.ingredients.filter((i) => !dislikes.includes(i.id) && i.name.toLowerCase().includes(q)).slice(0, 8);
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

      <fieldset>
        <legend className="type-title text-ink">Allergének</legend>
        <p className="type-small mt-1 text-muted">
          Az EU által előírt 14 fő allergén. <b className="font-medium text-ink-soft">Súlyos</b>: ha korábban súlyos allergiás reakciód volt –
          ilyenkor csak külön kockázatértékelt ételt rendelhetsz, és minden rendelésnél külön megerősítést kérünk.
        </p>
        <ul className="mt-4">
          {allergens.map((a) => (
            <li key={a} className="flex flex-col gap-2 border-b border-sand-200/70 py-3 last:border-0 sm:flex-row sm:items-center sm:justify-between" data-allergen={a}>
              <span className={cn("type-body", allergies[a] ? "font-medium text-ink" : "text-ink-soft")}>{ALLERGEN_LABEL[a]}</span>
              <div role="radiogroup" aria-label={ALLERGEN_LABEL[a]} className="grid grid-cols-4 gap-1 rounded-full bg-sand-100 p-1 sm:w-[24rem]">
                {LEVELS.map((l) => {
                  const on = (allergies[a] ?? null) === l.id;
                  return (
                    <button
                      key={l.label}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      data-level={l.id ?? "nincs"}
                      onClick={() => set(a, l.id)}
                      className={cn(
                        "press h-9 min-w-0 truncate rounded-full px-1.5 text-[12.5px] font-medium transition-colors",
                        on ? (l.id === "sulyos" ? "bg-danger text-cream" : l.id ? "bg-forest-800 text-cream" : "bg-white text-ink shadow-sm") : "text-muted hover:text-ink",
                      )}
                    >
                      {l.label}
                    </button>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      </fieldset>

      <section aria-labelledby="dislikes-title">
        <h2 id="dislikes-title" className="type-title text-ink">
          Kerülendő alapanyagok
        </h2>
        <p className="type-small mt-1 text-muted">Az AGORA alapanyaglistájából. Az ezeket tartalmazó ételeket ugyanúgy nem kínáljuk, mint az allergénekét.</p>
        {dislikes.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {dislikes.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setDislikes(dislikes.filter((x) => x !== id));
                  }}
                  aria-label={`${byId.get(id)?.name ?? id} törlése`}
                  className="press inline-flex h-9 items-center gap-1.5 rounded-full bg-forest-50 pl-3.5 pr-2.5 text-[13.5px] font-medium text-forest-900"
                >
                  {byId.get(id)?.name ?? `#${id}`}
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <label className="mt-4 flex h-12 items-center gap-2 rounded-[var(--radius-control)] border border-sand-300 bg-white px-3.5 focus-within:border-forest-700">
          <Search className="size-4 shrink-0 text-muted" aria-hidden />
          <span className="sr-only">Alapanyag keresése</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Keresés, pl. zeller" className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
        </label>
        {matches.length > 0 && (
          <ul className="mt-1">
            {matches.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setDislikes([...dislikes, i.id]);
                    setQuery("");
                  }}
                  className="press flex w-full items-center gap-3 border-b border-sand-200/70 py-2.5 text-left last:border-0"
                >
                  <span className="min-w-0 flex-1">
                    <span className="type-body block text-ink">{i.name}</span>
                    {i.category && <span className="type-small block text-muted">{i.category}</span>}
                  </span>
                  <Plus className="size-4 shrink-0 text-forest-800" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        {q.length >= 2 && matches.length === 0 && <p className="type-small mt-2 text-muted">Nincs ilyen alapanyag a listában.</p>}
      </section>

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
          <p role="status" data-saved className="type-small rounded-[var(--radius-control)] bg-forest-50 px-4 py-3 text-forest-900">
            <b className="font-semibold">Mentve.</b>{" "}
            {result.newConflicts > 0
              ? `${result.newConflicts} leadott, jövőbeli étkezésed ütközik az új adatokkal – megjelöltük, az AGORA egyeztet veled.`
              : "A leadott, jövőbeli étkezéseid közül egyik sem ütközik az új adatokkal."}
            {severe && " Súlyos allergiánál csak kockázatértékelt ételt rendelhetsz."}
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
