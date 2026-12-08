import Link from "next/link";
import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Check, Input, PageTitle, Section, Table } from "@/components/admin/fields";
import { liveAdmin } from "@/server/auth/session";
import { listCatalogs } from "@/server/dal/admin-kinalat";
import { CATALOG_KIND } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Kínálatok" };

export default async function CatalogsPage() {
  const { db, user } = await liveAdmin();
  const rows = await listCatalogs(db, user);
  return (
    <>
      <PageTitle eyebrow="Kínálat" title="Kínálatok és étlap" />
      <p className="mb-5 max-w-3xl text-[14px] text-ink-soft">
        Az edzők csak a nekik kiosztott általános kínálatokból állíthatnak össze étrendet; az MI csak az MI-kínálatból; az
        étlapról bárki rendelhet, alapadaggal. Kínálatba csak jóváhagyott recept kerülhet.
      </p>
      <Table head={["Megnevezés", "Típus", "Recept", "Edző", "Állapot"]}>
        {rows.map((c) => (
          <tr key={c.id}>
            <td className="px-3 py-2">
              <Link href={`/admin/kinalatok/${c.id}`} className="font-medium text-forest-800 hover:underline">
                {c.name}
              </Link>
            </td>
            <td className="px-3 py-2">{CATALOG_KIND[c.kind]}</td>
            <td className="px-3 py-2 tabular-nums">{c.recipeCount}</td>
            <td className="px-3 py-2 tabular-nums">{c.kind === "altalanos" ? c.trainerCount : "–"}</td>
            <td className="px-3 py-2">{c.active ? <Badge tone="good">aktív</Badge> : <Badge>inaktív</Badge>}</td>
          </tr>
        ))}
      </Table>
      <Section title="Új általános kínálat" className="mt-6">
        <AdminForm op="catalog.save" submitLabel="Létrehozás">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Megnevezés" name="name" required />
            <Input label="Leírás" name="description" />
          </div>
          <Check name="active" defaultChecked label="Aktív" />
        </AdminForm>
      </Section>
    </>
  );
}
