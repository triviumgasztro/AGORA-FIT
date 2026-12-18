"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { TrainerForm } from "./TrainerForm";
import { Badge } from "@/components/admin/fields";
import { cn } from "@/lib/cn";
import { SLOT_LABEL } from "@/lib/admin-labels";
import { DAYS, DAY_LABEL, PORTION_FACTORS, SLOTS, ZERO, addNutrition, nutritionOf, parseAmount, type Day, type Per100, type Slot } from "@/lib/diet-editor";
import type { ComponentOption, EditorMeal, RecipeOption } from "@/server/dal/trainer-diets";

/*
 * The weekly diet editor (stage 4c). One day at a time: the five meals, each with its
 * amounts inside the allowed range. The day's totals against the targets are live – they
 * follow what the trainer types before it is saved. Only what the guest may have is
 * offered; the server and the database check every save again.
 */

type Edit = { base: number; value: string };
const fmt = (n: number, digits = 0) => n.toLocaleString("hu-HU", { maximumFractionDigits: digits, useGrouping: false });
const input = "h-9 w-24 rounded-[10px] border bg-white px-2 text-right text-[14px] tabular-nums outline-none focus:border-forest-600";
const select = "h-10 w-full rounded-[10px] border border-sand-200 bg-white px-3 text-[14px] text-ink outline-none focus:border-forest-600";

export function DietEditor({
  dietId,
  editable,
  target,
  meals,
  recipes,
  components,
}: {
  dietId: number;
  editable: boolean;
  target: Per100;
  meals: EditorMeal[];
  recipes: RecipeOption[];
  components: ComponentOption[];
}) {
  const [day, setDay] = useState<Day>(() => meals[0]?.day ?? "hetfo");
  const [edits, setEdits] = useState<Record<number, Edit>>({});

  /** What the input shows: the unsaved edit, unless the saved amount has changed since. */
  const valueOf = (item: { id: number; amount: number }) => {
    const e = edits[item.id];
    return e && e.base === item.amount ? e.value : fmt(item.amount, 2);
  };
  const amountOf = (item: { id: number; amount: number }) => {
    const n = parseAmount(valueOf(item));
    return Number.isFinite(n) ? n : 0;
  };
  const mealTotal = (m: EditorMeal) => m.items.reduce((s, i) => addNutrition(s, nutritionOf(i.per100, amountOf(i))), ZERO);
  const dayTotal = (d: Day) => meals.filter((m) => m.day === d).reduce((s, m) => addNutrition(s, mealTotal(m)), ZERO);
  const pending = meals.some((m) => m.items.some((i) => edits[i.id] && edits[i.id].base === i.amount && parseAmount(edits[i.id].value) !== i.amount));

  const totals = dayTotal(day);
  const dayMeals = meals.filter((m) => m.day === day);

  return (
    <div className="flex flex-col gap-5">
      <div role="tablist" aria-label="A hét napjai" className="grid grid-cols-7 gap-1.5">
        {DAYS.map((d) => {
          const kcal = dayTotal(d).kcal;
          const count = meals.filter((m) => m.day === d).length;
          return (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={d === day}
              onClick={() => setDay(d)}
              className={cn(
                "press flex flex-col items-center rounded-[12px] border px-1 py-2 text-center",
                d === day ? "border-forest-700 bg-forest-800 text-cream" : "border-sand-200 bg-white text-ink hover:border-forest-600",
              )}
            >
              <span className="text-[12.5px] font-semibold">
                <span className="sm:hidden">{DAY_LABEL[d].slice(0, 2)}</span>
                <span className="hidden sm:inline">{DAY_LABEL[d]}</span>
              </span>
              <span className={cn("text-[11.5px] tabular-nums", d === day ? "text-cream/80" : "text-muted")}>{count ? `${fmt(kcal)} kcal` : "üres"}</span>
            </button>
          );
        })}
      </div>

      <DayTotals totals={totals} target={target} pending={pending} />

      {SLOTS.map((slot) => {
        const meal = dayMeals.find((m) => m.slot === slot);
        return (
          <section key={slot} className="rounded-[var(--radius-card)] border border-sand-200 bg-white p-4" aria-label={`${DAY_LABEL[day]} – ${SLOT_LABEL[slot]}`}>
            <p className="eyebrow">{SLOT_LABEL[slot]}</p>
            {meal ? (
              <MealCard
                key={meal.id}
                meal={meal}
                editable={editable}
                components={components}
                valueOf={valueOf}
                total={mealTotal(meal)}
                onAmount={(item, value) => setEdits((e) => ({ ...e, [item.id]: { base: item.amount, value } }))}
              />
            ) : editable ? (
              <AddMeal dietId={dietId} day={day} slot={slot} recipes={recipes} components={components} />
            ) : (
              <p className="mt-1 text-[13.5px] text-muted">Nincs étel.</p>
            )}
          </section>
        );
      })}

      {editable && dayMeals.length > 0 && (
        <section className="rounded-[var(--radius-card)] border border-sand-200 bg-paper p-4">
          <p className="text-[13.5px] font-semibold text-ink">{DAY_LABEL[day]} másolása</p>
          <p className="text-[12.5px] text-muted">A kijelölt napokra átmásolja ennek a napnak az ételeit; ahol egy étkezés már foglalt, azt nem írja felül.</p>
          <TrainerForm op="diet.copyDay" hidden={{ id: dietId, from: day }} submitLabel="Másolás" variant="secondary" layout="inline" className="mt-3">
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {DAYS.filter((d) => d !== day).map((d) => (
                <label key={d} className="flex min-h-6 items-center gap-1.5 text-[13.5px]">
                  <input type="checkbox" name="to" value={d} className="size-4 accent-forest-700" /> {DAY_LABEL[d]}
                </label>
              ))}
            </div>
          </TrainerForm>
        </section>
      )}
    </div>
  );
}

function DayTotals({ totals, target, pending }: { totals: Per100; target: Per100; pending: boolean }) {
  const rows = [
    ["Energia", totals.kcal, target.kcal, "kcal"],
    ["Fehérje", totals.protein, target.protein, "g"],
    ["Szénhidrát", totals.carbs, target.carbs, "g"],
    ["Zsír", totals.fat, target.fat, "g"],
  ] as const;
  return (
    <section aria-label="A nap összesítése" className="rounded-[var(--radius-card)] border border-sand-200 bg-white p-4">
      <div className="grid gap-4 sm:grid-cols-4">
        {rows.map(([label, value, goal, unit]) => {
          const ratio = goal > 0 ? value / goal : 0;
          const tone = goal === 0 ? "bg-sand-300" : ratio < 0.9 ? "bg-brass" : ratio > 1.1 ? "bg-danger" : "bg-forest-600";
          return (
            <div key={label}>
              <p className="flex items-baseline justify-between text-[12.5px] text-muted">
                <span>{label}</span>
                <span className="tabular-nums" data-testid={`total-${unit === "kcal" ? "kcal" : label}`}>
                  <span className="font-semibold text-ink">{fmt(value)}</span> / {fmt(goal)} {unit}
                </span>
              </p>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-sand-100" role="meter" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.round(value)} aria-label={label}>
                <div className={cn("h-full rounded-full transition-[width]", tone)} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-[12px] text-muted">
        {pending ? "Élő összesítés, a még nem mentett mennyiségekkel együtt." : "A nap összesítése a napi célokhoz képest (±10% zöld)."}
      </p>
    </section>
  );
}

function Verdict({ verdict }: { verdict: EditorMeal["verdict"] }) {
  if (verdict.blocked) {
    return (
      <p role="alert" className="mt-2 flex items-start gap-2 rounded-[10px] bg-danger-light px-3 py-2 text-[13px] text-danger">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        Ez az étel már nem adható a vendégnek ({verdict.blocked}). Töröld, és válassz helyette másikat.
      </p>
    );
  }
  if (verdict.warnings.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-col gap-1 rounded-[10px] bg-brass-light px-3 py-2 text-[13px] text-[#5f4718]">
      {verdict.warnings.map((w) => (
        <li key={w} className="flex items-start gap-2">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden /> {w}
        </li>
      ))}
    </ul>
  );
}

function MealCard({
  meal,
  editable,
  components,
  valueOf,
  total,
  onAmount,
}: {
  meal: EditorMeal;
  editable: boolean;
  components: ComponentOption[];
  valueOf: (item: { id: number; amount: number }) => string;
  total: Per100;
  onAmount: (item: { id: number; amount: number }, value: string) => void;
}) {
  const formId = `meal-${meal.id}`;
  const composed = meal.kind === "osszeallitott";
  const addable = components.filter((c) => !c.verdict.blocked && !meal.items.some((i) => i.ingredientId === c.ingredientId));
  return (
    <div className="mt-1">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        {composed && editable ? (
          <input
            form={formId}
            name="name"
            defaultValue={meal.name}
            aria-label="Az étel neve"
            className="h-9 min-w-0 flex-1 rounded-[10px] border border-sand-200 px-2 text-[15px] font-semibold text-ink outline-none focus:border-forest-600"
          />
        ) : (
          <h3 className="text-[15px] font-semibold text-ink">{meal.name}</h3>
        )}
        <span className="flex items-center gap-2 text-[12.5px] text-muted">
          <Badge>{composed ? "összeállított" : `recept · ${fmt(meal.portionFactor, 2)}× adag`}</Badge>
          <span className="tabular-nums">
            {fmt(total.kcal)} kcal · F {fmt(total.protein)} · Sz {fmt(total.carbs)} · Zs {fmt(total.fat)} g
          </span>
        </span>
      </div>
      {meal.problem && (
        <p role="alert" className="mt-2 flex items-start gap-2 rounded-[10px] bg-danger-light px-3 py-2 text-[13px] text-danger" data-meal-problem>
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          Ez az étkezés most nem rendelhető: {meal.problem}. Cseréld le, vagy válaszd ki újra a receptet – addig az étrend sem tehető közzé.
        </p>
      )}
      <Verdict verdict={meal.verdict} />

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[520px] text-[13.5px]">
          <thead className="text-left text-[12px] text-muted">
            <tr>
              <th className="py-1 pr-2 font-medium">Összetevő</th>
              <th className="py-1 pr-2 text-right font-medium">Mennyiség</th>
              <th className="py-1 pr-2 font-medium">Megengedett</th>
              <th className="py-1 pr-2 text-right font-medium">kcal</th>
              {composed && editable && <th />}
            </tr>
          </thead>
          <tbody>
            {meal.items.map((i) => {
              const v = parseAmount(valueOf(i));
              const out = !Number.isFinite(v) || v < i.min - 1e-9 || v > i.max + 1e-9;
              return (
                <tr key={i.id} className="border-t border-sand-100">
                  <td className="py-1.5 pr-2">{i.name}</td>
                  <td className="py-1.5 pr-2 text-right whitespace-nowrap">
                    {editable ? (
                      <input
                        form={formId}
                        name={`amount_${i.id}`}
                        inputMode="decimal"
                        aria-label={`${i.name} mennyisége (${i.unit})`}
                        aria-invalid={out}
                        value={valueOf(i)}
                        onChange={(e) => onAmount(i, e.target.value)}
                        className={cn(input, out ? "border-danger text-danger" : "border-sand-200")}
                      />
                    ) : (
                      <span className="tabular-nums">{fmt(i.amount, 2)}</span>
                    )}{" "}
                    <span className="text-muted">{i.unit}</span>
                  </td>
                  <td className={cn("py-1.5 pr-2 tabular-nums whitespace-nowrap", out ? "text-danger" : "text-muted")}>
                    {i.min === i.max ? `${fmt(i.min, 2)} ${i.unit} (rögzített)` : `${fmt(i.min, 2)}–${fmt(i.max, 2)} ${i.unit}`}
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{fmt(nutritionOf(i.per100, Number.isFinite(v) ? v : 0).kcal)}</td>
                  {composed && editable && (
                    <td className="py-1.5 text-right">
                      {meal.items.length > 1 && (
                        <TrainerForm op="component.remove" hidden={{ id: i.id }} submitLabel="Törlés" variant="link" layout="inline" />
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editable && (
        <div className="mt-3 flex flex-wrap items-start gap-x-6 gap-y-3">
          <TrainerForm id={formId} op="meal.update" hidden={{ id: meal.id }} submitLabel="Mennyiségek mentése" layout="inline" />
          {!composed && (
            <TrainerForm op="meal.portion" hidden={{ id: meal.id }} submitLabel="Adag módosítása" variant="secondary" layout="inline">
              <select name="portionFactor" defaultValue={String(meal.portionFactor)} aria-label="Adagszorzó" className={cn(select, "w-28")}>
                {PORTION_FACTORS.map((f) => (
                  <option key={f} value={f}>
                    {fmt(f, 2)}× adag
                  </option>
                ))}
              </select>
            </TrainerForm>
          )}
          <TrainerForm op="meal.remove" hidden={{ id: meal.id }} submitLabel="Étel törlése" variant="danger" layout="inline" confirm={`Törlöd: ${meal.name}?`} />
        </div>
      )}

      {editable && (
        <details className="mt-3 rounded-lg border border-sand-200 px-3 py-2">
          <summary className="min-h-6 cursor-pointer text-[13.5px] font-semibold text-forest-800">Másolás más napokra</summary>
          <p className="mt-1 text-[12.5px] text-muted">
            Ugyanebbe az étkezésbe ({SLOT_LABEL[meal.slot]}) másolja az ételt a mennyiségekkel és az adaggal együtt; ahol már van étel, azt nem írja felül.
          </p>
          <TrainerForm op="meal.copy" hidden={{ id: meal.id }} submitLabel="Étel másolása" variant="secondary" layout="inline" className="mt-2">
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {DAYS.filter((d) => d !== meal.day).map((d) => (
                <label key={d} className="flex min-h-6 items-center gap-1.5 text-[13.5px]">
                  <input type="checkbox" name="to" value={d} className="size-4 accent-forest-700" /> {DAY_LABEL[d]}
                </label>
              ))}
            </div>
          </TrainerForm>
        </details>
      )}

      {editable && composed && (
        <TrainerForm op="component.add" hidden={{ mealId: meal.id }} submitLabel="Összetevő hozzáadása" variant="secondary" layout="inline" className="mt-3" resetOnSuccess>
          <ComponentPicker options={addable} />
        </TrainerForm>
      )}
    </div>
  );
}

function ComponentPicker({ options }: { options: ComponentOption[] }) {
  const [pick, setPick] = useState(options[0]?.ingredientId ?? 0);
  const chosen = options.find((o) => o.ingredientId === pick);
  if (options.length === 0) return <p className="text-[13px] text-muted">Nincs több hozzáadható önálló összetevő a kínálatodban.</p>;
  return (
    <>
      <select name="ingredientId" value={pick} onChange={(e) => setPick(Number(e.target.value))} aria-label="Összetevő" className={cn(select, "w-60")}>
        {options.map((o) => (
          <option key={o.ingredientId} value={o.ingredientId}>
            {o.name}
          </option>
        ))}
      </select>
      <input name="amount" inputMode="decimal" required aria-label="Mennyiség" placeholder={chosen ? `${fmt(chosen.min)}–${fmt(chosen.max)} ${chosen.unit}` : ""} className={cn(input, "w-32 border-sand-200")} />
    </>
  );
}

function Blocked({ items }: { items: { key: number; name: string; reason: string }[] }) {
  if (items.length === 0) return null;
  return (
    <details className="mt-2 text-[12.5px] text-muted">
      <summary className="-my-1.5 cursor-pointer py-1.5">{items.length} étel nem adható ennek a vendégnek – miért?</summary>
      <ul className="mt-1 flex flex-col gap-0.5">
        {items.map((b) => (
          <li key={b.key}>
            {b.name}: {b.reason}
          </li>
        ))}
      </ul>
    </details>
  );
}

function AddMeal({ dietId, day, slot, recipes, components }: { dietId: number; day: Day; slot: Slot; recipes: RecipeOption[]; components: ComponentOption[] }) {
  const [mode, setMode] = useState<"recept" | "osszeallitott">("recept");
  const allowed = useMemo(
    () => recipes.filter((r) => !r.verdict.blocked).sort((a, b) => Number(b.slot === slot) - Number(a.slot === slot) || a.name.localeCompare(b.name, "hu")),
    [recipes, slot],
  );
  const [recipeId, setRecipeId] = useState(allowed[0]?.id ?? 0);
  const [factor, setFactor] = useState(1);
  const recipe = allowed.find((r) => r.id === recipeId);
  const usable = components.filter((c) => !c.verdict.blocked);
  const nothing = allowed.length === 0 && usable.length === 0;

  return (
    <div className="mt-2">
      <div className="flex gap-1.5" role="radiogroup" aria-label="Étel típusa">
        {(
          [
            ["recept", "Recept a kínálatból"],
            ["osszeallitott", "Összeállított étel"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            onClick={() => setMode(value)}
            className={cn("press rounded-full px-3 py-1 text-[12.5px] font-medium", mode === value ? "bg-forest-800 text-cream" : "bg-sand-100 text-ink-soft")}
          >
            {label}
          </button>
        ))}
      </div>
      {nothing && <p className="mt-2 text-[13.5px] text-muted">A kínálatodban nincs olyan étel, amely ennek a vendégnek adható.</p>}

      {mode === "recept" ? (
        <>
          {allowed.length > 0 && (
            <TrainerForm op="meal.recipe" hidden={{ dietId, day, slot }} submitLabel="Hozzáadás" layout="inline" className="mt-3">
              <select name="recipeId" value={recipeId} onChange={(e) => setRecipeId(Number(e.target.value))} aria-label="Recept" className={cn(select, "w-72 max-w-full")}>
                {allowed.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({SLOT_LABEL[r.slot].toLowerCase()})
                  </option>
                ))}
              </select>
              <select name="portionFactor" value={factor} onChange={(e) => setFactor(Number(e.target.value))} aria-label="Adagszorzó" className={cn(select, "w-28")}>
                {PORTION_FACTORS.map((f) => (
                  <option key={f} value={f}>
                    {fmt(f, 2)}× adag
                  </option>
                ))}
              </select>
              {recipe && (
                <span className="self-center text-[12.5px] text-muted tabular-nums">
                  {fmt(recipe.base.kcal * factor)} kcal · F {fmt(recipe.base.protein * factor)} g
                </span>
              )}
            </TrainerForm>
          )}
          {recipe && recipe.verdict.warnings.length > 0 && <Verdict verdict={recipe.verdict} />}
          <Blocked items={recipes.filter((r) => r.verdict.blocked).map((r) => ({ key: r.id, name: r.name, reason: r.verdict.blocked! }))} />
        </>
      ) : (
        <>
          {usable.length > 0 && (
            <TrainerForm op="meal.composed" hidden={{ dietId, day, slot }} submitLabel="Hozzáadás" layout="inline" className="mt-3">
              <input name="name" required placeholder="Az étel neve, pl. Túrós zabkása" aria-label="Az étel neve" className={cn(select, "w-64 max-w-full")} />
              <ComponentPicker options={usable} />
            </TrainerForm>
          )}
          <p className="mt-2 text-[12.5px] text-muted">Az első összetevővel jön létre; a többit utána adhatod hozzá.</p>
          <Blocked items={components.filter((c) => c.verdict.blocked).map((c) => ({ key: c.ingredientId, name: c.name, reason: c.verdict.blocked! }))} />
        </>
      )}
    </div>
  );
}
