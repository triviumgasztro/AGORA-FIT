import { TriangleAlert } from "lucide-react";
import { MealImage } from "@/components/meals/MealImage";
import { MEAL_SLOTS, slotLabel } from "@/data/meal-plan";
import { ALLERGEN_LABEL } from "@/lib/admin-labels";
import { UNASSESSED_GUEST_TEXT, UNASSESSED_WARNING } from "@/lib/allergen-warnings";
import { formatFt, formatNumber } from "@/lib/format";
import type { Dish } from "@/server/dal/orders";
import { SourceTag } from "./SourceTag";

const allergenList = (list: Dish["allergens"]) => list.map((a) => ALLERGEN_LABEL[a].toLowerCase()).join(", ");

/** Values of the base portion, from the ingredients' recorded values per 100 g/ml. */
export function dishNutrition(dish: Dish) {
  return dish.items.reduce(
    (s, i) => ({
      kcal: s.kcal + (i.per100.kcal * i.amount) / 100,
      protein: s.protein + (i.per100.protein * i.amount) / 100,
      carbs: s.carbs + (i.per100.carbs * i.amount) / 100,
      fat: s.fat + (i.per100.fat * i.amount) / 100,
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  );
}

/** "120 g" or "2 db (120 g)". */
const amountText = (i: Dish["items"][number]) =>
  `${i.pieces ? `${formatNumber(i.pieces)} db (` : ""}${formatNumber(i.amount)} ${i.unit}${i.pieces ? ")" : ""}`;

/**
 * Everything the guest needs before choosing a dish (approved plan, screen 3): the allergens and the
 * "may contain" entries first, without scrolling, then the price, the values and the base portion.
 * It says only what is recorded – it never promises that a dish is free of an allergen.
 */
export function DishDetails({ dish, when }: { dish: Dish; when?: string }) {
  const n = dishNutrition(dish);
  const time = MEAL_SLOTS.find((s) => s.id === dish.slot)?.time;
  return (
    <article data-dish={dish.recipeId ?? dish.name}>
      <MealImage src={undefined} alt={dish.name} slot={dish.slot} caption sizes="(min-width: 1024px) 440px, 100vw" className="aspect-[16/9] w-full rounded-3xl" />
      <div className="px-1.5 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <SourceTag source={dish.source} />
          <p className="eyebrow">{[when, time, slotLabel(dish.slot)].filter(Boolean).join(" · ")}</p>
        </div>
        <h3 className="type-title mt-2 text-ink">{dish.name}</h3>
        {dish.description && <p className="type-small mt-1.5 leading-relaxed text-ink-soft">{dish.description}</p>}

        {dish.blocked && (
          <p role="alert" className="type-small mt-4 flex gap-2 rounded-[var(--radius-control)] bg-brass-light px-3.5 py-3 text-[#5f4718]">
            <TriangleAlert className="mt-px size-4 shrink-0 text-brass" strokeWidth={1.8} aria-hidden />
            <span>
              <b className="font-semibold">Számodra nem rendelhető.</b> {dish.blocked}.
            </span>
          </p>
        )}

        <dl className="type-small mt-4 flex flex-col gap-2 rounded-[var(--radius-control)] bg-sand-100 px-3.5 py-3 text-ink-soft">
          <div>
            <dt className="inline font-semibold text-ink">Allergének (összetevőként): </dt>
            <dd className="inline">
              {dish.allergens.length > 0
                ? allergenList(dish.allergens)
                : dish.allergenDataMissing
                  ? "egy összetevő allergénadata hiányzik"
                  : "a rögzített összetevők között a 14 fő allergén egyike sem szerepel"}
            </dd>
          </div>
          <div>
            <dt className="inline font-semibold text-ink">Nyomokban tartalmazhat: </dt>
            <dd className="inline">{dish.mayContain.length > 0 ? allergenList(dish.mayContain) : "nincs rögzített bejegyzés"}</dd>
          </div>
          {dish.crossContactUnassessed && (
            <p className="flex gap-2 font-medium text-[#5f4718]" data-unassessed>
              <TriangleAlert className="mt-px size-4 shrink-0 text-brass" strokeWidth={1.8} aria-hidden />
              <span>
                <b className="font-semibold">Keresztszennyeződési kockázat: nincs felmérve.</b> {UNASSESSED_GUEST_TEXT}
              </span>
            </p>
          )}
          {dish.warnings
            .filter((w) => w !== UNASSESSED_WARNING)
            .map((w) => (
              <div key={w} className="text-[#5f4718]" data-dish-warning>
                {w}
              </div>
            ))}
          <p className="text-muted">Konyhánkban mind a 14 fő allergénnel dolgozunk, ezért allergénmentességet nem tudunk garantálni.</p>
        </dl>

        <div className="mt-4 flex items-baseline justify-between gap-4">
          <p className="type-small text-muted">Ár (bruttó, adagonként)</p>
          <p className="type-title text-ink tabular">{dish.price !== null ? formatFt(dish.price) : "—"}</p>
        </div>
        {dish.priceIssue && <p className="type-small mt-1 text-danger">{dish.priceIssue}</p>}

        <dl className="mt-4 grid grid-cols-4 gap-1 border-y border-sand-200 py-3.5">
          {[
            [formatNumber(n.kcal), "kcal"],
            [`${formatNumber(n.protein)} g`, "fehérje"],
            [`${formatNumber(n.carbs)} g`, "szénhidrát"],
            [`${formatNumber(n.fat)} g`, "zsír"],
          ].map(([v, label]) => (
            <div key={label} className="min-w-0">
              <dd className="type-body font-medium tabular text-ink">{v}</dd>
              <dt className="type-small mt-0.5 text-muted">{label}</dt>
            </div>
          ))}
        </dl>

        <h4 className="eyebrow mt-5">{dish.source === "terv" ? "Előírt összetevők" : "Alapadag összetevői"}</h4>
        <ul className="mt-1">
          {dish.items.map((item) => (
            <li key={`${item.ingredientId}-${item.amount}`} className="type-body flex items-baseline justify-between gap-4 border-b border-sand-100 py-2.5 last:border-0">
              <span className="min-w-0 text-ink">
                {item.name}
                {item.preparation && <span className="type-small text-muted"> · {item.preparation}</span>}
              </span>
              <span className="shrink-0 font-medium tabular text-ink">{amountText(item)}</span>
            </li>
          ))}
        </ul>
        <p className="type-small mt-3 text-muted">
          {dish.source === "terv"
            ? "Az edződ előírása szerint, csere és mennyiségi módosítás nélkül készítjük."
            : "Az étlap alapadagja; az összetevőkön és a mennyiségeken nem lehet változtatni."}
        </p>
      </div>
    </article>
  );
}
