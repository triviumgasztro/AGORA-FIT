import type { Metadata } from "next";
import Link from "next/link";
import { Notice } from "@/components/ui/Notice";
import { DayNav, kitchenDayTitle } from "@/components/kitchen/DayNav";
import { PrintButton } from "@/components/kitchen/KitchenNav";
import { liveKitchen } from "@/server/auth/session";
import { getKitchenDay, kitchenDate, type Label } from "@/server/dal/kitchen";
import { ALLERGEN_LABEL, SLOT_LABEL } from "@/lib/admin-labels";
import { FULFILMENT_LABEL } from "@/lib/order-labels";
import { cn } from "@/lib/cn";
import { UNASSESSED_LABEL_TEXT } from "@/lib/allergen-warnings";

export const metadata: Metadata = { title: "Címkék" };

/**
 * One label per portion, ready to print. Only recorded data goes on it: the ingredients and their allergens
 * from the ingredient data, "may contain" only where AGORA recorded a cross-contact risk (on the recipe or on an
 * ingredient – so recipe-less meals get theirs too) and, for a meal without a recipe, that its cross-contact risk
 * was not assessed (printed, as AGORA asked on 2026-12-16), the storage note
 * only as the admin entered it on the recipe – otherwise a blank line to fill in. No "free from" claim, no
 * best-before date worked out here.
 *
 * Two print layouts (H9, 2026-12-26): the default fills A4 sheets, two labels across; `?elrendezes=egyenkent` prints one
 * label per page, borderless, for a label printer whose driver offers the label itself as the paper size.
 */
export default async function KitchenLabelsPage({
  searchParams,
}: {
  searchParams: Promise<{ nap?: string | string[]; elrendezes?: string | string[] }>;
}) {
  const { db, user } = await liveKitchen();
  const params = await searchParams;
  const date = kitchenDate(params.nap);
  const single = params.elrendezes === "egyenkent";
  const day = await getKitchenDay(db, user, date);
  const missing = day.labels.filter((l) => l.allergenDataMissing).length;
  const unassessed = day.labels.filter((l) => l.crossContactUnassessed).length;

  return (
    <>
      <div className="print:hidden">
        <DayNav date={date} path="/konyha/cimkek" title="Címkék" keep={single ? { elrendezes: "egyenkent" } : {}} />
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[14px] text-ink-soft">{day.labels.length} címke (adagonként egy)</p>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={`/konyha/cimkek?nap=${date}${single ? "" : "&elrendezes=egyenkent"}`}
              className="text-[14px] font-semibold text-forest-800 underline-offset-4 hover:underline"
              data-label-layout-toggle
            >
              {single ? "A4-es lapra (két címke egymás mellett)" : "Címkenyomtatóra (egy címke oldalanként)"}
            </Link>
            <PrintButton label="Címkék nyomtatása" />
          </div>
        </div>
        {single && (
          <p className="mb-5 text-[13.5px] text-ink-soft" data-label-layout-hint>
            Címkenyomtató-mód: minden címke külön oldalra kerül, margó nélkül. A nyomtatási ablakban papírméretnek a
            címke méretét válaszd, és kapcsold ki a fejlécet és a láblécet.
          </p>
        )}
        {missing > 0 && (
          <Notice tone="warning" title="Hiányos allergénadat" className="mb-5">
            {missing} címkén hiányzik egy összetevő allergénadata. Ezeket ne használd: szólj az adminnak, hogy pótolja.
          </Notice>
        )}
        {unassessed > 0 && (
          <Notice tone="warning" title="Nem recepthez kötött ételek" className="mb-5">
            {unassessed} címke recept nélküli étkezéshez tartozik: rajta a „nyomokban” sor csak az alapanyagok rögzített
            adataiból áll, a konyhai keresztszennyeződést senki nem mérte fel – ezt a címke is kiírja. Az adagot a szokásos
            allergénkezelési szabályok szerint készítsd, és ha bizonytalan vagy, szólj az adminnak.
          </Notice>
        )}
      </div>
      {day.labels.length === 0 ? (
        <p className="text-[14px] text-muted" data-kitchen-empty>
          Erre a napra nincs visszaigazolt rendelés.
        </p>
      ) : (
        <div
          className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-3", single ? "print:block" : "print:grid-cols-2 print:gap-2")}
          data-print-layout={single ? "egyenkent" : "a4"}
        >
          {day.labels.map((l) => (
            <FoodLabel key={l.key} label={l} />
          ))}
        </div>
      )}
    </>
  );
}

function FoodLabel({ label: l }: { label: Label }) {
  return (
    <article
      className={cn(
        "break-inside-avoid rounded-[10px] border bg-white p-3.5 text-[12px] leading-snug text-ink print:rounded-none",
        l.allergenDataMissing ? "border-danger border-dashed" : "border-ink/40",
      )}
      data-label={l.orderNumber}
    >
      <header className="flex items-baseline justify-between gap-2 border-b border-ink/15 pb-1.5">
        <p className="text-[13.5px] font-semibold">{l.guestLabel}</p>
        <p className="font-mono text-[11px] text-ink-soft">
          {l.orderNumber}
          {l.copies > 1 && ` · ${l.copy}/${l.copies}`}
        </p>
      </header>
      <p className="mt-1.5 font-display text-[16px] font-medium leading-tight">{l.name}</p>
      <p className="mt-0.5 text-ink-soft">
        {SLOT_LABEL[l.slot]} · {kitchenDayTitle(l.date)}
      </p>
      <p className="text-ink-soft">1 adag{l.portionWeight !== null && ` · ${l.portionWeight} g`}</p>
      <p className="mt-1.5">
        <span className="font-semibold">Összetevők: </span>
        {l.ingredients.map((i, n) => (
          <span key={n}>
            {n > 0 && ", "}
            {i.allergen ? <strong>{i.name}</strong> : i.name}
          </span>
        ))}
      </p>
      {l.allergenDataMissing ? (
        <p className="mt-1 font-semibold text-danger">Allergénadat hiányos – ez a címke nem használható.</p>
      ) : (
        <p className="mt-1" data-label-allergens>
          <span className="font-semibold">Allergének: </span>
          {l.allergens.length > 0 ? <strong>{l.allergens.map((a) => ALLERGEN_LABEL[a]).join(", ")}</strong> : "az összetevők alapján nincs"}
        </p>
      )}
      {l.traces.length > 0 && (
        <p data-label-traces>
          <span className="font-semibold">Nyomokban tartalmazhat: </span>
          {l.traces.map((a) => ALLERGEN_LABEL[a]).join(", ")}
        </p>
      )}
      {l.crossContactUnassessed && (
        <p className="mt-0.5 font-semibold" data-label-unassessed>
          {UNASSESSED_LABEL_TEXT}
        </p>
      )}
      <p className="mt-1 text-[11px] text-ink-soft">Konyhánkban mind a 14 fő allergénnel dolgozunk.</p>
      <p className="mt-1.5">
        <span className="font-semibold">Tárolás: </span>
        {l.storageNote || <span className="inline-block w-40 border-b border-ink/40 align-bottom">&nbsp;</span>}
      </p>
      <p className="mt-1">
        <span className="font-semibold">Fogyasztható: </span>
        <span className="inline-block w-32 border-b border-ink/40 align-bottom">&nbsp;</span>
      </p>
      <p className="mt-1.5 text-[11px] text-ink-soft">
        {FULFILMENT_LABEL[l.fulfilment]} · {l.timeSlotLabel} · AGORA FIT
      </p>
    </article>
  );
}
