"use client";

import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, RefreshCw, Repeat2 } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Bump } from "@/components/ui/Bump";
import { Notice } from "@/components/ui/Notice";
import { cn } from "@/lib/cn";
import { haptic } from "@/lib/interaction/haptics";
import { useHaptic } from "@/lib/interaction/use-haptic";
import { formatDateRange, formatFt } from "@/lib/format";
import { ALLERGEN_LABEL, SLOT_LABEL } from "@/lib/admin-labels";
import { DAY_LABEL, type Per100 } from "@/lib/diet-editor";
import { editPlanAction } from "@/app/actions/ai";
import type { AiDayDTO, AiMealDTO, AiPlanDTO } from "@/server/dal/ai-plan";

const r0 = (n: number) => Math.round(n);
const grams = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ","));
const factorLabel = (f: number) => `${String(f).replace(".", ",")}×`;

function Macros({ n, target, className }: { n: Per100; target?: Per100; className?: string }) {
  const cell = (label: string, v: number, t?: number, unit = "g") => (
    <div className="flex flex-col">
      <span className="type-small text-muted">{label}</span>
      <span className="type-body font-semibold tabular text-ink">
        {r0(v)}
        {unit === "kcal" ? " kcal" : " g"}
      </span>
      {t !== undefined && t > 0 && (
        <span className={cn("type-small tabular", Math.abs(v - t) / t > (unit === "kcal" ? 0.05 : label === "Fehérje" ? 0.1 : 0.15) ? "text-brass-ink" : "text-muted")}>
          cél {r0(t)}
        </span>
      )}
    </div>
  );
  return (
    <div className={cn("grid grid-cols-4 gap-2", className)}>
      {cell("Energia", n.kcal, target?.kcal, "kcal")}
      {cell("Fehérje", n.protein, target?.protein)}
      {cell("Szénhidrát", n.carbs, target?.carbs)}
      {cell("Zsír", n.fat, target?.fat)}
    </div>
  );
}

type Submit = (fields: Record<string, string | number>) => void;

function MealCard({ meal, plan, submit, pending }: { meal: AiMealDTO; plan: AiPlanDTO; submit: Submit; pending: boolean }) {
  const [swapOpen, setSwapOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const options = (plan.options[meal.slot] ?? []).filter((o) => o.recipeId !== meal.recipeId);
  return (
    <article className={cn("rounded-[var(--radius-card,1rem)] border bg-white p-4", meal.blocked ? "border-brass" : "border-sand-200")} data-meal={meal.id} data-slot={meal.slot}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">{SLOT_LABEL[meal.slot]}</p>
          <h3 className="mt-1 type-body font-semibold text-ink" data-meal-name>
            {meal.name}
          </h3>
          <p className="type-small text-muted">
            <Bump value={meal.portionFactor} className="origin-left">
              {r0(meal.nutrition.kcal)} kcal · F {r0(meal.nutrition.protein)} g · Sz {r0(meal.nutrition.carbs)} g · Zs {r0(meal.nutrition.fat)} g
            </Bump>
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="type-body font-semibold tabular text-forest-800" data-meal-price>
            <Bump value={meal.portionFactor} className="origin-right">
              {meal.price !== null ? formatFt(meal.price) : "–"}
            </Bump>
          </p>
          <p className="type-small text-muted">{factorLabel(meal.portionFactor)} adag</p>
        </div>
      </div>

      {meal.blocked && (
        <p className="mt-2 type-small font-medium text-[#5f4718]" data-meal-blocked>
          {meal.blocked}
        </p>
      )}
      {meal.allergens.length > 0 && (
        <p className="mt-2 type-small text-muted">Allergének: {meal.allergens.map((a) => ALLERGEN_LABEL[a].split(" ")[0].toLowerCase()).join(", ")}</p>
      )}
      {meal.mayContain.length > 0 && (
        <p className="type-small text-muted">Nyomokban tartalmazhat: {meal.mayContain.map((a) => ALLERGEN_LABEL[a].split(" ")[0].toLowerCase()).join(", ")}</p>
      )}
      {meal.warnings.map((w) => (
        <p key={w} className="type-small text-[#5f4718]">
          {w}
        </p>
      ))}

      <button type="button" onClick={() => setDetails(!details)} className="mt-2 type-small font-medium text-forest-800 underline underline-offset-2">
        {details ? "Összetevők elrejtése" : "Összetevők"}
      </button>
      {details && (
        <ul className="mt-1.5 flex flex-col gap-0.5 type-small text-ink-soft">
          {meal.items.map((i) => (
            <li key={i.name} className="flex justify-between gap-3">
              <span>{i.name}</span>
              <span className="tabular">
                {grams(i.amount)} {i.unit}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 type-small text-ink-soft">
          Adag
          <select
            aria-label={`${SLOT_LABEL[meal.slot]} adagja`}
            value={String(meal.portionFactor)}
            disabled={pending || meal.blocked !== null}
            onChange={(e) => {
              haptic("select");
              submit({ op: "portion", mealId: meal.id, factor: e.target.value });
            }}
            className="h-9 rounded-full border border-sand-300 bg-white px-3 type-small"
            data-portion
          >
            {plan.portionFactors.map((f) => (
              <option key={f} value={String(f)}>
                {factorLabel(f)}
              </option>
            ))}
          </select>
        </label>
        <Button size="sm" variant="secondary" disabled={pending || options.length === 0} onClick={() => setSwapOpen(!swapOpen)} data-swap-open>
          <Repeat2 className="size-4" strokeWidth={1.75} aria-hidden />
          Csere
        </Button>
        <Button size="sm" variant="ghost" disabled={pending || options.length === 0} onClick={() => submit({ op: "meal", mealId: meal.id })} data-regenerate-meal>
          <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden />
          Új javaslat
        </Button>
      </div>

      {options.length === 0 && <p className="mt-2 type-small text-muted">Ebben az étkezésben most nincs más, számodra választható étel.</p>}

      {swapOpen && (
        <div className="mt-3 flex flex-col gap-2 border-t border-sand-200 pt-3" data-swap-list>
          <p className="type-small text-muted">
            Csak a számodra választható, jóváhagyott ételek. A grammokat a napod többi étkezéséhez igazítjuk.
          </p>
          {options.map((o) => (
            <button
              key={o.recipeId}
              type="button"
              disabled={pending}
              onClick={() => {
                setSwapOpen(false);
                submit({ op: "swap", mealId: meal.id, recipeId: o.recipeId });
              }}
              className="press flex items-start justify-between gap-3 rounded-[var(--radius-control)] border border-sand-200 bg-white px-3.5 py-2.5 text-left hover:border-forest-800/40"
              data-swap-option={o.recipeId}
            >
              <span className="min-w-0">
                <span className="block type-small font-semibold text-ink">{o.name}</span>
                <span className="block type-small text-muted">
                  alapadag: {r0(o.nutrition.kcal)} kcal · F {r0(o.nutrition.protein)} g
                  {o.allergens.length > 0 && ` · ${o.allergens.map((a) => ALLERGEN_LABEL[a].split(" ")[0].toLowerCase()).join(", ")}`}
                </span>
              </span>
              <span className="shrink-0 type-small font-semibold tabular text-forest-800">{o.price !== null ? formatFt(o.price) : "–"}</span>
            </button>
          ))}
        </div>
      )}
    </article>
  );
}

function DaySummary({ day, plan, children }: { day: AiDayDTO; plan: AiPlanDTO; children?: ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card,1rem)] bg-sand-100 p-4" data-day-summary>
      <div className="flex items-baseline justify-between gap-3">
        <p className="type-body font-semibold text-ink">{DAY_LABEL[day.day]} összesen</p>
        <p className="type-body font-semibold tabular text-forest-800" data-day-price>
          {formatFt(day.price)}
        </p>
      </div>
      <Macros n={day.total} target={plan.targets} className="mt-3" />
      {!day.check.ok && <p className="mt-2 type-small text-[#5f4718]">Eltérés a céltól: {day.check.problems.join(", ")}.</p>}
      {children}
    </div>
  );
}

/**
 * The guest's own plan: day by day (meals, swap, portion, new suggestion, day totals) and the week
 * (totals and prices). Every change goes to the server, which checks it and refits the grams.
 */
export function PlanEditor({ plan, orderable }: { plan: AiPlanDTO; orderable: boolean }) {
  const [state, formAction, pending] = useActionState(editPlanAction, null);
  useHaptic("warning", state && !state.ok ? state : null);
  const [view, setView] = useState<"nap" | "het">("nap");
  const firstFilled = plan.days.findIndex((d) => d.meals.length > 0);
  const [dayIdx, setDayIdx] = useState(Math.max(firstFilled, 0));
  const day = plan.days[dayIdx];

  const submit: Submit = (fields) => {
    const d = new FormData();
    d.set("dietId", String(plan.id));
    for (const [k, v] of Object.entries(fields)) d.set(k, String(v));
    startTransition(() => formAction(d));
  };
  const onActivate = (e: FormEvent) => {
    e.preventDefault();
    submit({ op: "activate" });
  };
  const blocked = plan.days.some((d) => d.meals.some((m) => m.blocked));

  return (
    <div className="flex flex-col gap-6" data-plan-editor data-status={plan.status}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="type-small text-muted">
          {plan.status === "piszkozat" ? "Piszkozat – még nem aktív" : "Aktív étrend"} · {formatDateRange(plan.validFrom, plan.validTo)} · hetente ismétlődik
        </p>
        <div className="flex rounded-full bg-sand-100 p-1" role="tablist" aria-label="Nézet">
          {(["nap", "het"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn("h-8 rounded-full px-4 type-small font-medium", view === v ? "bg-white text-ink shadow-sm" : "text-muted")}
            >
              {v === "nap" ? "Napi nézet" : "Heti nézet"}
            </button>
          ))}
        </div>
      </div>

      {state && (
        <div role={state.ok ? undefined : "alert"} data-plan-message>
          {state.ok ? (
            <Notice tone="success" signal={state}>
              {state.message}
            </Notice>
          ) : (
            <Notice tone="warning">{state.error}</Notice>
          )}
        </div>
      )}
      {pending && <p className="type-small text-muted">Mentés…</p>}

      {view === "nap" ? (
        <>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Nap">
            {plan.days.map((d, i) => (
              <button
                key={d.day}
                type="button"
                role="tab"
                aria-selected={i === dayIdx}
                onClick={() => setDayIdx(i)}
                className={cn(
                  "h-10 shrink-0 rounded-full border px-4 type-small font-medium",
                  i === dayIdx ? "border-forest-800 bg-forest-800 text-cream" : "border-sand-200 bg-white text-ink-soft",
                )}
                data-day-tab={d.day}
              >
                {DAY_LABEL[d.day].slice(0, 3)}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-3">
            {day.meals.map((m) => (
              <MealCard key={m.id} meal={m} plan={plan} submit={submit} pending={pending} />
            ))}
          </div>
          <DaySummary day={day} plan={plan}>
            <Button size="sm" variant="secondary" className="mt-3" disabled={pending} onClick={() => submit({ op: "day", day: day.day })} data-regenerate-day>
              <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden />
              Nap újratervezése
            </Button>
          </DaySummary>
        </>
      ) : (
        <div className="flex flex-col gap-3" data-week-view>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] type-small">
              <thead className="text-left text-muted">
                <tr>
                  <th className="py-2 font-medium">Nap</th>
                  <th className="py-2 font-medium">Ételek</th>
                  <th className="py-2 text-right font-medium">kcal</th>
                  <th className="py-2 text-right font-medium">F</th>
                  <th className="py-2 text-right font-medium">Sz</th>
                  <th className="py-2 text-right font-medium">Zs</th>
                  <th className="py-2 text-right font-medium">Ár</th>
                </tr>
              </thead>
              <tbody>
                {plan.days.map((d, i) => (
                  <tr key={d.day} className="border-t border-sand-200 align-top">
                    <td className="py-2">
                      <button type="button" className="font-medium text-forest-800 underline underline-offset-2" onClick={() => (setDayIdx(i), setView("nap"))}>
                        {DAY_LABEL[d.day]}
                      </button>
                    </td>
                    <td className="py-2 text-ink-soft">{d.meals.map((m) => m.name).join(" · ")}</td>
                    <td className={cn("py-2 text-right tabular", !d.check.ok && "text-brass-ink")}>{r0(d.total.kcal)}</td>
                    <td className="py-2 text-right tabular">{r0(d.total.protein)}</td>
                    <td className="py-2 text-right tabular">{r0(d.total.carbs)}</td>
                    <td className="py-2 text-right tabular">{r0(d.total.fat)}</td>
                    <td className="py-2 text-right tabular">{formatFt(d.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rounded-[var(--radius-card,1rem)] bg-sand-100 p-4" data-week-summary>
            <div className="flex items-baseline justify-between gap-3">
              <p className="type-body font-semibold text-ink">Napi átlag a héten</p>
              <p className="type-body font-semibold tabular text-forest-800" data-week-price>
                Hét: {formatFt(plan.week.price)}
              </p>
            </div>
            <Macros n={plan.week.average} target={plan.targets} className="mt-3" />
            <p className="mt-2 type-small text-muted">
              Heti összesen: {r0(plan.week.total.kcal)} kcal · F {r0(plan.week.total.protein)} g · Sz {r0(plan.week.total.carbs)} g · Zs {r0(plan.week.total.fat)} g. Az
              árak étkezésenként értendők; a csomagolás és a kiszállítás díja a rendelésnél adódik hozzá.
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3 border-t border-sand-200 pt-5">
        {plan.status === "piszkozat" ? (
          <form onSubmit={onActivate} className="flex flex-col gap-2">
            <p className="type-small text-muted">
              A mentés nem rendelés: aktiválás után a Hét nézetben látod az étrendet, és a Rendelés oldalon választhatod ki, mely napokra és étkezésekre
              rendelsz.
            </p>
            {blocked && <p className="type-small text-[#5f4718]">Előbb cseréld le a már nem választható ételeket.</p>}
            <div>
              <Button type="submit" disabled={pending || blocked} data-activate>
                Étrend mentése és aktiválása
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-3">
            {orderable && (
              <ButtonLink href="/rendeles" data-order-link>
                Rendelés ebből az étrendből
                <ArrowRight className="size-[18px]" strokeWidth={1.75} aria-hidden />
              </ButtonLink>
            )}
            <ButtonLink href="/etrend" variant="secondary">
              Hét nézet
            </ButtonLink>
          </div>
        )}
        <div>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              if (window.confirm(plan.status === "piszkozat" ? "Elveted a piszkozatot?" : "Lezárod az étrendet? A leadott rendeléseid megmaradnak.")) submit({ op: "close" });
            }}
            data-close-plan
          >
            {plan.status === "piszkozat" ? "Piszkozat elvetése" : "Étrend lezárása"}
          </Button>
        </div>
      </div>
    </div>
  );
}
