"use client";

import { useMemo, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { ALLERGEN_LABEL } from "@/lib/admin-labels";
import { cn } from "@/lib/cn";
import type { Allergen } from "@/server/db/schema";
import type { Severity } from "@/server/dal/allergies";

const LEVELS: { id: Severity | null; label: string }[] = [
  { id: null, label: "Nincs" },
  { id: "intolerancia", label: "Intolerancia" },
  { id: "allergia", label: "Allergia" },
  { id: "sulyos", label: "Súlyos" },
];

/*
 * The guest's allergies and avoided ingredients – the same controls on the allergies page and in the
 * planner's questionnaire (both save through the same rules: src/server/dal/allergies.ts).
 */

/** The 14 allergens, each with a severity (none, intolerance, allergy, severe). */
export function AllergenFields({
  value,
  onChange,
}: {
  value: Partial<Record<Allergen, Severity>>;
  onChange: (allergen: Allergen, severity: Severity | null) => void;
}) {
  const allergens = Object.keys(ALLERGEN_LABEL) as Allergen[];
  return (
    <fieldset>
      <legend className="type-title text-ink">Allergének</legend>
      <p className="type-small mt-1 text-muted">
        Az EU által előírt 14 fő allergén. <b className="font-medium text-ink-soft">Súlyos</b>: ha korábban súlyos allergiás reakciód volt –
        ilyenkor csak külön kockázatértékelt ételt rendelhetsz, és minden rendelésnél külön megerősítést kérünk.
      </p>
      <ul className="mt-4">
        {allergens.map((a) => (
          <li key={a} className="flex flex-col gap-2 border-b border-sand-200/70 py-3 last:border-0 sm:flex-row sm:items-center sm:justify-between" data-allergen={a}>
            <span className={cn("type-body", value[a] ? "font-medium text-ink" : "text-ink-soft")}>{ALLERGEN_LABEL[a]}</span>
            <div role="radiogroup" aria-label={ALLERGEN_LABEL[a]} className="grid grid-cols-4 gap-1 rounded-full bg-sand-100 p-1 sm:w-[24rem]">
              {LEVELS.map((l) => {
                const on = (value[a] ?? null) === l.id;
                return (
                  <button
                    key={l.label}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    data-level={l.id ?? "nincs"}
                    onClick={() => onChange(a, l.id)}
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
  );
}

/** Avoided ingredients, searched in AGORA's ingredient list. */
export function DislikeFields({
  ingredients,
  value,
  onChange,
}: {
  ingredients: { id: number; name: string; category: string }[];
  value: number[];
  onChange: (next: number[]) => void;
}) {
  const [query, setQuery] = useState("");
  const byId = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const q = query.trim().toLowerCase();
  const matches = q.length < 2 ? [] : ingredients.filter((i) => !value.includes(i.id) && i.name.toLowerCase().includes(q)).slice(0, 8);
  return (
    <section aria-labelledby="dislikes-title">
      <h2 id="dislikes-title" className="type-title text-ink">
        Kerülendő alapanyagok
      </h2>
      <p className="type-small mt-1 text-muted">Az AGORA alapanyaglistájából. Az ezeket tartalmazó ételeket ugyanúgy nem kínáljuk, mint az allergénekét.</p>
      {value.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {value.map((id) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => onChange(value.filter((x) => x !== id))}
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
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // Inside the questionnaire's form, Enter here searches – it does not move on to the next step.
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          placeholder="Keresés, pl. zeller"
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none"
        />
      </label>
      {matches.length > 0 && (
        <ul className="mt-1">
          {matches.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                onClick={() => {
                  onChange([...value, i.id]);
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
  );
}
