"use client";

import { useState, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, Info } from "lucide-react";
import { Sheet } from "@/components/app/Sheet";
import { Button } from "@/components/ui/Button";
import { MealImage } from "@/components/meals/MealImage";
import { MEAL_SLOTS, dayLabel, slotLabel } from "@/data/meal-plan";
import { ALLERGEN_LABEL } from "@/lib/admin-labels";
import { dayKeyOf } from "@/lib/ordering/calendar";
import { formatDateShort, formatFt } from "@/lib/format";
import type { MealSlot } from "@/lib/types";
import type { Dish } from "@/server/dal/orders";
import { cn } from "@/lib/cn";
import { DishDetails } from "./DishDetails";
import { SourceTag } from "./SourceTag";

/** What the guest asked for one meal: the diet's meal, or a dish of the menu. */
export type Pick = { source: "terv" } | { source: "etlap"; recipeId: number };
export type DayPicks = Partial<Record<MealSlot, Pick>>;

/** A dish can be put in the basket: allowed by the allergy rules and priced. */
export const orderable = (d: Dish | undefined): boolean => !!d && d.blocked === null && d.unavailable === null && d.price !== null;

type View = { kind: "day" } | { kind: "menu"; slot: MealSlot } | { kind: "dish"; dish: Dish; choose: boolean };

/**
 * One day of the order (approved plan, screens 1, 2, 4, 5 and 6). The choice goes day → meal → dish
 * inside this one sheet, with a back button; no new window opens. A menu dish is chosen only from its
 * details ("Ezt kérem"), so its allergens are always seen first.
 */
export function LiveDaySheet({
  date,
  deadline,
  picks,
  dietMeal,
  menu,
  taken,
  severe,
  severeText,
  severeAccepted,
  onSevereAccepted,
  onSet,
  onRemoveDay,
  onClose,
}: {
  date: string | null;
  deadline: string;
  picks: DayPicks;
  /** The diet's meal for this day and meal, if the guest has one. */
  dietMeal: (slot: MealSlot) => Dish | undefined;
  menu: Record<MealSlot, Dish[]>;
  /** Meals of this day already ordered earlier. */
  taken: (slot: MealSlot) => boolean;
  /** The guest has a severe allergy: a menu dish needs the separate confirmation. */
  severe: boolean;
  severeText: string;
  severeAccepted: boolean;
  onSevereAccepted: (v: boolean) => void;
  onSet: (slot: MealSlot, pick: Pick | null) => void;
  onRemoveDay: () => void;
  onClose: () => void;
}) {
  const [view, setView] = useState<View>({ kind: "day" });
  const when = date ? `${dayLabel(dayKeyOf(date))}, ${formatDateShort(date)}` : "";

  const dishOf = (slot: MealSlot, pick: Pick | undefined) =>
    pick?.source === "terv" ? dietMeal(slot) : pick?.source === "etlap" ? menu[slot].find((d) => d.recipeId === pick.recipeId) : undefined;
  const chosen = MEAL_SLOTS.map((s) => dishOf(s.id, picks[s.id])).filter((d): d is Dish => !!d);
  const subtotal = chosen.reduce((s, d) => s + (d.price ?? 0), 0);
  // The day's subtotal swells once when it changed since the guest last saw this day's list (a meal added
  // from the menu or toggled); the footer is rebuilt per view, so the count lives here. A new day starts still.
  const [seen, setSeen] = useState({ date, subtotal, bumps: 0 });
  if (seen.date !== date) setSeen({ date, subtotal, bumps: 0 });
  else if (view.kind === "day" && seen.subtotal !== subtotal) setSeen({ date, subtotal, bumps: seen.bumps + 1 });
  const close = () => {
    setView({ kind: "day" });
    onClose();
  };
  const back = () => setView(view.kind === "dish" && view.choose ? { kind: "menu", slot: view.dish.slot } : { kind: "day" });

  let footer: ReactNode;
  if (view.kind === "dish" && view.choose) {
    const d = view.dish;
    const ready = orderable(d) && (!severe || severeAccepted);
    footer = (
      <Button
        className="w-full"
        disabled={!ready}
        onClick={() => {
          onSet(d.slot, { source: "etlap", recipeId: d.recipeId! });
          setView({ kind: "day" });
        }}
      >
        <Check className="size-[18px]" aria-hidden />
        Ezt kérem{d.price !== null ? ` · ${formatFt(d.price)}` : ""}
      </Button>
    );
  } else if (view.kind === "day") {
    footer = (
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="type-small text-muted">{chosen.length} / 5 étkezés</p>
          <p className="type-title text-ink tabular">
            <span key={seen.bumps} data-bump={seen.bumps > 0 || undefined} className={cn("inline-block origin-left", seen.bumps > 0 && "animate-bump")}>
              {formatFt(subtotal)}
            </span>
          </p>
        </div>
        <Button onClick={close} className="min-w-28">
          Kész
        </Button>
      </div>
    );
  }

  return (
    <Sheet open={date !== null} onClose={close} title={when} description={view.kind === "day" && deadline ? `Rendelhető eddig: ${deadline}` : undefined} footer={footer}>
      {view.kind !== "day" && (
        <button type="button" onClick={back} className="press -ml-2 mb-3 flex items-center gap-1 rounded-full py-1.5 pl-1 pr-3 type-small font-medium text-forest-800 hover:bg-forest-50">
          <ChevronLeft className="size-[18px]" strokeWidth={1.75} aria-hidden />
          {view.kind === "menu" ? "Vissza a naphoz" : view.choose ? `${slotLabel(view.dish.slot)} az étlapról` : "Vissza a naphoz"}
        </button>
      )}

      {view.kind === "day" && date && (
        <DayView
          picks={picks}
          dietMeal={dietMeal}
          dishOf={dishOf}
          taken={taken}
          onSet={onSet}
          onMenu={(slot) => setView({ kind: "menu", slot })}
          onDetails={(dish) => setView({ kind: "dish", dish, choose: false })}
          onRemoveDay={() => {
            onRemoveDay();
            close();
          }}
        />
      )}

      {view.kind === "menu" && <MenuView slot={view.slot} dishes={menu[view.slot]} picked={picks[view.slot]} onOpen={(dish) => setView({ kind: "dish", dish, choose: true })} />}

      {view.kind === "dish" && (
        <>
          <DishDetails dish={view.dish} when={when} />
          {view.choose && severe && orderable(view.dish) && (
            <label className="press mt-5 flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] bg-brass-light px-3.5 py-3 type-small text-[#5f4718] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-forest-700">
              <input type="checkbox" checked={severeAccepted} onChange={(e) => onSevereAccepted(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-forest-800)]" />
              <span>
                <b className="font-semibold">Súlyos allergia – külön megerősítés.</b> {severeText}
              </span>
            </label>
          )}
        </>
      )}
    </Sheet>
  );
}

function DayView({
  picks,
  dietMeal,
  dishOf,
  taken,
  onSet,
  onMenu,
  onDetails,
  onRemoveDay,
}: {
  picks: DayPicks;
  dietMeal: (slot: MealSlot) => Dish | undefined;
  dishOf: (slot: MealSlot, pick: Pick | undefined) => Dish | undefined;
  taken: (slot: MealSlot) => boolean;
  onSet: (slot: MealSlot, pick: Pick | null) => void;
  onMenu: (slot: MealSlot) => void;
  onDetails: (dish: Dish) => void;
  onRemoveDay: () => void;
}) {
  const hasDiet = MEAL_SLOTS.some((s) => dietMeal(s.id));
  return (
    <>
      <ul>
        {MEAL_SLOTS.map(({ id: slot, time, label }) => {
          const pick = picks[slot];
          const dish = dishOf(slot, pick);
          const plan = dietMeal(slot);
          const shown = dish ?? plan;
          const on = !!dish;
          const isTaken = taken(slot);
          const planBlocked = !pick && plan && !orderable(plan) ? (plan.blocked ?? (plan.unavailable && `Most nem rendelhető: ${plan.unavailable}`) ?? plan.priceIssue) : null;
          const toggle = () => onSet(slot, on ? null : orderable(plan) ? { source: "terv" } : null);
          const canToggle = !isTaken && (on || orderable(plan));
          return (
            <li key={slot} data-slot={slot} className="border-b border-sand-200 last:border-0">
              <div className="flex items-center gap-3.5 py-3">
                <button
                  type="button"
                  disabled={!canToggle && !(!plan && !isTaken)}
                  onClick={() => (canToggle ? toggle() : onMenu(slot))}
                  aria-pressed={canToggle ? on : undefined}
                  data-haptic="select"
                  className="press flex min-w-0 flex-1 items-center gap-3.5 text-left disabled:cursor-default"
                >
                  <MealImage src={undefined} alt="" slot={slot} sizes="56px" className={cn("size-16 shrink-0 rounded-2xl transition-opacity duration-150", (!on || isTaken) && "opacity-45")} />
                  <span className="min-w-0 flex-1">
                    <span className="type-small flex flex-wrap items-center gap-x-2 gap-y-1 text-muted">
                      {time} · {label}
                      {dish && <SourceTag source={dish.source} />}
                    </span>
                    {isTaken ? (
                      <span className="type-body mt-0.5 block font-medium leading-snug text-muted">Már megrendelted erre a napra</span>
                    ) : shown ? (
                      <span className={cn("type-body mt-0.5 block font-medium leading-snug", on ? "text-ink" : "text-muted line-through decoration-sand-300")}>{shown.name}</span>
                    ) : (
                      <span className="type-body mt-0.5 flex items-center gap-1 font-medium text-forest-800">
                        Válassz az étlapról <ChevronRight className="size-4" aria-hidden />
                      </span>
                    )}
                    {!isTaken && dish && dish.price !== null && <span className="type-small mt-0.5 block text-ink-soft tabular">{formatFt(dish.price)}</span>}
                    {!isTaken && planBlocked && <span className="type-small mt-0.5 block text-[#6b5326]">Nem rendelhető: {planBlocked}</span>}
                    {/* The allergy warnings are shown on the row itself: a plan meal can be ticked without opening its details. */}
                    {!isTaken && !planBlocked && shown && shown.blocked === null && shown.warnings.length > 0 && (
                      <span className="type-small mt-0.5 block text-[#6b5326]" data-row-warning>
                        Figyelem: {shown.warnings.join(" · ")}
                      </span>
                    )}
                  </span>
                  {canToggle && (
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-7 shrink-0 items-center justify-center rounded-full border transition-colors duration-150",
                        on ? "animate-pop border-forest-800 bg-forest-800 text-cream" : "border-sand-300 bg-transparent text-transparent",
                      )}
                    >
                      <Check className="size-4" strokeWidth={2.25} />
                    </span>
                  )}
                </button>
                {shown && !isTaken && (
                  <button
                    type="button"
                    onClick={() => onDetails(shown)}
                    aria-label={`${shown.name} – részletek és allergének`}
                    className="press flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-sand-100 hover:text-ink"
                  >
                    <Info className="size-[18px]" strokeWidth={1.6} aria-hidden />
                  </button>
                )}
              </div>
              {!isTaken && shown && (!on || dish?.source === "etlap") && (
                <button type="button" onClick={() => onMenu(slot)} className="press -mt-1.5 mb-3 ml-[4.9rem] flex items-center gap-0.5 type-small font-medium text-forest-800 hover:underline">
                  {dish?.source === "etlap" ? "Másik étel az étlapról" : plan ? "Helyette az étlapról" : "Válassz az étlapról"}
                  <ChevronRight className="size-3.5" aria-hidden />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="type-small mt-4 text-muted">
        {hasDiet
          ? "Az ételeket és a mennyiségeket az edződ étrendje adja, ezeken nem lehet változtatni – csak azt, mely étkezéseket kéred. Egy-egy étkezést az étlapról is kérhetsz helyette."
          : "Minden étkezéshez egy ételt választhatsz az étlapról. A ki nem választott étkezés kimarad a rendelésből."}
      </p>
      <button type="button" onClick={onRemoveDay} className="press type-body mt-5 font-medium text-danger hover:underline">
        Nap eltávolítása a rendelésből
      </button>
    </>
  );
}

/** The menu for one meal: what the guest may order first, then – dimmed, with the reason – what not. */
function MenuView({ slot, dishes, picked, onOpen }: { slot: MealSlot; dishes: Dish[]; picked: Pick | undefined; onOpen: (d: Dish) => void }) {
  const ok = dishes.filter(orderable);
  const no = dishes.filter((d) => !orderable(d));
  const row = (d: Dish, dim: boolean) => (
    <li key={d.recipeId} className="border-b border-sand-200/70 last:border-0">
      <button type="button" onClick={() => onOpen(d)} data-recipe={d.recipeId} className={cn("press flex w-full items-center gap-3 py-3 text-left", dim && "opacity-55")}>
        <MealImage src={undefined} alt="" slot={slot} sizes="48px" className="size-12 shrink-0 rounded-xl" />
        <span className="min-w-0 flex-1">
          <span className="type-body block font-medium leading-snug text-ink">
            {d.name}
            {picked?.source === "etlap" && picked.recipeId === d.recipeId && <Check className="ml-1.5 inline size-4 text-forest-800" aria-label="kiválasztva" />}
          </span>
          <span className="type-small block text-muted">
            {dim
              ? (d.blocked ?? d.priceIssue)
              : d.allergens.length > 0
                ? `Tartalmaz: ${d.allergens.map((a) => ALLERGEN_LABEL[a].toLowerCase()).join(", ")}`
                : "Allergén összetevő nincs rögzítve"}
          </span>
          {!dim && d.warnings.length > 0 && (
            <span className="type-small block text-[#6b5326]" data-row-warning>
              Figyelem: {d.warnings.join(" · ")}
            </span>
          )}
        </span>
        <span className="type-small shrink-0 font-medium text-ink tabular">{d.price !== null ? formatFt(d.price) : "—"}</span>
        <ChevronRight className="size-4 shrink-0 text-sand-300" aria-hidden />
      </button>
    </li>
  );
  return (
    <section aria-label={`${slotLabel(slot)} az étlapról`}>
      <h3 className="type-title text-ink">{slotLabel(slot)} az étlapról</h3>
      <p className="type-small mt-1 text-muted">Koppints egy ételre: az allergének, az összetevők és az ár után választhatod ki.</p>
      {dishes.length === 0 && <p className="type-body mt-4 text-muted">Ehhez az étkezéshez most nincs étel az étlapon.</p>}
      {ok.length > 0 && <ul className="mt-2">{ok.map((d) => row(d, false))}</ul>}
      {no.length > 0 && (
        <>
          <h4 className="eyebrow mt-6">Számodra nem rendelhető</h4>
          <ul className="mt-1">{no.map((d) => row(d, true))}</ul>
        </>
      )}
    </section>
  );
}
