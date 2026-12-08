import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Check, Input, NumberInput, PageTitle, Section, Select, Table } from "@/components/admin/fields";
import { liveAdmin } from "@/server/auth/session";
import { getCatalog } from "@/server/dal/admin-kinalat";
import { CATALOG_KIND, RECIPE_STATUS, SLOT_LABEL, dec } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Kínálat" };

export default async function CatalogPage({ params }: { params: Promise<{ id: string }> }) {
  const { db, user } = await liveAdmin();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const data = await getCatalog(db, user, id);
  if (!data) notFound();
  const { catalog, recipes, ingredients, trainers, options } = data;
  const menu = catalog.kind === "etlap";

  return (
    <>
      <PageTitle eyebrow={CATALOG_KIND[catalog.kind]} title={catalog.name} />
      <div className="flex flex-col gap-5">
        <Section
          title={menu ? "Ételek az étlapon" : "Receptek"}
          description={
            menu
              ? "Alapadaggal rendelhető ételek. Az ár az alapadag bruttó ára; üresen az árazási beállítás szerint számoljuk. A rendelés bekötése (4d) után lép életbe."
              : "Ezekből állíthatnak össze étrendet azok, akiknek a kínálat ki van osztva."
          }
        >
          <Table head={["Recept", "Étkezés", "Állapot", ...(menu ? ["Ár"] : []), ""]} empty={recipes.length === 0}>
            {recipes.map((r) => (
              <tr key={r.recipeId}>
                <td className="px-3 py-2">
                  <Link href={`/admin/receptek/${r.recipeId}`} className="font-medium text-forest-800 hover:underline">
                    {r.name}
                  </Link>
                </td>
                <td className="px-3 py-2">{SLOT_LABEL[r.slot]}</td>
                <td className="px-3 py-2">
                  <Badge tone={RECIPE_STATUS[r.status].tone}>{RECIPE_STATUS[r.status].label}</Badge>
                  {r.status !== "jovahagyva" && <span className="ml-1 text-[12px] text-muted">(nem kínálható)</span>}
                </td>
                {menu && (
                  <td className="px-3 py-2">
                    <AdminForm op="catalog.recipe.price" hidden={{ catalogId: id, recipeId: r.recipeId }} layout="inline" submitLabel="Ár mentése" variant="secondary">
                      <NumberInput label="Ft" name="price" defaultValue={r.price ?? ""} className="w-28" />
                    </AdminForm>
                  </td>
                )}
                <td className="px-3 py-2 text-right">
                  <AdminForm op="catalog.recipe.remove" hidden={{ catalogId: id, recipeId: r.recipeId }} submitLabel="Eltávolítás" variant="link" layout="inline" confirm={`Eltávolítod: ${r.name}?`} />
                </td>
              </tr>
            ))}
          </Table>
          {options.recipes.length > 0 ? (
            <AdminForm op="catalog.recipe.add" hidden={{ catalogId: id }} layout="inline" submitLabel="Hozzáadás" className="mt-4">
              <Select label="Jóváhagyott recept" name="recipeId" options={options.recipes.map((r) => ({ value: r.id, label: r.name }))} className="min-w-64" />
              {menu && <NumberInput label="Ár (Ft)" name="price" className="w-28" />}
            </AdminForm>
          ) : (
            <p className="mt-3 text-[13px] text-muted">Nincs több hozzáadható jóváhagyott recept.</p>
          )}
        </Section>

        {!menu && (
          <Section title="Önálló komponensek" description="Összeállított ételhez (pl. rizs + csirkemell) használható alapanyagok, megengedett mennyiségi tartománnyal.">
            <Table head={["Alapanyag", "Tartomány", ""]} empty={ingredients.length === 0}>
              {ingredients.map((i) => (
                <tr key={i.ingredientId}>
                  <td className="px-3 py-2 font-medium">{i.name}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {dec(i.minAmount)}–{dec(i.maxAmount)} {i.unit}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <AdminForm op="catalog.ingredient.remove" hidden={{ catalogId: id, ingredientId: i.ingredientId }} submitLabel="Eltávolítás" variant="link" layout="inline" />
                  </td>
                </tr>
              ))}
            </Table>
            {options.ingredients.length > 0 ? (
              <AdminForm op="catalog.ingredient.add" hidden={{ catalogId: id }} layout="inline" submitLabel="Hozzáadás" className="mt-4">
                <Select label="Önállóan használható alapanyag" name="ingredientId" options={options.ingredients.map((i) => ({ value: i.id, label: i.name }))} className="min-w-64" />
                <NumberInput label="Min." name="minAmount" required className="w-24" />
                <NumberInput label="Max." name="maxAmount" required className="w-24" />
              </AdminForm>
            ) : (
              <p className="mt-3 text-[13px] text-muted">Nincs hozzáadható alapanyag (önállóan használható, aktív, kitöltött allergénadattal).</p>
            )}
          </Section>
        )}

        {catalog.kind === "altalanos" && (
          <Section title="Edzők" description="Akiknek ez a kínálat ki van osztva.">
            {trainers.length === 0 ? (
              <p className="text-[13.5px] text-muted">Még senkinek.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {trainers.map((tr) => (
                  <li key={tr.trainerId} className="flex items-center gap-3 text-[14px]">
                    <Link href={`/admin/edzok/${tr.trainerId}`} className="text-forest-800 hover:underline">
                      {tr.name}
                    </Link>
                    <AdminForm op="catalog.trainer.remove" hidden={{ catalogId: id, trainerId: tr.trainerId }} submitLabel="Visszavonás" variant="link" layout="inline" />
                  </li>
                ))}
              </ul>
            )}
            {options.trainers.length > 0 && (
              <AdminForm op="catalog.trainer.add" hidden={{ catalogId: id }} layout="inline" submitLabel="Kiosztás" className="mt-4">
                <Select label="Edző" name="trainerId" options={options.trainers.map((t) => ({ value: t.id, label: t.name }))} className="min-w-56" />
              </AdminForm>
            )}
          </Section>
        )}

        <Section title="Adatok">
          <AdminForm op="catalog.save" hidden={{ id }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Megnevezés" name="name" required defaultValue={catalog.name} />
              <Input label="Leírás" name="description" defaultValue={catalog.description} />
            </div>
            <Check name="active" defaultChecked={catalog.active} label="Aktív" hint={catalog.kind !== "altalanos" ? "Az MI-kínálatból és az étlapból egyszerre egy lehet aktív." : undefined} />
          </AdminForm>
        </Section>
      </div>
    </>
  );
}
