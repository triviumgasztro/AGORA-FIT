import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addDays } from "@/lib/ordering/calendar";

const long = new Intl.DateTimeFormat("hu-HU", { year: "numeric", month: "long", day: "numeric", weekday: "long", timeZone: "Europe/Budapest" });
export const kitchenDayTitle = (iso: string) => long.format(new Date(`${iso}T12:00:00Z`));

const arrow =
  "press inline-flex size-10 items-center justify-center rounded-full border border-sand-200 bg-white text-ink-soft hover:border-forest-800/40";

/**
 * The day shown, with the previous and next day and a date picker (a plain GET form: works without scripts). `keep`:
 * other query parameters the page wants kept when the day changes (e.g. the label print layout).
 */
export function DayNav({ date, path, title, keep = {} }: { date: string; path: string; title: string; keep?: Record<string, string> }) {
  const extra = Object.entries(keep)
    .map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("");
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 print:mb-3">
      <div>
        <p className="eyebrow">{title}</p>
        <h1 className="font-display text-[26px] font-medium leading-tight text-ink sm:text-[28px]" data-kitchen-day={date}>
          {kitchenDayTitle(date)}
        </h1>
      </div>
      <div className="flex items-end gap-2 print:hidden">
        <Link href={`${path}?nap=${addDays(date, -1)}${extra}`} className={arrow} aria-label="Előző nap">
          <ChevronLeft className="size-5" aria-hidden />
        </Link>
        <form method="get" className="flex items-end gap-2">
          {Object.entries(keep).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <label className="flex flex-col gap-1 text-[12.5px] font-medium text-ink-soft">
            Nap
            <input
              type="date"
              name="nap"
              defaultValue={date}
              className="h-10 rounded-[10px] border border-sand-200 bg-white px-3 text-[14px] text-ink focus:border-forest-700 focus:outline-none"
            />
          </label>
          <button type="submit" className="press h-10 rounded-full border border-sand-300 px-4 text-[14px] font-semibold text-ink hover:bg-white">
            Mutasd
          </button>
        </form>
        <Link href={`${path}?nap=${addDays(date, 1)}${extra}`} className={arrow} aria-label="Következő nap">
          <ChevronRight className="size-5" aria-hidden />
        </Link>
      </div>
    </div>
  );
}
