import { describe, expect, it } from "vitest";
import { budapestMinutes, dayPart, greeting } from "../greeting";

// December: Budapest is UTC+1; July: UTC+2 (summer time).
const bp = (local: string, offset = "+01:00") => new Date(`${local}${offset}`).getTime();

describe("napszakhoz igazodó köszöntés (Europe/Budapest)", () => {
  it.each([
    ["2026-12-07T03:59:00", "este"],
    ["2026-12-07T04:00:00", "reggel"],
    ["2026-12-07T11:59:00", "reggel"],
    ["2026-12-07T12:00:00", "delutan"],
    ["2026-12-07T17:59:00", "delutan"],
    ["2026-12-07T18:00:00", "este"],
    ["2026-12-07T23:30:00", "este"],
  ] as const)("%s → %s", (local, part) => {
    expect(dayPart(bp(local))).toBe(part);
  });

  it("nyári időszámításnál is budapesti idő szerint", () => {
    expect(dayPart(bp("2027-07-01T11:30:00", "+02:00"))).toBe("reggel");
    expect(dayPart(bp("2027-07-01T12:10:00", "+02:00"))).toBe("delutan");
  });

  it("a gép időzónájától független (UTC 10:30 = Budapesten 11:30, reggel)", () => {
    expect(dayPart(Date.UTC(2026, 11, 7, 10, 30))).toBe("reggel");
    expect(dayPart(Date.UTC(2026, 11, 7, 11, 30))).toBe("delutan");
  });

  it("szöveg", () => {
    expect(greeting(bp("2026-12-07T08:00:00"), "Eszter")).toMatchObject({
      title: "Jó reggelt, Eszter!",
      line: "Induljon jól a napod!",
    });
    expect(greeting(bp("2026-12-07T15:00:00"), "Eszter").title).toBe("Szép délutánt, Eszter!");
    expect(greeting(bp("2026-12-07T20:00:00"), "Eszter")).toMatchObject({
      title: "Jó estét, Eszter!",
      line: "Pihenj rá a holnapi napra!",
    });
  });

  it("perc a nap kezdete óta", () => {
    expect(budapestMinutes(bp("2026-12-07T10:30:00"))).toBe(630);
  });
});
