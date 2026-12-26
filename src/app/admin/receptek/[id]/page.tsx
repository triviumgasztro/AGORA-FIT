import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Check, Input, NumberInput, PageTitle, Section, Select, Table, TextBox } from "@/components/admin/fields";
import { RecipeForm } from "@/components/admin/RecipeForm";
import { RecipeCalcSection, RecipeVersionsSection } from "@/components/admin/RecipeCalc";
import { Notice } from "@/components/ui/Notice";
import { liveAdmin } from "@/server/auth/session";
import { ALLERGENS, getRecipe, ingredientOptions } from "@/server/dal/admin-kinalat";
import { listRecipeVersions, recipeCalculation } from "@/server/dal/admin-recipe-calc";
import { ALLERGEN_LABEL, CATALOG_KIND, RECIPE_STATUS, RISK_LABEL, SOURCE_LABEL, day, dec, huf } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Recept" };

const ALLERGEN_OPTIONS = ALLERGENS.map((a) => ({ value: a, label: ALLERGEN_LABEL[a] }));
const iso = (d: Date) => d.toISOString().slice(0, 10);

export default async function RecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { db, user } = await liveAdmin();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const data = await getRecipe(db, user, id);
  if (!data) notFound();
  const { recipe, items, crossContact, inheritedTraces, assessments, catalogs, allergens, allergenDataMissing, totals } = data;
  const [options, calc, versions] = await Promise.all([ingredientOptions(db, user), recipeCalculation(db, user, id), listRecipeVersions(db, user, id)]);
  const status = RECIPE_STATUS[recipe.status];
  const today = new Date();
  const inAYear = new Date(today);
  inAYear.setFullYear(today.getFullYear() + 1);
  const assessedState = (a: (typeof assessments)[number]) => {
    if (a.revokedAt) return { label: "Visszavonva", tone: "neutral" as const };
    if (!a.approvedAt) return { label: "Jóváhagyásra vár", tone: "warn" as const };
    if (a.validUntil && a.validUntil < iso(today)) return { label: "Lejárt", tone: "neutral" as const };
    return a.orderable ? { label: "Érvényes – rendelhető", tone: "good" as const } : { label: "Érvényes – nem rendelhető", tone: "bad" as const };
  };

  return (
    <>
      <PageTitle eyebrow="Receptek" title={recipe.name}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={status.tone}>{status.label}</Badge>
          {recipe.status !== "jovahagyva" && (
            <AdminForm op="recipe.status" hidden={{ id, status: "jovahagyva" }} submitLabel="Jóváhagyás" layout="inline" />
          )}
          {recipe.status === "jovahagyva" && (
            <AdminForm op="recipe.status" hidden={{ id, status: "piszkozat" }} submitLabel="Vissza piszkozatba" variant="secondary" layout="inline" confirm="A recept kikerül az edzők és az étlap elől. Folytatod?" />
          )}
          {recipe.status !== "archivalt" && (
            <AdminForm op="recipe.status" hidden={{ id, status: "archivalt" }} submitLabel="Archiválás" variant="danger" layout="inline" confirm="Archiválod a receptet?" />
          )}
        </div>
      </PageTitle>

      <div className="flex flex-col gap-5">
        <Section title="Összetevők egy alapadagra" description="Az edző és az MI csak a minimum–maximum tartományon belül módosíthat; üres tartomány = csak az alapmennyiség.">
          <Table head={["Alapanyag", "Alapmennyiség – minimum – maximum", "Allergének", ""]} empty={items.length === 0}>
            {items.map((it) => (
              <tr key={it.id}>
                <td className="px-3 py-2 font-medium">{it.name}</td>
                <td className="px-3 py-2">
                  <AdminForm op="recipe.item.update" hidden={{ id: it.id }} layout="inline" submitLabel="Mentés" variant="secondary">
                    <NumberInput label={`Alap (${it.unit})`} name="amount" defaultValue={dec(it.amount, 2)} className="w-24" />
                    <NumberInput label="Min." name="minAmount" defaultValue={dec(it.minAmount, 2)} className="w-20" />
                    <NumberInput label="Max." name="maxAmount" defaultValue={dec(it.maxAmount, 2)} className="w-20" />
                  </AdminForm>
                </td>
                <td className="px-3 py-2">
                  {it.allergens === null ? <Badge tone="bad">hiányzik</Badge> : it.allergens.length ? it.allergens.map((a) => ALLERGEN_LABEL[a].split(" ")[0]).join(", ") : <span className="text-muted">nincs</span>}
                </td>
                <td className="px-3 py-2 text-right">
                  <AdminForm op="recipe.item.remove" hidden={{ id: it.id }} submitLabel="Törlés" variant="link" layout="inline" confirm={`Törlöd: ${it.name}?`} />
                </td>
              </tr>
            ))}
          </Table>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[13.5px] text-ink-soft tabular-nums">
            <span data-recipe-portion-weight>
              Egy adag: {dec(calc?.portion.g ?? 0, 0)} g{calc?.portion.ml ? ` + ${dec(calc.portion.ml, 0)} ml` : ""}
            </span>
            <span>{dec(totals.kcal, 0)} kcal</span>
            <span>fehérje {dec(totals.protein)} g</span>
            <span>szénhidrát {dec(totals.carbs)} g</span>
            <span>zsír {dec(totals.fat)} g</span>
          </div>
          <div className="mt-4 rounded-[10px] border border-sand-200 bg-white p-4">
            <p className="mb-3 text-[13px] font-semibold text-ink">Összetevő hozzáadása</p>
            <AdminForm op="recipe.item.add" hidden={{ recipeId: id }} layout="inline" submitLabel="Hozzáadás" resetOnSuccess>
              <Select
                label="Alapanyag"
                name="ingredientId"
                className="min-w-60"
                options={options.map((o) => ({ value: o.id, label: `${o.name}${o.allergensFilled ? "" : " (allergénadat hiányzik)"}` }))}
              />
              <NumberInput label="Alap (g / ml)" name="amount" required className="w-28" />
              <NumberInput label="Min." name="minAmount" className="w-20" />
              <NumberInput label="Max." name="maxAmount" className="w-20" />
            </AdminForm>
          </div>
        </Section>

        <Section
          title="Allergének és keresztszennyeződés"
          description="Az összetevőkből számolt allergének mellett itt rögzíthető receptenként és allergénenként a keresztszennyeződési kockázat. Ahol nincs bejegyzés, az az allergén nem értékelt – súlyos allergiásnak ez tiltó ok."
        >
          <p className="text-[14px]">
            <span className="font-medium">Összetevőként tartalmazza: </span>
            {allergenDataMissing ? (
              <Badge tone="bad">egy összetevő allergénadata hiányzik</Badge>
            ) : allergens.length ? (
              allergens.map((a) => ALLERGEN_LABEL[a]).join(", ")
            ) : items.length ? (
              "a 14 fő allergén egyikét sem"
            ) : (
              "–"
            )}
          </p>
          {inheritedTraces.length > 0 && (
            <p className="mt-1 text-[14px]" data-inherited-traces>
              <span className="font-medium">Az összetevőktől örökölt „nyomokban”: </span>
              {inheritedTraces.map((x) => `${ALLERGEN_LABEL[x.allergen]} (${x.ingredient})`).join(", ")}
            </p>
          )}
          <div className="mt-4">
            <Table head={["Allergén", "Kockázat", "Forrás", "Indoklás", "Rögzítette", ""]} empty={crossContact.length === 0}>
              {crossContact.map((c) => (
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
                    <AdminForm op="crossContact.delete" hidden={{ id: c.id }} submitLabel="Törlés" variant="link" layout="inline" confirm="Törlöd a bejegyzést? Az allergén ezután nem értékelt lesz." />
                  </td>
                </tr>
              ))}
            </Table>
          </div>
          <div className="mt-4 rounded-[10px] border border-sand-200 bg-white p-4">
            <p className="mb-3 text-[13px] font-semibold text-ink">Bejegyzés rögzítése (a meglévőt felülírja)</p>
            <AdminForm op="crossContact.save" hidden={{ recipeId: id }} layout="inline" submitLabel="Rögzítés" resetOnSuccess>
              <Select label="Allergén" name="allergen" options={ALLERGEN_OPTIONS} />
              <Select label="Kockázat" name="risk" options={Object.entries(RISK_LABEL).map(([v, l]) => ({ value: v, label: l }))} />
              <Select label="Forrás" name="source" options={Object.entries(SOURCE_LABEL).map(([v, l]) => ({ value: v, label: l }))} />
              <Input label="Indoklás" name="reason" required minLength={5} className="min-w-64 flex-1" placeholder="pl. közös sütőolaj a panírozott ételekkel" />
            </AdminForm>
          </div>
        </Section>

        <Section
          title="Súlyos allergiás vendégnek való rendelhetőség"
          description="Csak dokumentált kockázatértékelés alapján. Az értékelést egy admin készíti, és egy másik admin hagyja jóvá (négy szem elve), legfeljebb 12 hónapra. A recept, egy összetevő vagy a keresztszennyeződési adat változásakor automatikusan visszavonódik. Alapértelmezés: nem rendelhető."
        >
          <div className="flex flex-col gap-3">
            {assessments.length === 0 && <p className="text-[13.5px] text-muted">Még nincs értékelés: súlyos allergiás vendég ezt az ételt nem rendelheti.</p>}
            {assessments.map((a) => {
              const st = assessedState(a);
              return (
                <article key={a.id} className="rounded-[10px] border border-sand-200 bg-white p-4 text-[13.5px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-ink">{ALLERGEN_LABEL[a.allergen]}</h3>
                    <Badge tone={st.tone}>{st.label}</Badge>
                    <span className="text-[12.5px] text-muted">
                      Készítette: {a.preparedBy}, {day(a.preparedAt)}
                      {a.approvedAt && ` · Jóváhagyta: ${a.approvedBy}, ${day(a.approvedAt)} · Érvényes: ${day(a.validUntil)}-ig`}
                    </span>
                  </div>
                  <dl className="mt-2 grid gap-2 sm:grid-cols-3">
                    <div><dt className="text-[12px] text-muted">Veszélyforrások</dt><dd className="whitespace-pre-line">{a.hazards}</dd></div>
                    <div><dt className="text-[12px] text-muted">Intézkedések</dt><dd className="whitespace-pre-line">{a.measures}</dd></div>
                    <div><dt className="text-[12px] text-muted">Fennmaradó kockázat</dt><dd className="whitespace-pre-line">{a.residualRisk}</dd></div>
                  </dl>
                  {a.documents.length > 0 && <p className="mt-2 text-[12.5px] text-muted">Dokumentumok: {a.documents.map((d) => d.name).join("; ")}</p>}
                  {a.revokedAt && <p className="mt-2 text-[12.5px] text-muted">Visszavonva {day(a.revokedAt)}: {a.revokeReason}</p>}
                  {!a.revokedAt && !a.approvedAt && (
                    a.preparedById === user.userId ? (
                      <p className="mt-3 text-[12.5px] text-brass-ink">Ezt te készítetted: egy másik adminnak kell jóváhagynia.</p>
                    ) : (
                      <AdminForm op="assessment.approve" hidden={{ id: a.id }} layout="inline" submitLabel="Jóváhagyás" className="mt-3">
                        <Check name="orderable" label="Súlyos allergiásnak rendelhető" />
                        <Input label="Felülvizsgálati határidő" name="validUntil" type="date" required min={iso(today)} max={iso(inAYear)} defaultValue={iso(inAYear)} />
                      </AdminForm>
                    )
                  )}
                  {!a.revokedAt && (
                    <AdminForm op="assessment.revoke" hidden={{ id: a.id }} layout="inline" submitLabel="Visszavonás" variant="danger" className="mt-3" confirm="Visszavonod az értékelést?">
                      <Input label="A visszavonás oka" name="reason" required minLength={5} className="min-w-64" />
                    </AdminForm>
                  )}
                </article>
              );
            })}
          </div>
          <details className="mt-4 rounded-[10px] border border-sand-200 bg-white p-4">
            <summary className="-my-2 cursor-pointer py-2 text-[13.5px] font-semibold text-forest-800">Új kockázatértékelés</summary>
            <AdminForm op="assessment.create" hidden={{ recipeId: id }} submitLabel="Értékelés mentése" resetOnSuccess className="mt-4">
              <Select label="Allergén" name="allergen" options={ALLERGEN_OPTIONS} className="max-w-xs" />
              <TextBox label="Veszélyforrások" name="hazards" required hint="összetevők és beszállítói dokumentáció; közös eszközök, felületek, sütőolaj; sorrend, tárolás, adagolás, csomagolás" />
              <TextBox label="Intézkedések" name="measures" required hint="pl. elkülönített eszköz és munkaterület, elkészítési sorrend, takarítás, külön csomagolás és jelölés – a konyhai munkautasításban is" />
              <TextBox label="Fennmaradó kockázat és következtetés" name="residualRisk" required />
              <TextBox label="Csatolt dokumentumok" name="documents" rows={2} hint="soronként egy: megnevezés és hol található (pl. „Beszállítói specifikáció, 2026-11, irattár”)" />
            </AdminForm>
          </details>
        </Section>

        {calc && <RecipeCalcSection calc={calc} />}

        <Section title="Adatok">
          <RecipeForm value={recipe} />
        </Section>

        <RecipeVersionsSection versions={versions} />

        <Section title="Kínálatokban">
          {catalogs.length === 0 ? (
            <p className="text-[13.5px] text-muted">Még egy kínálatban sem szerepel.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-[14px]">
              {catalogs.map((c) => (
                <li key={c.id}>
                  <Link href={`/admin/kinalatok/${c.id}`} className="text-forest-800 underline decoration-forest-800/40 underline-offset-2 hover:decoration-forest-800">
                    {c.name}
                  </Link>{" "}
                  <span className="text-muted">({CATALOG_KIND[c.kind]}{c.kind === "etlap" ? `, ${huf(c.price)}` : ""})</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        {recipe.status === "jovahagyva" && (
          <Notice tone="info">Jóváhagyott recept összetevőinek változása visszavonja a súlyos allergiás értékeléseket.</Notice>
        )}
      </div>
    </>
  );
}
