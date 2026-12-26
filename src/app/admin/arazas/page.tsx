import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Check, Input, NumberInput, PageTitle, Section, Select, Table } from "@/components/admin/fields";
import { Notice } from "@/components/ui/Notice";
import { liveAdmin } from "@/server/auth/session";
import { listPricingVersions, SLOT_KEYS } from "@/server/dal/admin-arak";
import { SLOT_LABEL, day, dec, huf } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Árazás" };

const pct = (v: number | null) => (v === null ? "" : dec(v * 100, 2));

export default async function PricingPage() {
  const { db, user } = await liveAdmin();
  const versions = await listPricingVersions(db, user);
  const current = versions.find((v) => v.active) ?? versions[0];
  return (
    <>
      <PageTitle eyebrow="Pénzügy" title="Árazás" />
      <Notice tone="info" className="mb-5">
        Az árazás verziózott: minden mentés új verzió, egyszerre egy van érvényben, és a rendelések megőrzik, melyikkel számoltunk.
        Fix áras módban minden étkezés a beállított bruttó árat kapja; alapanyag-alapú módban az árat a receptek alapanyagköltségéből, a munkadíjból, a rezsiből, a haszonból és az ÁFÁ-ból számoljuk (a recept oldalán lépésenként látható). Az ÁFA-kulcsot a könyvelővel egyeztetve állítsd be; nélküle az alapanyag-alapú mód nem léptethető érvénybe.
      </Notice>

      <Section title="Verziók">
        <Table head={["#", "Mód", "Minimum rendelés", "Kiszállítás / cím", "ÁFA", "Megjegyzés", "Létrehozva", ""]}>
          {versions.map((v) => (
            <tr key={v.id}>
              <td className="px-3 py-2 tabular-nums">{v.id}</td>
              <td className="px-3 py-2">{v.mode === "mintaar" ? "Fix ár" : "Alapanyag-alapú"}</td>
              <td className="px-3 py-2 tabular-nums">{huf(v.minOrderValue)}</td>
              <td className="px-3 py-2 tabular-nums">{huf(v.deliveryFeePerDrop)}</td>
              <td className="px-3 py-2">{v.vatRate === null ? <Badge tone="warn">nincs beállítva</Badge> : `${pct(v.vatRate)}%`}</td>
              <td className="px-3 py-2">{v.note || "–"}</td>
              <td className="px-3 py-2">{day(v.createdAt)}</td>
              <td className="px-3 py-2 text-right">
                {v.active ? <Badge tone="good">érvényben</Badge> : <AdminForm op="pricing.activate" hidden={{ id: v.id }} submitLabel="Érvénybe léptetés" variant="link" layout="inline" confirm="Ez a verzió lép érvénybe. Folytatod?" />}
              </td>
            </tr>
          ))}
        </Table>
      </Section>

      {current && (
        <Section title="Új verzió" description={`Az érvényes (#${current.id}) verzió értékeiből indul.`} className="mt-6">
          <AdminForm op="pricing.create" submitLabel="Új verzió mentése">
            <div className="grid gap-3 sm:grid-cols-3">
              <Select label="Árazási mód" name="mode" defaultValue={current.mode} options={[{ value: "mintaar", label: "Fix ár étkezésenként" }, { value: "alapanyag", label: "Alapanyag-alapú" }]} />
              <NumberInput label="Minimális rendelési érték (Ft)" name="minOrderValue" defaultValue={current.minOrderValue} />
              <NumberInput label="Kiszállítási díj címenként (Ft)" name="deliveryFeePerDrop" defaultValue={current.deliveryFeePerDrop} />
            </div>
            <div tabIndex={0} role="region" aria-label="Étkezésenkénti árak" className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-forest-800">
              <table className="w-full min-w-[560px] text-[13px]">
                <thead className="text-left text-muted">
                  <tr>
                    <th className="py-1 font-medium">Étkezésenként (Ft)</th>
                    {SLOT_KEYS.map((k) => (
                      <th key={k} className="py-1 font-medium">{SLOT_LABEL[k]}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {([["samplePrices", "Fix bruttó ár"], ["labourPerSlot", "Munkadíj (nettó)"], ["minPricePerSlot", "Minimumár (bruttó)"]] as const).map(([field, label]) => (
                    <tr key={field}>
                      <td className="py-1 pr-2 text-ink-soft">{label}</td>
                      {SLOT_KEYS.map((k) => (
                        <td key={k} className="py-1 pr-2">
                          <input
                            name={`${field}.${k}`}
                            inputMode="numeric"
                            aria-label={`${label} – ${SLOT_LABEL[k]}`}
                            defaultValue={current[field][k]}
                            className="h-9 w-24 rounded-[10px] border border-sand-200 bg-white px-2 tabular-nums focus:border-forest-700 focus:outline-none"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
              <NumberInput label="Rezsi adagonként (Ft)" name="overheadPerPortion" defaultValue={current.overheadPerPortion} />
              <NumberInput label="Rezsi az alapanyagköltség %-ában" name="overheadRate" defaultValue={pct(current.overheadRate)} />
              <Select label="Haszon számítása" name="profitMode" defaultValue={current.profitMode} options={[{ value: "haszonkulcs", label: "Haszonkulcs (a költségre)" }, { value: "arres", label: "Árrés (a nettó árból)" }]} />
              <NumberInput label="Haszon (%)" name="profitRate" defaultValue={pct(current.profitRate)} />
              <NumberInput label="ÁFA (%)" name="vatRate" defaultValue={pct(current.vatRate)} hint="üresen: még nincs beállítva" />
              <Select label="Kerekítés" name="roundTo" defaultValue={String(current.roundTo)} options={[1, 5, 10, 50, 100].map((n) => ({ value: n, label: `${n} Ft` }))} />
              <NumberInput label="Csomagolás: komposztálható (Ft)" name="packaging.komposztalhato" defaultValue={current.packagingPerMeal.komposztalhato} />
              <NumberInput label="Csomagolás: visszaváltható (Ft)" name="packaging.visszavalthato" defaultValue={current.packagingPerMeal.visszavalthato} />
            </div>
            <Input label="Megjegyzés" name="note" placeholder="pl. 2027-es árak" />
            <Check name="activate" defaultChecked label="Azonnal lépjen érvénybe" />
          </AdminForm>
        </Section>
      )}
    </>
  );
}
