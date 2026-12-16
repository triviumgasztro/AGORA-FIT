import { describe, expect, it } from "vitest";
import { todayIso } from "../calendar";
import { checkChoices, orderWindow } from "../live";

/*
 * The server checks the 2-day rule against the Budapest date, never the server's (UTC) one: the guest's
 * Saturday 23:59 is the last moment for Monday, in winter (UTC+1) and in summer (UTC+2) alike.
 */
const DEADLINE = "A kiválasztott napok közül van, amelyikre már lejárt a rendelési határidő (2 nappal előtte, 23:59).";
const monday = (date: string) => [{ date, slot: "ebed" as const, source: "terv" as const, recipeId: null }];

describe("2 napos határidő a budapesti óra szerint", () => {
  it("télen: szombat 23:59-kor még rendelhető a hétfő, vasárnap 0:00-kor már nem (UTC szerint ekkor még szombat van)", () => {
    // 2026-12-12 is a Saturday; Budapest is UTC+1.
    const lastMinute = Date.parse("2026-12-12T22:59:30Z");
    const midnight = Date.parse("2026-12-12T23:00:30Z");
    expect(todayIso(lastMinute)).toBe("2026-12-12");
    expect(todayIso(midnight)).toBe("2026-12-13");
    expect(checkChoices(monday("2026-12-14"), todayIso(lastMinute))).toEqual([]);
    expect(checkChoices(monday("2026-12-14"), todayIso(midnight))).toContain(DEADLINE);
  });

  it("nyáron (UTC+2) ugyanígy", () => {
    // 2026-06-13 is a Saturday.
    expect(checkChoices(monday("2026-06-15"), todayIso(Date.parse("2026-06-13T21:59:30Z")))).toEqual([]);
    expect(checkChoices(monday("2026-06-15"), todayIso(Date.parse("2026-06-13T22:00:30Z")))).toContain(DEADLINE);
  });

  it("az ablak: holnapután az első nap, a 28. az utolsó; múltbeli és túl távoli nap nem", () => {
    expect(orderWindow("2026-12-16")).toEqual({ first: "2026-12-18", last: "2027-01-13" });
    expect(checkChoices(monday("2026-12-15"), "2026-12-16")).toContain(DEADLINE);
    expect(checkChoices(monday("2027-01-14"), "2026-12-16")).toContain("Legfeljebb 4 hétre előre lehet rendelni.");
    expect(checkChoices(monday("2027-01-13"), "2026-12-16")).toEqual([]);
  });

  it("egy étkezéshez egy étel – ugyanabban a kosárban sem lehet kettő", () => {
    const two = [...monday("2026-12-21"), { date: "2026-12-21", slot: "ebed" as const, source: "etlap" as const, recipeId: 5 }];
    expect(checkChoices(two, "2026-12-16")).toContain("Egy étkezéshez egy étel tartozhat.");
  });
});
