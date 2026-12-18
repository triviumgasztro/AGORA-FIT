import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { orderedDay, SLOT_ORDER } from "@/lib/ordering/live";
import { DayCell } from "@/components/order/OrderParts";
import type { MealSlot } from "@/lib/types";

/*
 * The calendar marks a day on which everything orderable is already ordered (2026-12-18): it says so, and it cannot be
 * picked again. Before, such a day looked like any open day and opened an empty sheet.
 */

const date = "2026-12-21";
const all = new Set<MealSlot>(SLOT_ORDER);
const taken = (...slots: MealSlot[]) => new Set(slots.map((s) => `${date}|${s}`));

describe("orderedDay", () => {
  it("full only when every meal that could be ordered is ordered", () => {
    expect(orderedDay(date, taken(), () => true)).toEqual({ count: 0, full: false });
    expect(orderedDay(date, taken("reggeli", "ebed"), () => true)).toEqual({ count: 2, full: false });
    expect(orderedDay(date, taken(...SLOT_ORDER), () => true)).toEqual({ count: 5, full: true });
    // Meals with nothing orderable (no diet meal, nothing allowed on the menu) do not keep the day open.
    expect(orderedDay(date, taken("reggeli", "ebed", "vacsora"), (s) => ["reggeli", "ebed", "vacsora"].includes(s))).toEqual({ count: 3, full: true });
    // A day with nothing ordered is not "ordered", even if nothing can be ordered.
    expect(orderedDay(date, taken(), () => false)).toEqual({ count: 0, full: false });
    // Other days' orders do not count.
    expect(orderedDay("2026-12-22", taken(...all), () => true)).toEqual({ count: 0, full: false });
  });
});

describe("DayCell", () => {
  const day = { date, deadline: "2026-12-19", status: "nyitott" as const };
  const render = (ordered?: { count: number; full: boolean }, chosen = false) =>
    renderToStaticMarkup(createElement(DayCell, { day, today: "2026-12-18", mealCount: chosen ? 2 : 0, chosen, onPress: () => {}, ordered }));

  it("a fully ordered day is marked, says why and cannot be pressed", () => {
    const html = render({ count: 5, full: true });
    expect(html).toContain('data-state="ordered"');
    expect(html).toContain("disabled");
    expect(html).toContain("már megrendelve – erre a napra nem adható le újabb rendelés");
    expect(html).toContain("data-ordered-mark");
  });

  it("a partly ordered day stays open and says what is ordered; an untouched day is unchanged", () => {
    const part = render({ count: 2, full: false });
    expect(part).toContain('data-state="open"');
    expect(part).not.toContain("disabled");
    expect(part).toContain("2 étkezés már megrendelve, a többi még rendelhető");
    const plain = render(undefined);
    expect(plain).toContain('data-state="open"');
    expect(plain).toContain("nincs kiválasztva");
    expect(plain).not.toContain("data-ordered-mark");
    expect(render({ count: 0, full: false }, true)).toContain('data-state="chosen"');
  });
});
