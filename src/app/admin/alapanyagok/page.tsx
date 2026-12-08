import Link from "next/link";
import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { Badge, PageTitle, Table } from "@/components/admin/fields";
import { buttonStyle } from "@/components/admin/button-style";
import { liveAdmin } from "@/server/auth/session";
import { listIngredients } from "@/server/dal/admin-kinalat";
import { ALLERGEN_LABEL, dec, huf } from "@/lib/admin-labels";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Alapanyagok" };

const FILTERS = [
  { key: "", label: "Mind" },
  { key: "allergen", label: "Allergénadat hiányzik" },
  { key: "ar", label: "Ár hiányzik" },
  { key: "inaktiv", label: "Inaktív" },
] as const;

export default async function IngredientsPage({ searchParams }: { searchParams: Promise<{ q?: string; szuro?: string }> }) {
  const { db, user } = await liveAdmin();
  const { q = "", szuro = "" } = await searchParams;
  const all = await listIngredients(db, user);
  const needle = q.trim().toLowerCase();
  const rows = all.filter(
    (i) =>
      (!needle || i.name.toLowerCase().includes(needle) || i.slug.includes(needle) || i.category.toLowerCase().includes(needle)) &&
      (szuro !== "allergen" || i.allergens === null) &&
      (szuro !== "ar" || i.purchasePricePerKg === null) &&
      (szuro === "inaktiv" ? !i.active : true),
  );

  return (
    <>
      <PageTitle eyebrow="Kínálat" title="Alapanyagok">
        <Link href="/admin/alapanyagok/uj" className={buttonStyle("primary")}>
          <Plus className="size-4" aria-hidden /> Új alapanyag
        </Link>
      </PageTitle>
      <form className="mb-4 flex flex-wrap items-center gap-2" role="search">
        <input
          name="q"
          defaultValue={q}
          placeholder="Keresés név, azonosító vagy kategória szerint"
          className="h-9 w-full max-w-sm rounded-full border border-sand-200 bg-white px-4 text-[14px] focus:border-forest-700 focus:outline-none"
        />
        {szuro && <input type="hidden" name="szuro" value={szuro} />}
        <button className={buttonStyle("secondary")}>Keresés</button>
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={{ pathname: "/admin/alapanyagok", query: { ...(q ? { q } : {}), ...(f.key ? { szuro: f.key } : {}) } }}
              className={cn("rounded-full px-3 py-1 text-[12.5px]", szuro === f.key ? "bg-forest-800 text-cream" : "text-muted hover:text-ink")}
            >
              {f.label}
            </Link>
          ))}
        </div>
      </form>
      <Table head={["Megnevezés", "Kategória", "kcal / fehérje / szénhidrát / zsír", "Beszerzési ár", "Allergének", ""]} empty={rows.length === 0}>
        {rows.map((i) => (
          <tr key={i.id} className={cn(!i.active && "text-muted")}>
            <td className="px-3 py-2">
              <Link href={`/admin/alapanyagok/${i.id}`} className="font-medium text-forest-800 hover:underline">
                {i.name}
              </Link>
              <span className="block text-[12px] text-muted">{i.slug}</span>
            </td>
            <td className="px-3 py-2">{i.category || "–"}</td>
            <td className="px-3 py-2 tabular-nums">
              {dec(i.kcal, 0)} / {dec(i.protein)} / {dec(i.carbs)} / {dec(i.fat)}
            </td>
            <td className="px-3 py-2 tabular-nums">{i.purchasePricePerKg === null ? <Badge tone="warn">nincs</Badge> : `${huf(Math.round(i.purchasePricePerKg))}/${i.unit === "ml" ? "l" : "kg"}`}</td>
            <td className="px-3 py-2">
              {i.allergens === null ? (
                <Badge tone="bad">hiányzik</Badge>
              ) : i.allergens.length === 0 ? (
                <span className="text-muted">nincs</span>
              ) : (
                i.allergens.map((a) => ALLERGEN_LABEL[a].split(" ")[0]).join(", ")
              )}
            </td>
            <td className="px-3 py-2 text-right">
              {i.standalone && <Badge>önálló</Badge>} {!i.active && <Badge>inaktív</Badge>}
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}
