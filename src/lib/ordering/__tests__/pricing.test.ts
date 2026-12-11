import { describe, expect, it } from "vitest";
import { quoteOrder, type OrderInput, type OrderItem } from "@/lib/pricing";
import { validateOrder } from "../validate";
import { addDays } from "../calendar";
import type { MealSlot } from "@/lib/types";
import { PREPAID_UNAVAILABLE } from "../prepayment";

const TODAY = "2026-12-07";
const NOW = new Date("2026-12-07T10:00:00+01:00").getTime();
const ALL: MealSlot[] = ["reggeli", "tizorai", "ebed", "uzsonna", "vacsora"];
const week = (monday: string, n = 7, slots = ALL): OrderItem[] =>
  Array.from({ length: n }, (_, i) => addDays(monday, i)).flatMap((date) => slots.map((slot) => ({ date, slot })));

const order = (items: OrderItem[], extra: Partial<OrderInput> = {}): OrderInput => ({
  items,
  mode: "kiszallitas",
  frequency: "ketnaponta",
  packaging: "komposztalhato",
  discount: "nincs",
  ...extra,
});

describe("árkalkuláció", () => {
  it("egy teljes hét, minden étkezés, előre fizetve: 75 465 Ft", () => {
    const q = quoteOrder(order(week("2026-12-14"), { discount: "elore_fizetett" }), TODAY);
    expect(q.mealCount).toBe(35);
    expect(q.mealsSubtotal).toBe(79450);
    expect(q.deliveryTotal).toBe(3960); // 4 × 990
    expect(q.discountAmount).toBe(7945);
    expect(q.total).toBe(75465);
  });

  it("kiszállítás hetente külön számolódik", () => {
    const q = quoteOrder(order([...week("2026-12-14", 3), ...week("2026-12-21", 3)]), TODAY);
    expect(q.dropCount).toBe(4); // 2 + 2, nem ceil(6/2) = 3 egybefolyva
  });

  it("ugyanaz az étkezés kétszer csak egyszer kerül a kosárba", () => {
    const q = quoteOrder(order([{ date: "2026-12-14", slot: "ebed" }, { date: "2026-12-14", slot: "ebed" }]), TODAY);
    expect(q.mealCount).toBe(1);
  });

  it("egyetlen nap esetén naponta egy szállítás", () => {
    const q = quoteOrder(order(week("2026-12-14", 1), { frequency: "hetente_ketszer" }), TODAY);
    expect(q.dropCount).toBe(1);
  });
});

describe("minimális kosárérték (D2)", () => {
  it.each([
    ["ebed", 0],
    ["tizorai", 810],
  ] as const)("egyetlen %s: hiány %d Ft", (slot, shortfall) => {
    const q = quoteOrder(order([{ date: "2026-12-14", slot }]), TODAY);
    expect(q.minimumShortfall).toBe(shortfall);
  });

  it("a validáció blokkolja a minimum alatti kosarat", () => {
    const e = validateOrder({ ...order([{ date: "2026-12-14", slot: "tizorai" }]), timeSlotId: "reggel-6-8" }, NOW);
    expect(e.minimum).toMatch(/2\s000/);
  });
});

describe("rendelés validálása", () => {
  it("több hétre is lehet rendelni a négy héten belül", () => {
    const e = validateOrder(
      { ...order([...week("2026-12-14", 2), ...week("2026-12-28", 2)]), timeSlotId: "reggel-6-8" },
      NOW,
    );
    expect(e.dates).toBeUndefined();
  });

  it("lejárt napra nem enged rendelni", () => {
    const e = validateOrder({ ...order(week("2026-12-08", 1)), timeSlotId: "reggel-6-8" }, NOW);
    expect(e.dates).toBeDefined();
  });

  it("üres kosár", () => {
    const e = validateOrder({ ...order([]), timeSlotId: "reggel-6-8" }, NOW);
    expect(e.slots).toBeDefined();
  });

  it("előre fizetett kedvezmény online előrefizetés nélkül: nem választható, egy teljes hétre sem", () => {
    for (const days of [3, 5]) {
      const e = validateOrder({ ...order(week("2026-12-14", days), { discount: "elore_fizetett" }), timeSlotId: "reggel-6-8" }, NOW);
      expect(e.discount).toBe(PREPAID_UNAVAILABLE);
    }
  });
});
