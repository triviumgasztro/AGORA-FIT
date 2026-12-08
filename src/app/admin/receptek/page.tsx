import Link from "next/link";
import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { Badge, PageTitle, Table } from "@/components/admin/fields";
import { buttonStyle } from "@/components/admin/button-style";
import { liveAdmin } from "@/server/auth/session";
import { listRecipes } from "@/server/dal/admin-kinalat";
import { ALLERGEN_LABEL, RECIPE_STATUS, SLOT_LABEL } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Receptek" };

export default async function RecipesPage() {
  const { db, user } = await liveAdmin();
  const rows = await listRecipes(db, user);
  return (
    <>
      <PageTitle eyebrow="Kínálat" title="Receptek és allergének">
        <Link href="/admin/receptek/uj" className={buttonStyle("primary")}>
          <Plus className="size-4" aria-hidden /> Új recept
        </Link>
      </PageTitle>
      <Table head={["Megnevezés", "Étkezés", "Állapot", "Összetevő", "Allergének (összetevőként)"]} empty={rows.length === 0}>
        {rows.map((r) => (
          <tr key={r.id}>
            <td className="px-3 py-2">
              <Link href={`/admin/receptek/${r.id}`} className="font-medium text-forest-800 hover:underline">
                {r.name}
              </Link>
              {!r.active && <span className="ml-2"><Badge>inaktív</Badge></span>}
            </td>
            <td className="px-3 py-2">{SLOT_LABEL[r.slot]}</td>
            <td className="px-3 py-2">
              <Badge tone={RECIPE_STATUS[r.status].tone}>{RECIPE_STATUS[r.status].label}</Badge>
            </td>
            <td className="px-3 py-2 tabular-nums">{r.itemCount}</td>
            <td className="px-3 py-2">
              {r.allergenDataMissing && <Badge tone="bad">allergénadat hiányzik</Badge>}{" "}
              {r.allergens.length ? r.allergens.map((a) => ALLERGEN_LABEL[a].split(" ")[0]).join(", ") : !r.allergenDataMissing && r.itemCount > 0 ? <span className="text-muted">nincs</span> : null}
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}
