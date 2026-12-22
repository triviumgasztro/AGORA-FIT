import { TriangleAlert } from "lucide-react";
import { ALLERGEN_LABEL } from "@/lib/admin-labels";
import { UNASSESSED_GUEST_TEXT, UNASSESSED_WARNING } from "@/lib/allergen-warnings";
import type { MealSafety } from "@/server/dal/meal-safety";

const allergenList = (list: MealSafety["allergens"]) => list.map((a) => ALLERGEN_LABEL[a].toLowerCase()).join(", ");

/**
 * The guest's allergen facts for one meal – the order flow's dish details and the diet views (Ma, Hét)
 * show the same block from the same verdict (server/dal/meal-safety). It says only what is recorded and
 * never promises that a meal is free of an allergen.
 */
export function AllergenFacts({ safety }: { safety: MealSafety }) {
  return (
    <>
      {safety.unavailable && (
        <p role="alert" className="type-small mt-4 flex gap-2 rounded-[var(--radius-control)] bg-brass-light px-3.5 py-3 text-[#5f4718]" data-meal-unavailable>
          <TriangleAlert className="mt-px size-4 shrink-0 text-brass" strokeWidth={1.8} aria-hidden />
          <span>
            <b className="font-semibold">Most nem rendelhető:</b> {safety.unavailable}. Válassz helyette az étlapról, vagy kérd az étrend frissítését.
          </span>
        </p>
      )}
      {safety.blocked && (
        <p role="alert" className="type-small mt-4 flex gap-2 rounded-[var(--radius-control)] bg-brass-light px-3.5 py-3 text-[#5f4718]" data-meal-blocked>
          <TriangleAlert className="mt-px size-4 shrink-0 text-brass" strokeWidth={1.8} aria-hidden />
          <span>
            <b className="font-semibold">Számodra nem rendelhető.</b> {safety.blocked}.
          </span>
        </p>
      )}

      <div className="type-small mt-4 flex flex-col gap-2 rounded-[var(--radius-control)] bg-sand-100 px-3.5 py-3 text-ink-soft" data-allergen-facts>
        <dl className="flex flex-col gap-2">
        <div>
          <dt className="inline font-semibold text-ink">Allergének (összetevőként): </dt>
          <dd className="inline">
            {safety.allergens.length > 0
              ? allergenList(safety.allergens)
              : safety.allergenDataMissing
                ? "egy összetevő allergénadata hiányzik"
                : "a rögzített összetevők között a 14 fő allergén egyike sem szerepel"}
          </dd>
        </div>
        <div>
          <dt className="inline font-semibold text-ink">Nyomokban tartalmazhat: </dt>
          <dd className="inline">{safety.mayContain.length > 0 ? allergenList(safety.mayContain) : "nincs rögzített bejegyzés"}</dd>
        </div>
        </dl>
        {safety.crossContactUnassessed && (
          <p className="flex gap-2 font-medium text-[#5f4718]" data-unassessed>
            <TriangleAlert className="mt-px size-4 shrink-0 text-brass" strokeWidth={1.8} aria-hidden />
            <span>
              <b className="font-semibold">Keresztszennyeződési kockázat: nincs felmérve.</b> {UNASSESSED_GUEST_TEXT}
            </span>
          </p>
        )}
        {safety.warnings
          .filter((w) => w !== UNASSESSED_WARNING)
          .map((w) => (
            <div key={w} className="text-[#5f4718]" data-dish-warning>
              {w}
            </div>
          ))}
        <p className="text-muted">Konyhánkban mind a 14 fő allergénnel dolgozunk, ezért allergénmentességet nem tudunk garantálni.</p>
      </div>
    </>
  );
}
