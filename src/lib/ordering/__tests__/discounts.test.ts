import { describe, expect, it } from "vitest";
import { calculateDiscounts, type DiscountRule, type DiscountSettings, type PricedLine } from "../discounts";
import { DISCOUNT_RULES, DISCOUNT_SETTINGS } from "@/data/discounts";
import { addDays } from "../calendar";

const TODAY = "2026-12-07";
const line = (date: string, price: number, ingredientCost: number | null = null): PricedLine => ({
  date,
  slot: "ebed",
  price,
  ingredientCost,
});
/** n consecutive days from a Monday, one 1 000 Ft line each. */
const days = (monday: string, n: number, price = 1000, cost: number | null = null) =>
  Array.from({ length: n }, (_, i) => line(addDays(monday, i), price, cost));

const pct = (id: string, value: number, extra: Partial<DiscountRule> = {}): DiscountRule => ({
  id,
  type: "kupon",
  label: id,
  kind: "szazalek",
  value,
  active: true,
  priority: 50,
  code: id.toUpperCase(),
  ...extra,
});
const fix = (id: string, value: number, extra: Partial<DiscountRule> = {}): DiscountRule => ({
  ...pct(id, value, extra),
  kind: "fix",
  ...extra,
});
const stacking: DiscountSettings = { stackingEnabled: true, maxTotalRate: 0.25, floorAtIngredientCost: true };

describe("előre fizetett heti kedvezmény", () => {
  it.each([
    [4, 0],
    [5, 500],
    [7, 700],
  ])("%d nap egy héten → %d Ft", (n, amount) => {
    const r = calculateDiscounts({
      lines: days("2026-12-14", n),
      rules: DISCOUNT_RULES,
      settings: DISCOUNT_SETTINGS,
      requested: ["elore_fizetett"],
      today: TODAY,
    });
    expect(r.amount).toBe(amount);
  });

  it("több hétnél csak az 5+ napos hetekre jár", () => {
    const r = calculateDiscounts({
      lines: [...days("2026-12-14", 5), ...days("2026-12-21", 3)],
      rules: DISCOUNT_RULES,
      settings: DISCOUNT_SETTINGS,
      requested: ["elore_fizetett"],
      today: TODAY,
    });
    expect(r.amount).toBe(500);
    expect(r.applied[0].base).toBe(5000);
  });

  it("feltétel nélkül indokolja, miért nem jár", () => {
    const r = calculateDiscounts({
      lines: days("2026-12-14", 2),
      rules: DISCOUNT_RULES,
      settings: DISCOUNT_SETTINGS,
      requested: ["elore_fizetett"],
      today: TODAY,
    });
    expect(r.applied).toEqual([]);
    expect(r.notApplied[0].reason).toMatch(/nem felel meg/);
  });
});

describe("edzői ajánlás", () => {
  it("10% a teljes ételértékre, egyetlen napnál is", () => {
    const r = calculateDiscounts({
      lines: [line("2026-12-14", 3490)],
      rules: DISCOUNT_RULES,
      settings: DISCOUNT_SETTINGS,
      requested: ["edzoi_ajanlas"],
      today: TODAY,
    });
    expect(r.amount).toBe(349);
  });
});

describe("összevonás", () => {
  const rules = [pct("a", 0.2), pct("b", 0.1), fix("c", 300)];

  it("összevonás nélkül a vevőnek legjobbat választja (D8)", () => {
    const r = calculateDiscounts({
      lines: days("2026-12-14", 2),
      rules,
      settings: DISCOUNT_SETTINGS,
      codes: ["a", "b"],
      today: TODAY,
    });
    expect(r.applied.map((a) => a.ruleId)).toEqual(["a"]);
    expect(r.amount).toBe(400);
    expect(r.notApplied.map((n) => n.ruleId)).toEqual(["b"]);
  });

  it("összevonásnál legfeljebb 25% összesen", () => {
    const combinable = rules.map((r) => ({ ...r, combinableWith: ["kupon" as const] }));
    const r = calculateDiscounts({
      lines: days("2026-12-14", 2),
      rules: combinable,
      settings: stacking,
      codes: ["a", "b"],
      today: TODAY,
    });
    expect(r.amount).toBe(500); // 20% = 400, then 10% of the rest would be 160, capped at 100
  });

  it("csak kölcsönösen összevonható szabályok adódnak össze", () => {
    const r = calculateDiscounts({
      lines: days("2026-12-14", 2),
      rules: [pct("a", 0.1, { combinableWith: ["kupon"] }), pct("b", 0.05)],
      settings: stacking,
      codes: ["a", "b"],
      today: TODAY,
    });
    expect(r.applied.map((a) => a.ruleId)).toEqual(["a"]);
  });
});

describe("korlátok", () => {
  it("anyagköltség alá nem enged (D7)", () => {
    const r = calculateDiscounts({
      lines: days("2026-12-14", 2, 1000, 900),
      rules: [pct("a", 0.2)],
      settings: DISCOUNT_SETTINGS,
      codes: ["a"],
      today: TODAY,
    });
    expect(r.amount).toBe(200); // base 2 000, cost 1 800
  });

  it("fix kupon nem visz 0 alá", () => {
    const r = calculateDiscounts({
      lines: [line("2026-12-14", 1190)],
      rules: [fix("c", 5000)],
      settings: { ...DISCOUNT_SETTINGS, maxTotalRate: 1, floorAtIngredientCost: false },
      codes: ["c"],
      today: TODAY,
    });
    expect(r.amount).toBe(1190);
  });

  it("forintra kerekít", () => {
    const r = calculateDiscounts({
      lines: [line("2026-12-14", 1195)],
      rules: [pct("a", 0.1)],
      settings: DISCOUNT_SETTINGS,
      codes: ["a"],
      today: TODAY,
    });
    expect(r.amount).toBe(120); // 119.5 → 120
  });

  it("lejárt vagy inaktív szabály nem érvényes", () => {
    const r = calculateDiscounts({
      lines: days("2026-12-14", 2),
      rules: [pct("a", 0.1, { validTo: "2026-12-06" }), pct("b", 0.1, { active: false })],
      settings: DISCOUNT_SETTINGS,
      codes: ["a", "b"],
      today: TODAY,
    });
    expect(r.amount).toBe(0);
    expect(r.notApplied).toHaveLength(2);
  });

  it("a kód kis- és nagybetűtől független", () => {
    const r = calculateDiscounts({
      lines: days("2026-12-14", 1),
      rules: [pct("nyar", 0.1)],
      settings: DISCOUNT_SETTINGS,
      codes: [" nyar "],
      today: TODAY,
    });
    expect(r.amount).toBe(100);
  });
});
