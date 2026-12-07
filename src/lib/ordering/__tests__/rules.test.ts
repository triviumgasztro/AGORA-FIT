import { describe, expect, it } from "vitest";
import { addDays } from "../calendar";
import { dateStatus, deadlineFor, ORDER_HORIZON_DAYS } from "../rules";

/** Budapest local time → timestamp (December: UTC+1). */
const bp = (local: string) => new Date(`${local}+01:00`).getTime();
const openDiet = { validFrom: "2026-01-01", validTo: "2027-12-31" };

describe("rendelési határidő", () => {
  it.each([
    ["2026-12-14", "2026-12-12"], // hétfő → szombat
    ["2026-12-15", "2026-12-13"], // kedd → vasárnap
    ["2027-01-01", "2026-12-30"],
  ])("%s határnapja %s", (meal, deadline) => {
    expect(deadlineFor(meal)).toBe(deadline);
  });

  it.each([
    ["2026-12-12T23:58:59", "nyitott"],
    ["2026-12-12T23:59:59", "nyitott"],
    ["2026-12-13T00:00:01", "lezarult"],
  ] as const)("hétfői nap állapota %s-kor: %s", (now, status) => {
    expect(dateStatus("2026-12-14", bp(now), openDiet)).toBe(status);
  });

  it("étrend nélküli napra nem lehet rendelni", () => {
    expect(dateStatus("2027-01-04", bp("2026-12-20T10:00:00"), { validFrom: "2026-12-07", validTo: "2027-01-03" })).toBe(
      "nincs_etrend",
    );
  });
});

describe("négyhetes rendelési időszak (D1)", () => {
  const now = bp("2026-12-07T10:00:00");
  it("a mától számított 28. nap még rendelhető", () => {
    expect(dateStatus(addDays("2026-12-07", ORDER_HORIZON_DAYS), now, openDiet)).toBe("nyitott");
  });
  it("a 29. nap még nem", () => {
    expect(dateStatus(addDays("2026-12-07", ORDER_HORIZON_DAYS + 1), now, openDiet)).toBe("kesobb");
  });
});
