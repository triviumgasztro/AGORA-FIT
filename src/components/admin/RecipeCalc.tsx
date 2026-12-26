import { Badge, Section, Table } from "@/components/admin/fields";
import { Notice } from "@/components/ui/Notice";
import { dec, day, huf } from "@/lib/admin-labels";
import type { RecipeCalculation, RecipeVersionRow } from "@/server/dal/admin-recipe-calc";

/*
 * Admin, recipe page (H3–H4): one portion's cost and weight, and the recipe's versions. Read only.
 * Numbers come from the database (purchase prices, yields, the pricing version in force); nothing is assumed.
 */

const ft = (n: number | null | undefined, digits = 0) => (n === null || n === undefined ? "–" : `${dec(n, digits)} Ft`);
const pct = (n: number | null) => (n === null ? "–" : `${dec(n * 100, 1)}%`);

export function RecipeCalcSection({ calc }: { calc: RecipeCalculation }) {
  const b = calc.breakdown;
  return (
    <Section
      title="Kalkuláció – egy adag"
      description="Tájékoztató számítás az érvényes árazási verzióval és az alapanyagok rögzített nettó beszerzési árával. Beszerzendő mennyiség = adagban lévő mennyiség ÷ kihozatal; költség = beszerzendő × nettó ár. Az árak itt nem változnak."
    >
      <div data-recipe-calc>
        <Table head={["Alapanyag", "Az adagban", "Kihozatal", "Beszerzendő", "Nettó ár", "Ft / g (ml) az adagban", "Költség"]} empty={calc.lines.length === 0}>
          {calc.lines.map((l) => (
            <tr key={l.ingredientId} data-calc-line>
              <td className="px-3 py-2 font-medium">{l.name}</td>
              <td className="px-3 py-2 tabular-nums">
                {dec(l.amount, 1)} {l.unit} <span className="text-muted">({l.basis === "kesz" ? "kész" : "nyers"})</span>
              </td>
              <td className="px-3 py-2 tabular-nums">
                {dec(l.yieldFactor, 2)}
                {l.yieldFactor < 1 ? <span className="text-muted"> · {dec((1 - l.yieldFactor) * 100, 0)}% veszteség</span> : l.yieldFactor > 1 ? <span className="text-muted"> · ×{dec(l.yieldFactor, 2)} főzve</span> : null}
              </td>
              <td className="px-3 py-2 tabular-nums">
                {dec(l.purchased, 1)} {l.unit}
              </td>
              <td className="px-3 py-2 tabular-nums">{l.pricePerKg === null ? <Badge tone="warn">nincs ár</Badge> : `${huf(Math.round(l.pricePerKg))}/${l.unit === "ml" ? "l" : "kg"}`}</td>
              <td className="px-3 py-2 tabular-nums">{l.effectivePerUnit === null ? "–" : `${dec(l.effectivePerUnit, 3)} Ft`}</td>
              <td className="px-3 py-2 tabular-nums">{ft(l.cost, 1)}</td>
            </tr>
          ))}
        </Table>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-[13.5px] tabular-nums sm:grid-cols-2" data-calc-summary>
          <div className="flex justify-between gap-3">
            <dt className="text-ink-soft">Adagsúly</dt>
            <dd data-calc-portion>
              {dec(calc.portion.g, 0)} g{calc.portion.ml ? ` + ${dec(calc.portion.ml, 0)} ml` : ""}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink-soft">Alapanyagköltség (nettó)</dt>
            <dd data-calc-ingredient-cost>{calc.ingredientCost === null ? <Badge tone="warn">hiányos</Badge> : ft(calc.ingredientCost, 1)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink-soft">Ár most ({calc.listPriceSource === "fix_ar" ? "fix ár az étkezésre" : calc.listPriceSource === "alapanyag" ? "alapanyag-alapú" : "nincs"})</dt>
            <dd data-calc-list-price>{huf(calc.listPrice)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink-soft">Alapanyagköltség a bruttó ár arányában</dt>
            <dd>{pct(calc.ingredientShareOfGross)}</dd>
          </div>
          {calc.catalogPrices.map((c) => (
            <div key={c.catalog} className="flex justify-between gap-3">
              <dt className="text-ink-soft">Saját ár: {c.catalog}</dt>
              <dd>{huf(c.price)}</dd>
            </div>
          ))}
        </dl>
        {calc.missingPrices.length > 0 && (
          <Notice tone="warning" className="mt-3">
            Nincs nettó beszerzési ár: {calc.missingPrices.join(", ")}. Az alapanyag-alapú ár addig nem számolható; az árat az alapanyag oldalán lehet rögzíteni.
          </Notice>
        )}
        {b ? (
          <div className="mt-4" data-calc-breakdown>
            <p className="mb-2 text-[13px] font-semibold text-ink">Alapanyag-alapú ár lépései (az érvényes verzió szerint)</p>
            <Table head={["Lépés", "Összeg"]}>
              {[
                ["Alapanyagköltség", b.ingredientCost],
                ["Munkadíj (étkezéstípus szerint)", b.labour],
                ["Rezsi (adagonkénti + arányos)", b.overhead],
                ["Önköltség", b.cost],
                ["Haszon", b.profit],
                ["Nettó ár", b.net],
                ["ÁFA", b.vat],
                ["Bruttó, felfelé kerekítve", b.calculatedGross],
                [b.minimumApplied ? "Eladási ár (a minimumár érvényesült)" : "Eladási ár", b.gross],
              ].map(([label, v]) => (
                <tr key={label as string}>
                  <td className="px-3 py-1.5">{label}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{ft(v as number, 1)}</td>
                </tr>
              ))}
            </Table>
          </div>
        ) : (
          calc.breakdownIssue && (
            <p className="mt-3 text-[13px] text-muted" data-calc-issue>
              {calc.breakdownIssue}
            </p>
          )
        )}
      </div>
    </Section>
  );
}

export function RecipeVersionsSection({ versions }: { versions: RecipeVersionRow[] }) {
  return (
    <Section
      title="Verziók"
      description="Minden jóváhagyáskor és a jóváhagyott recept minden tartalmi változásakor új verzió készül, a recept teljes állapotával. Csak bővíthető; a már leadott rendelések a saját, rendeléskor tárolt adagjukat őrzik."
    >
      {versions.length === 0 ? (
        <p className="text-[13.5px] text-muted" data-recipe-versions-empty>
          Még nincs verzió: az első a jóváhagyáskor készül.
        </p>
      ) : (
        <ol className="flex flex-col gap-2" data-recipe-versions>
          {versions.map((v) => (
            <li key={v.version} className="rounded-[10px] border border-sand-200 bg-white p-3" data-recipe-version={v.version}>
              <details>
                <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1 text-[13.5px]">
                  <span className="font-semibold text-ink">{v.version}. verzió</span>
                  <span>{v.reason}</span>
                  <span className="text-muted">
                    {day(v.createdAt)} · {v.by ?? (v.byRole === "system" ? "rendszer" : v.byRole)}
                  </span>
                </summary>
                {v.changes.length > 0 && (
                  <ul className="mt-2 list-disc pl-5 text-[13px] text-ink-soft" data-recipe-version-changes>
                    {v.changes.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                )}
                <p className="mt-2 text-[12.5px] text-muted">
                  Összetevők ebben a verzióban:{" "}
                  {v.snapshot.items.map((i) => `${i.ingredient} ${dec(Number(i.amount), 1)} ${i.unit}`).join(", ") || "–"}
                </p>
              </details>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}
