import type { Metadata } from "next";
import { AlertTriangle, Ban, ShieldAlert } from "lucide-react";
import { Badge, Section, Table } from "@/components/admin/fields";
import { Notice } from "@/components/ui/Notice";
import { DayNav } from "@/components/kitchen/DayNav";
import { PrintButton } from "@/components/kitchen/KitchenNav";
import { liveKitchen } from "@/server/auth/session";
import { getKitchenDay, kitchenDate } from "@/server/dal/kitchen";
import { ALLERGEN_LABEL, SLOT_LABEL } from "@/lib/admin-labels";
import { SLOT_ORDER } from "@/lib/ordering/live";
import type { Allergen } from "@/server/db/schema";

export const metadata: Metadata = { title: "Gyártás" };

const allergenList = (a: Allergen[]) => a.map((x) => ALLERGEN_LABEL[x]).join(", ");
const qty = (n: number, unit: string) => (unit === "g" && n >= 1000 ? `${(n / 1000).toLocaleString("hu-HU", { maximumFractionDigits: 2 })} kg` : unit === "ml" && n >= 1000 ? `${(n / 1000).toLocaleString("hu-HU", { maximumFractionDigits: 2 })} l` : `${n.toLocaleString("hu-HU")} ${unit}`);

/** The day's production: how many of each dish, the ingredients to prepare, and what needs special care. */
export default async function KitchenProductionPage({ searchParams }: { searchParams: Promise<{ nap?: string | string[] }> }) {
  const { db, user } = await liveKitchen();
  const date = kitchenDate((await searchParams).nap);
  const day = await getKitchenDay(db, user, date);

  return (
    <>
      <DayNav date={date} path="/konyha" title="Napi gyártás" />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="grid flex-1 grid-cols-3 gap-2 sm:grid-cols-7" data-kitchen-totals>
          <Tile label="Adag összesen" value={day.totals.portions} strong />
          <Tile label="Rendelés" value={day.totals.orders} />
          {SLOT_ORDER.map((s) => (
            <Tile key={s} label={SLOT_LABEL[s]} value={day.totals.bySlot[s]} />
          ))}
        </div>
        <PrintButton />
      </div>

      <div className="flex flex-col gap-5">
        {day.totals.pendingOrders > 0 && (
          <Notice tone="info" title="Visszaigazolásra váró rendelések">
            {day.totals.pendingOrders} rendelés ({day.totals.pendingPortions} adag) erre a napra még nincs visszaigazolva, ezért nem szerepel a gyártásban.
            Ha az admin visszaigazolja, itt megjelenik.
          </Notice>
        )}

        {day.held.length > 0 && (
          <section className="rounded-[var(--radius-card)] border border-danger/30 bg-danger-light p-5" data-kitchen-held>
            <h2 className="flex items-center gap-2 font-display text-[19px] font-medium text-danger">
              <AlertTriangle className="size-5" aria-hidden /> Ne készítsd el – visszatartott tételek
            </h2>
            <p className="mt-1 text-[13.5px] text-ink-soft">
              Ezeket a tételeket allergiaütközés vagy visszavont recept miatt visszatartottuk. Csak az admin döntése után kerülhetnek gyártásba.
            </p>
            <ul className="mt-3 flex flex-col gap-1 text-[14px]">
              {day.held.map((h, i) => (
                <li key={i}>
                  <span className="font-medium">{h.orderNumber}</span> · {h.guestLabel} · {SLOT_LABEL[h.slot]}: {h.name} ({h.quantity} adag) –{" "}
                  <span className="text-danger">{h.reason}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {day.cancelled.length > 0 && (
          <section className="rounded-[var(--radius-card)] border border-sand-300 bg-sand-100 p-5" data-kitchen-cancelled>
            <h2 className="flex items-center gap-2 font-display text-[19px] font-medium text-ink">
              <Ban className="size-5" aria-hidden /> Ne készítsd el – lemondott tételek
            </h2>
            <p className="mt-1 text-[13.5px] text-ink-soft">
              Ezeket a tételeket a rendelés visszaigazolása után lemondták vagy kicserélték. A gyártásban, a csomagolásban és a címkéken már nem szerepelnek.
            </p>
            <ul className="mt-3 flex flex-col gap-1 text-[14px]">
              {day.cancelled.map((c, i) => (
                <li key={i}>
                  <span className="font-medium">{c.orderNumber}</span> · {c.guestLabel} · {SLOT_LABEL[c.slot]}: <s>{c.name}</s> ({c.quantity} adag) – {c.reason}
                </li>
              ))}
            </ul>
          </section>
        )}

        {day.severe.length > 0 && (
          <section className="rounded-[var(--radius-card)] border border-brass/50 bg-brass-light p-5" data-kitchen-severe>
            <h2 className="flex items-center gap-2 font-display text-[19px] font-medium text-[#5f4718]">
              <ShieldAlert className="size-5" aria-hidden /> Súlyos allergia – külön eljárás
            </h2>
            <p className="mt-1 text-[13.5px] text-[#5f4718]">
              Ezeket az adagokat a jóváhagyott kockázatértékelés intézkedései szerint készítsd és csomagold.
            </p>
            <ul className="mt-3 flex flex-col gap-3 text-[14px]">
              {day.severe.map((s, i) => (
                <li key={i} className="rounded-[10px] bg-white/70 p-3">
                  <p className="font-medium">
                    {s.orderNumber} · {s.guestLabel} · {SLOT_LABEL[s.slot]}: {s.name}
                  </p>
                  {s.measures.map((m) => (
                    <p key={m.allergen} className="mt-1 text-[13.5px]">
                      <span className="font-semibold">{ALLERGEN_LABEL[m.allergen]}:</span>{" "}
                      {m.measures ?? <span className="font-semibold text-danger">nincs érvényes intézkedés – ne készítsd el, szólj az adminnak!</span>}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          </section>
        )}

        <Section title="Ételek" description="Étkezésenként, az adagméretekkel. Az allergének az alapanyagok rögzített adataiból, a „nyomokban” kockázatok a recept és az alapanyagok rögzített bejegyzéseiből származnak.">
          {day.dishes.length === 0 ? (
            <p className="text-[14px] text-muted" data-kitchen-empty>
              Erre a napra nincs visszaigazolt rendelés.
            </p>
          ) : (
            <Table head={["Étkezés", "Étel", "Adag", "Adagméret", "Allergének"]}>
              {day.dishes.map((d) => (
                <tr key={d.key} data-kitchen-dish={d.slot}>
                  <td className="px-3 py-2 align-top whitespace-nowrap">{SLOT_LABEL[d.slot]}</td>
                  <td className="px-3 py-2 align-top font-medium">{d.name}</td>
                  <td className="px-3 py-2 align-top text-[16px] font-semibold tabular-nums">{d.portions}</td>
                  <td className="px-3 py-2 align-top text-[12.5px] text-ink-soft">
                    {d.variants.map((v, i) => (
                      <p key={i}>
                        {d.variants.length > 1 && <span className="font-semibold text-ink">{v.count} ×</span>} {v.portion}
                      </p>
                    ))}
                  </td>
                  <td className="px-3 py-2 align-top text-[12.5px]">
                    {d.allergens.length > 0 ? <span className="font-semibold">{allergenList(d.allergens)}</span> : <span className="text-muted">nincs rögzített allergén</span>}
                    {d.traces.length > 0 && (
                      <p className="text-ink-soft" data-kitchen-traces>
                        Nyomokban: {allergenList(d.traces)}
                      </p>
                    )}
                    {d.allergenDataMissing && (
                      <p className="mt-1">
                        <Badge tone="bad">allergénadat hiányzik</Badge>
                      </p>
                    )}
                    {d.crossContactUnassessed && (
                      <p className="mt-1" data-kitchen-unassessed>
                        <Badge tone="warn">nem recepthez kötött – a konyhai keresztszennyeződés nincs felmérve</Badge>
                      </p>
                    )}
                    {d.changedSinceOrder.length > 0 && (
                      <p className="mt-1" data-kitchen-recipe-changed>
                        <Badge tone="warn">a recept a rendelés óta változott</Badge>{" "}
                        <span className="text-ink-soft">
                          ({d.changedSinceOrder.join(", ")}): a rendeléskor rögzített összetétel szerint készül – ez látszik az adagméretnél.
                        </span>
                      </p>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Section>

        {day.needs.length > 0 && (
          <Section
            title="Alapanyagigény"
            description="Adagolva: a receptekben megadott súly összesen (kész vagy nyers súly, ahogy az alapanyagnál rögzítve van). Nyers igény: ugyanez a kihozatallal visszaszámolva, beszerzéshez és előkészítéshez."
          >
            <Table head={["Alapanyag", "Adagolva", "Súly jelentése", "Nyers igény", "Darab"]}>
              {day.needs.map((n) => (
                <tr key={n.key} data-kitchen-need>
                  <td className="px-3 py-2">
                    {n.name}
                    {n.category && <span className="block text-[12px] text-muted">{n.category}</span>}
                  </td>
                  <td className="px-3 py-2 tabular-nums whitespace-nowrap">{qty(n.portioned, n.unit)}</td>
                  <td className="px-3 py-2 text-[12.5px] text-ink-soft">{n.basis === "kesz" ? "kész súly" : n.basis === "nyers" ? "nyers súly" : "ismeretlen alapanyag"}</td>
                  <td className="px-3 py-2 font-semibold tabular-nums whitespace-nowrap">
                    {n.raw === null ? "–" : qty(n.raw, n.unit)}
                    {n.yieldFactor !== null && n.yieldFactor !== 1 && <span className="block text-[11.5px] font-normal text-muted">kihozatal {n.yieldFactor.toLocaleString("hu-HU")}</span>}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{n.pieces > 0 ? `${n.pieces} db` : ""}</td>
                </tr>
              ))}
            </Table>
          </Section>
        )}
      </div>
    </>
  );
}

function Tile({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-sand-200 bg-paper px-3 py-2">
      <p className="text-[11.5px] text-muted">{label}</p>
      <p className={strong ? "font-display text-[24px] font-medium tabular-nums text-forest-800" : "text-[18px] font-semibold tabular-nums text-ink"}>{value}</p>
    </div>
  );
}
