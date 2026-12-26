import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Section, Select, Table } from "@/components/admin/fields";
import { IngredientForm } from "@/components/admin/IngredientForm";
import { liveAdmin } from "@/server/auth/session";
import { ALLERGENS, getIngredient } from "@/server/dal/admin-kinalat";
import { ALLERGEN_LABEL, RISK_LABEL, SOURCE_LABEL, day, dec, huf } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Alapanyag" };

const ALLERGEN_OPTIONS = ALLERGENS.map((a) => ({ value: a, label: ALLERGEN_LABEL[a] }));

export default async function IngredientPage({ params }: { params: Promise<{ id: string }> }) {
  const { db, user } = await liveAdmin();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const ing = await getIngredient(db, user, id);
  if (!ing) notFound();
  return (
    <>
      <PageTitle eyebrow="Alapanyagok" title={ing.name} />
      <div className="flex flex-col gap-5">
        <Section title="Adatok">
          <dl className="mb-4 grid gap-x-6 gap-y-1 rounded-[10px] border border-sand-200 bg-white p-3 text-[13.5px] tabular-nums sm:grid-cols-3" data-ingredient-derived>
            <div>
              <dt className="text-muted">Ft / {ing.unit} az adagban</dt>
              <dd data-ingredient-effective>
                {ing.purchasePricePerKg === null ? "nincs ár" : `${dec(ing.purchasePricePerKg / 1000 / ing.yieldFactor, 3)} Ft (nettó ár ÷ 1000 ÷ kihozatal)`}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Kihozatal</dt>
              <dd>
                {ing.yieldFactor < 1
                  ? `${dec((1 - ing.yieldFactor) * 100, 0)}% veszteség (tisztítás / főzés)`
                  : ing.yieldFactor > 1
                    ? `×${dec(ing.yieldFactor, 2)} súlynövekedés (pl. főzés)`
                    : "nincs veszteség"}
              </dd>
            </div>
            <div>
              <dt className="text-muted">A receptek grammjai</dt>
              <dd>{ing.amountBasis === "kesz" ? "kész (elkészített) súly" : "nyers súly"}</dd>
            </div>
          </dl>
          <IngredientForm value={ing} />
        </Section>
        <Section
          title="Keresztszennyeződés (nyomokban tartalmazhat)"
          description="Az alapanyag saját dokumentációja szerinti kockázat (pl. a beszállítói specifikáció „nyomokban tartalmazhat” jelölése). Minden étel örökli, amely ezt az alapanyagot tartalmazza – recepthez kötött és recept nélküli étrend-étkezés is –, így a vendég, az admin és a konyha is látja. Változáskor az alapanyagot használó receptek súlyos allergiás értékelései az adott allergénre automatikusan visszavonódnak."
        >
          <div data-ingredient-cross-contact>
            <Table head={["Allergén", "Kockázat", "Forrás", "Indoklás", "Rögzítette", ""]} empty={ing.crossContact.length === 0}>
              {ing.crossContact.map((c) => (
                <tr key={c.id}>
                  <td className="px-3 py-2 font-medium">{ALLERGEN_LABEL[c.allergen]}</td>
                  <td className="px-3 py-2">
                    <Badge tone={c.risk === "nyomokban" ? "warn" : "neutral"}>{RISK_LABEL[c.risk]}</Badge>
                  </td>
                  <td className="px-3 py-2">{SOURCE_LABEL[c.source]}</td>
                  <td className="px-3 py-2">{c.reason}</td>
                  <td className="px-3 py-2 text-[12.5px] text-muted">
                    {c.recordedBy ?? "–"}, {day(c.recordedAt)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <AdminForm op="ingredientCrossContact.delete" hidden={{ id: c.id }} submitLabel="Törlés" variant="link" layout="inline" confirm="Törlöd a bejegyzést?" />
                  </td>
                </tr>
              ))}
            </Table>
          </div>
          <div className="mt-4 rounded-[10px] border border-sand-200 bg-white p-4">
            <p className="mb-3 text-[13px] font-semibold text-ink">Bejegyzés rögzítése (a meglévőt felülírja)</p>
            <AdminForm op="ingredientCrossContact.save" hidden={{ ingredientId: ing.id }} layout="inline" submitLabel="Rögzítés" resetOnSuccess>
              <Select label="Allergén" name="allergen" options={ALLERGEN_OPTIONS} />
              <Select label="Kockázat" name="risk" options={Object.entries(RISK_LABEL).map(([v, l]) => ({ value: v, label: l }))} />
              <Select label="Forrás" name="source" options={Object.entries(SOURCE_LABEL).map(([v, l]) => ({ value: v, label: l }))} />
              <Input label="Indoklás" name="reason" required minLength={5} className="min-w-64 flex-1" placeholder="pl. a beszállítói specifikáció szerint" />
            </AdminForm>
          </div>
        </Section>
        <div className="grid gap-5 lg:grid-cols-2">
          <Section title="Receptekben" description="Ha az allergén- vagy a keresztszennyeződési adat változik, ezek súlyos allergiás értékelései automatikusan visszavonódnak.">
            {ing.usedIn.length === 0 ? (
              <p className="text-[13.5px] text-muted">Még egy receptben sem szerepel.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-[14px]">
                {ing.usedIn.map((r) => (
                  <li key={r.id}>
                    <Link href={`/admin/receptek/${r.id}`} className="text-forest-800 hover:underline">
                      {r.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Árváltozások" description="Az utolsó 10 változás.">
            {ing.history.length === 0 ? (
              <p className="text-[13.5px] text-muted">Még nem volt ára.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-[13.5px] tabular-nums">
                {ing.history.map((h, i) => (
                  <li key={i}>
                    {day(h.changedAt)}: {huf(h.oldPrice === null ? null : Math.round(h.oldPrice))} → {huf(h.newPrice === null ? null : Math.round(h.newPrice))}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
