/** Hungarian formatting helpers. */

// "always": group 4-digit numbers too (3 960 Ft), so price columns line up.
const numberFormat = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 0, useGrouping: "always" });
const decimalFormat = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 1 });

/** 12490 -> "12 490 Ft" */
export function formatFt(value: number): string {
  return `${numberFormat.format(Math.round(value))} Ft`;
}

export function formatNumber(value: number): string {
  return numberFormat.format(Math.round(value));
}

export function formatGrams(value: number): string {
  return `${decimalFormat.format(value)} g`;
}

const longDate = new Intl.DateTimeFormat("hu-HU", {
  year: "numeric",
  month: "long",
  day: "numeric",
  timeZone: "Europe/Budapest",
});

const shortDate = new Intl.DateTimeFormat("hu-HU", {
  month: "long",
  day: "numeric",
  timeZone: "Europe/Budapest",
});

/** "2026-12-14" -> "2026. december 14." */
export function formatDateLong(iso: string): string {
  return longDate.format(new Date(`${iso}T12:00:00Z`));
}

/** "2026-12-14" -> "december 14." */
export function formatDateShort(iso: string): string {
  return shortDate.format(new Date(`${iso}T12:00:00Z`));
}

/** "2026-12-14", "2026-12-20" -> "december 14. – december 20." */
export function formatDateRange(fromIso: string, toIso: string): string {
  return `${formatDateShort(fromIso)} – ${formatDateShort(toIso)}`;
}
