import type { Metadata } from "next";
import { Notice } from "@/components/ui/Notice";
import { DayNav } from "@/components/kitchen/DayNav";
import { PrintButton } from "@/components/kitchen/KitchenNav";
import { liveKitchen } from "@/server/auth/session";
import { getKitchenDay, kitchenDate } from "@/server/dal/kitchen";
import { ALLERGEN_LABEL, SLOT_LABEL } from "@/lib/admin-labels";
import { FULFILMENT_LABEL, PACKAGING_LABEL } from "@/lib/order-labels";

export const metadata: Metadata = { title: "Csomagolás" };

/** The packing list: per order, in hand-over order (delivery or pick-up, then time window), to tick off. */
export default async function KitchenPackingPage({ searchParams }: { searchParams: Promise<{ nap?: string | string[] }> }) {
  const { db, user } = await liveKitchen();
  const date = kitchenDate((await searchParams).nap);
  const day = await getKitchenDay(db, user, date);
  const groups = new Map<string, typeof day.packing>();
  for (const p of day.packing) {
    const key = `${FULFILMENT_LABEL[p.fulfilment]} · ${p.timeSlotLabel}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }

  return (
    <>
      <DayNav date={date} path="/konyha/csomagolas" title="Csomagolási lista" />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="text-[14px] text-ink-soft">
          {day.packing.length} csomag · {day.totals.portions} adag
        </p>
        <PrintButton />
      </div>
      {(day.held.length > 0 || day.cancelled.length > 0) && (
        <Notice tone="warning" title="Kimaradó tételek" className="mb-5">
          {day.held.length > 0 && <>{day.held.length} visszatartott tétel (allergiaütközés vagy visszavont recept) nem kerül a csomagokba. </>}
          {day.cancelled.length > 0 && <>{day.cancelled.length} visszaigazolás után lemondott vagy kicserélt tétel sem. </>}
          Részletek a Gyártás oldalon.
        </Notice>
      )}
      {day.packing.length === 0 ? (
        <p className="text-[14px] text-muted" data-kitchen-empty>
          Erre a napra nincs visszaigazolt rendelés.
        </p>
      ) : (
        <div className="flex flex-col gap-6">
          {[...groups].map(([group, packs]) => (
            <section key={group}>
              <h2 className="mb-2 font-display text-[19px] font-medium text-ink">{group}</h2>
              <div className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
                {packs.map((p) => (
                  <article key={p.orderNumber} className="break-inside-avoid rounded-[var(--radius-card)] border border-sand-200 bg-paper p-4 print:border-ink/40" data-pack={p.orderNumber}>
                    <header className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-[16px] font-semibold text-ink">{p.guestLabel}</p>
                      <p className="font-mono text-[13px] text-ink-soft">{p.orderNumber}</p>
                    </header>
                    <p className="text-[12.5px] text-muted">{PACKAGING_LABEL[p.packaging]}</p>
                    <ul className="mt-2 flex flex-col gap-1.5">
                      {p.items.map((i, n) => (
                        <li key={n} className="flex items-start gap-2.5 text-[14px]">
                          <span aria-hidden className="mt-0.5 inline-block size-4 shrink-0 rounded-[4px] border border-ink/50" />
                          <span>
                            <span className="text-muted">{SLOT_LABEL[i.slot]}:</span> {i.name}
                            {i.quantity > 1 && <span className="font-semibold"> × {i.quantity}</span>}
                            {i.severe.length > 0 && (
                              <span className="ml-1 rounded-full bg-brass-light px-2 py-0.5 text-[11.5px] font-semibold text-[#5f4718]">
                                külön csomagolás · {i.severe.map((a) => ALLERGEN_LABEL[a]).join(", ")}
                              </span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
