import { sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { withContext, type Tx } from "@/server/db/context";
import { ALLERGENS, type Allergen, type OrderItemSnapshot } from "@/server/db/schema";
import { contextOf, type AuthUser } from "@/server/auth/core";
import { SLOT_ORDER } from "@/lib/ordering/live";
import { todayIso } from "@/lib/ordering/calendar";
import type { MealSlot } from "@/lib/types";
import { assertRole } from "./access";

/*
 * The kitchen's daily production (package 4). Runs in the kitchen's own database role, which has no
 * table at all, only the read functions of drizzle/0007: so this module sees exactly what they return –
 * a short guest name, the order's hand-over data, the portions, the ingredients' allergen, cross-contact and
 * yield data and the recipes' recorded storage note, cross-contact risks and severe-allergy measures. No prices,
 * no addresses, no other health data. An admin may open the same view.
 *
 * Which orders are produced: only confirmed ones (visszaigazolva and later). Orders still waiting for the
 * admin's confirmation are counted separately; lines held (allergy clash, withdrawn recipe) are listed but not produced.
 */

/** The day asked for (?nap=YYYY-MM-DD), or today in Budapest. */
export function kitchenDate(raw: unknown, now: Date | number = Date.now()): string {
  return typeof raw === "string" && DATE_RE.test(raw) && !Number.isNaN(Date.parse(`${raw}T12:00:00Z`)) ? raw : todayIso(now);
}

export const PRODUCTION_STATUSES = ["visszaigazolva", "elokeszites", "elkeszult", "atadasra_var", "teljesitve"] as const;

interface Row {
  item_id: number;
  order_id: number;
  order_number: string;
  order_status: string;
  fulfilment: "kiszallitas" | "szemelyes_atvetel";
  time_slot_label: string;
  packaging: "komposztalhato" | "visszavalthato";
  guest_label: string;
  slot: MealSlot;
  meal_name: string;
  recipe_id: number | null;
  items_snapshot: OrderItemSnapshot[];
  quantity: number;
  item_status: "aktiv" | "allergia_utkozes" | "recept_visszavonva" | "lemondva";
  severe_allergens: Allergen[];
  /** 0022: when the order was placed, and when the recipe's composition last changed (admin or trainer edit). */
  placed_at: string | Date;
  recipe_changed_at: string | Date | null;
  /** The order was confirmed at some point: its cancelled lines are listed (the kitchen may have planned them). */
  confirmed: boolean;
}

interface IngredientRow {
  id: number;
  name: string;
  unit: "g" | "ml";
  allergens: Allergen[] | null;
  amount_basis: "kesz" | "nyers";
  yield_factor: string | number;
  piece_weight: string | number | null;
  category: string;
  /** „Nyomokban” risks recorded on the ingredient itself (0014): inherited by every meal using it, recipe or not. */
  traces: Allergen[];
}

interface RecipeRow {
  id: number;
  name: string;
  preparation: string;
  storage_note: string;
  shelf_life_days: number | null;
  traces: Allergen[];
  measures: { allergen: Allergen; measures: string }[];
}

export interface PortionLine {
  ingredientId: number | null;
  name: string;
  amount: number;
  unit: "g" | "ml";
  pieces?: number;
}

export interface Label {
  key: string;
  orderNumber: string;
  guestLabel: string;
  date: string;
  slot: MealSlot;
  name: string;
  /** Ingredients in descending order of weight, as on a food label; `allergen`: it contains one (printed in bold). */
  ingredients: { name: string; allergen: boolean }[];
  portionWeight: number | null;
  allergens: Allergen[];
  /** „Nyomokban” risks: the recipe's and every ingredient's own, minus what the meal contains anyway. */
  traces: Allergen[];
  /** True when an ingredient's allergen data is missing: the label must not claim anything. */
  allergenDataMissing: boolean;
  /** No recipe behind the meal: the kitchen-process cross-contact was never assessed for it (only the ingredients'). */
  crossContactUnassessed: boolean;
  storageNote: string;
  fulfilment: Row["fulfilment"];
  timeSlotLabel: string;
  copy: number;
  copies: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: string | number | null) => (v === null ? null : Number(v));
const sortAllergens = (set: Iterable<Allergen>) => ALLERGENS.filter((a) => new Set(set).has(a));
const HOLD_LABEL: Record<string, string> = { allergia_utkozes: "allergiaütközés", recept_visszavonva: "a receptet visszavonták" };

const round = (n: number, step = 1) => Math.round(n / step) * step;

async function rows<T>(tx: Tx, q: ReturnType<typeof sql>) {
  return (await tx.execute(q)).rows as unknown as T[];
}

export async function getKitchenDay(db: Database, user: AuthUser, date: string) {
  assertRole(user, "konyha", "admin");
  if (!DATE_RE.test(date)) throw new Error("Hibás dátum.");
  return withContext(db, contextOf(user), async (tx) => {
    const rowsOfDay = await rows<Row>(tx, sql`select * from kitchen_day_items(${date}::date)`);
    // 0022: lines cancelled after the order was confirmed come back too – only to be listed as "do not make".
    const isCancelled = (r: Row) => r.order_status === "lemondva" || r.item_status === "lemondva";
    const all = rowsOfDay.filter((r) => !isCancelled(r));
    const cancelled = rowsOfDay.filter((r) => isCancelled(r) && r.confirmed);
    const confirmed = all.filter((r) => (PRODUCTION_STATUSES as readonly string[]).includes(r.order_status));
    const produce = confirmed.filter((r) => r.item_status === "aktiv");
    // Held for an allergy clash or a withdrawn recipe (0018): listed, never produced.
    const held = confirmed.filter((r) => r.item_status !== "aktiv");
    const pending = all.filter((r) => r.order_status === "leadva");
    /*
     * The recipe's composition changed after the order was placed (0022): the portion is made from what was ordered
     * (the stored snapshot), but the kitchen is told, so the current recipe card is not followed blindly.
     */
    const recipeChanged = (r: Row) =>
      r.recipe_changed_at !== null && new Date(r.recipe_changed_at).getTime() > new Date(r.placed_at).getTime();

    const ingredientIds = [...new Set(all.flatMap((r) => r.items_snapshot.map((s) => s.ingredientId).filter((x): x is number => typeof x === "number")))];
    const recipeIds = [...new Set(all.map((r) => r.recipe_id).filter((x): x is number => Number.isSafeInteger(x)))];
    const ingredients = new Map(
      (ingredientIds.length ? await rows<IngredientRow>(tx, sql`select * from kitchen_ingredients(${sql.raw(`ARRAY[${ingredientIds.join(",")}]::integer[]`)})`) : []).map((i) => [i.id, i]),
    );
    const recipes = new Map(
      (recipeIds.length ? await rows<RecipeRow>(tx, sql`select * from kitchen_recipes(${sql.raw(`ARRAY[${recipeIds.join(",")}]::integer[]`)})`) : []).map((r) => [r.id, r]),
    );

    const lines = (r: Row): PortionLine[] =>
      r.items_snapshot.map((s) => {
        const ing = typeof s.ingredientId === "number" ? ingredients.get(s.ingredientId) : undefined;
        return { ingredientId: ing?.id ?? null, name: ing?.name ?? s.ingredient, amount: s.amount, unit: s.unit, pieces: s.pieces };
      });
    /*
     * What a portion contains and may contain. Contained: every snapshot ingredient's allergens. May contain:
     * the recipe's recorded risks and – for every meal, with or without a recipe – each ingredient's own.
     * A meal without a recipe has had no kitchen-process assessment: that is flagged, never read as "free".
     */
    const allergenInfo = (r: Row) => {
      const found = new Set<Allergen>();
      const traces = new Set<Allergen>();
      let missing = false;
      for (const s of r.items_snapshot) {
        const ing = typeof s.ingredientId === "number" ? ingredients.get(s.ingredientId) : undefined;
        if (!ing || ing.allergens === null) missing = true;
        for (const a of ing?.allergens ?? []) found.add(a);
        for (const a of ing?.traces ?? []) traces.add(a);
      }
      const recipe = r.recipe_id !== null ? recipes.get(r.recipe_id) : undefined;
      for (const a of recipe?.traces ?? []) traces.add(a);
      return {
        allergens: sortAllergens(found),
        traces: sortAllergens([...traces].filter((a) => !found.has(a))),
        missing,
        unassessed: r.recipe_id === null,
      };
    };
    const portionText = (r: Row) => lines(r).map((l) => `${l.name} ${l.amount} ${l.unit}${l.pieces ? ` (${l.pieces} db)` : ""}`).join(", ");

    /* --- dishes: how many of each, in which portion sizes, with what allergens */
    type Dish = {
      key: string;
      slot: MealSlot;
      name: string;
      recipeId: number | null;
      portions: number;
      variants: { portion: string; count: number }[];
      allergens: Allergen[];
      traces: Allergen[];
      allergenDataMissing: boolean;
      crossContactUnassessed: boolean;
      preparation: string;
      /** Orders whose portion was ordered before the recipe's last change (0022). */
      changedSinceOrder: string[];
    };
    const dishes = new Map<string, Dish>();
    for (const r of produce) {
      const key = `${r.slot}|${r.recipe_id ?? r.meal_name}`;
      const info = allergenInfo(r);
      const d =
        dishes.get(key) ??
        ({
          key,
          slot: r.slot,
          name: r.meal_name,
          recipeId: r.recipe_id,
          portions: 0,
          variants: [],
          allergens: [],
          traces: [],
          allergenDataMissing: false,
          crossContactUnassessed: false,
          preparation: r.recipe_id !== null ? recipes.get(r.recipe_id)?.preparation ?? "" : "",
          changedSinceOrder: [],
        } satisfies Dish);
      if (recipeChanged(r) && !d.changedSinceOrder.includes(r.order_number)) d.changedSinceOrder.push(r.order_number);
      d.portions += r.quantity;
      const text = portionText(r);
      const v = d.variants.find((x) => x.portion === text);
      if (v) v.count += r.quantity;
      else d.variants.push({ portion: text, count: r.quantity });
      d.allergens = sortAllergens([...d.allergens, ...info.allergens]);
      d.traces = sortAllergens([...d.traces, ...info.traces].filter((a) => !d.allergens.includes(a)));
      d.allergenDataMissing ||= info.missing;
      d.crossContactUnassessed ||= info.unassessed;
      dishes.set(key, d);
    }
    const dishList = [...dishes.values()].sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot) || a.name.localeCompare(b.name, "hu"));

    /* --- ingredient needs: what is portioned (cooked or raw, as the ingredient is measured) and what is needed raw */
    type Need = { key: string; ingredientId: number | null; name: string; category: string; unit: "g" | "ml"; basis: "kesz" | "nyers" | null; portioned: number; raw: number | null; pieces: number; yieldFactor: number | null };
    const needs = new Map<string, Need>();
    for (const r of produce) {
      for (const l of lines(r)) {
        const ing = l.ingredientId !== null ? ingredients.get(l.ingredientId) : undefined;
        const key = ing ? `i${ing.id}` : `n${l.name}|${l.unit}`;
        const yieldFactor = ing ? num(ing.yield_factor) : null;
        const n = needs.get(key) ?? {
          key,
          ingredientId: ing?.id ?? null,
          name: l.name,
          category: ing?.category ?? "",
          unit: l.unit,
          basis: ing?.amount_basis ?? null,
          portioned: 0,
          raw: ing && yieldFactor && yieldFactor > 0 ? 0 : null,
          pieces: 0,
          yieldFactor,
        };
        n.portioned += l.amount * r.quantity;
        if (n.raw !== null && yieldFactor) n.raw += (l.amount * r.quantity) / yieldFactor;
        n.pieces += (l.pieces ?? 0) * r.quantity;
        needs.set(key, n);
      }
    }
    const needList = [...needs.values()]
      .map((n) => ({ ...n, portioned: round(n.portioned), raw: n.raw === null ? null : round(n.raw) }))
      .sort((a, b) => a.category.localeCompare(b.category, "hu") || a.name.localeCompare(b.name, "hu"));

    /* --- severe allergies: the measures of the approved risk assessment, per portion */
    const severe = produce
      .filter((r) => r.severe_allergens.length > 0)
      .map((r) => {
        const recipe = r.recipe_id !== null ? recipes.get(r.recipe_id) : undefined;
        return {
          orderNumber: r.order_number,
          guestLabel: r.guest_label,
          slot: r.slot,
          name: r.meal_name,
          allergens: sortAllergens(r.severe_allergens),
          measures: r.severe_allergens.map((a) => ({ allergen: a, measures: recipe?.measures.find((m) => m.allergen === a)?.measures ?? null })),
        };
      });

    /* --- packing list: per order, in hand-over order */
    type Pack = {
      orderNumber: string;
      guestLabel: string;
      fulfilment: Row["fulfilment"];
      timeSlotLabel: string;
      packaging: Row["packaging"];
      items: { slot: MealSlot; name: string; quantity: number; severe: Allergen[] }[];
    };
    const packs = new Map<string, Pack>();
    for (const r of produce) {
      const p = packs.get(r.order_number) ?? {
        orderNumber: r.order_number,
        guestLabel: r.guest_label,
        fulfilment: r.fulfilment,
        timeSlotLabel: r.time_slot_label,
        packaging: r.packaging,
        items: [],
      };
      p.items.push({ slot: r.slot, name: r.meal_name, quantity: r.quantity, severe: sortAllergens(r.severe_allergens) });
      packs.set(r.order_number, p);
    }
    const packing = [...packs.values()]
      .map((p) => ({ ...p, items: p.items.sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot)) }))
      .sort((a, b) => a.fulfilment.localeCompare(b.fulfilment) || a.timeSlotLabel.localeCompare(b.timeSlotLabel) || a.orderNumber.localeCompare(b.orderNumber));

    /* --- labels: one per portion */
    const labels: Label[] = [];
    for (const r of [...produce].sort((a, b) => a.order_number.localeCompare(b.order_number) || SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot))) {
      const info = allergenInfo(r);
      const ls = lines(r);
      const weighable = ls.every((l) => l.unit === "g");
      const recipe = r.recipe_id !== null ? recipes.get(r.recipe_id) : undefined;
      for (let copy = 1; copy <= r.quantity; copy++) {
        labels.push({
          key: `${r.item_id}-${copy}`,
          orderNumber: r.order_number,
          guestLabel: r.guest_label,
          date,
          slot: r.slot,
          name: r.meal_name,
          ingredients: [...ls]
            .sort((a, b) => b.amount - a.amount)
            .map((l) => ({ name: l.name, allergen: (l.ingredientId !== null && (ingredients.get(l.ingredientId)?.allergens?.length ?? 0) > 0) || false })),
          portionWeight: weighable ? ls.reduce((s, l) => s + l.amount, 0) : null,
          allergens: info.allergens,
          traces: info.traces,
          allergenDataMissing: info.missing,
          crossContactUnassessed: info.unassessed,
          storageNote: recipe?.storage_note.trim() ?? "",
          fulfilment: r.fulfilment,
          timeSlotLabel: r.time_slot_label,
          copy,
          copies: r.quantity,
        });
      }
    }

    const bySlot = Object.fromEntries(SLOT_ORDER.map((s) => [s, produce.filter((r) => r.slot === s).reduce((n, r) => n + r.quantity, 0)])) as Record<MealSlot, number>;
    return {
      date,
      totals: {
        portions: produce.reduce((n, r) => n + r.quantity, 0),
        orders: packs.size,
        bySlot,
        pendingOrders: new Set(pending.map((r) => r.order_number)).size,
        pendingPortions: pending.reduce((n, r) => n + r.quantity, 0),
      },
      dishes: dishList,
      needs: needList,
      severe,
      held: held.map((r) => ({ orderNumber: r.order_number, guestLabel: r.guest_label, slot: r.slot, name: r.meal_name, quantity: r.quantity, reason: HOLD_LABEL[r.item_status] })),
      // 0022: cancelled after confirmation – the kitchen may have planned them; never produced.
      cancelled: cancelled.map((r) => ({
        orderNumber: r.order_number,
        guestLabel: r.guest_label,
        slot: r.slot,
        name: r.meal_name,
        quantity: r.quantity,
        reason: r.order_status === "lemondva" ? "a rendelést lemondták" : "a tételt lemondták vagy kicserélték",
      })),
      packing,
      labels,
    };
  });
}

export type KitchenDay = Awaited<ReturnType<typeof getKitchenDay>>;
