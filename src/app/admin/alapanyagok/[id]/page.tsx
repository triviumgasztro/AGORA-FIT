import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageTitle, Section } from "@/components/admin/fields";
import { IngredientForm } from "@/components/admin/IngredientForm";
import { liveAdmin } from "@/server/auth/session";
import { getIngredient } from "@/server/dal/admin-kinalat";
import { day, huf } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Alapanyag" };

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
          <IngredientForm value={ing} />
        </Section>
        <div className="grid gap-5 lg:grid-cols-2">
          <Section title="Receptekben" description="Ha az allergénadat változik, ezek súlyos allergiás értékelései automatikusan visszavonódnak.">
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
