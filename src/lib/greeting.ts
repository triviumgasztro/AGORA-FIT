import { BUSINESS_TIME_ZONE } from "@/lib/ordering/calendar";

export type DayPart = "reggel" | "delutan" | "este";

const hourFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: BUSINESS_TIME_ZONE });
const minuteOfDayFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: BUSINESS_TIME_ZONE,
});

/** Minutes since midnight in Budapest. */
export function budapestMinutes(now: Date | number): number {
  const [h, m] = minuteOfDayFormat.format(now).split(":").map(Number);
  return h * 60 + m;
}

/** Part of the day in Budapest: 4:00–11:59 morning, 12:00–17:59 afternoon, otherwise evening. */
export function dayPart(now: Date | number): DayPart {
  const hour = Number(hourFormat.format(now));
  if (hour >= 4 && hour < 12) return "reggel";
  if (hour >= 12 && hour < 18) return "delutan";
  return "este";
}

const GREETINGS: Record<DayPart, { salutation: string; line: string }> = {
  reggel: { salutation: "Jó reggelt", line: "Induljon jól a napod!" },
  delutan: { salutation: "Szép délutánt", line: "Reméljük, jól telik a napod!" },
  este: { salutation: "Jó estét", line: "Pihenj rá a holnapi napra!" },
};

export function greeting(now: Date | number, firstName: string): { title: string; line: string; part: DayPart } {
  const part = dayPart(now);
  const g = GREETINGS[part];
  return { title: `${g.salutation}, ${firstName}!`, line: g.line, part };
}
