import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { PageTitle } from "@/components/admin/fields";
import { liveAdmin } from "@/server/auth/session";
import { adminOverview } from "@/server/dal/admin-kinalat";

export const metadata: Metadata = { title: "Áttekintés" };

export default async function AdminHomePage() {
  const { db, user } = await liveAdmin();
  const s = await adminOverview(db, user);
  const todo = [
    s.ordersNew > 0 && { href: "/admin/rendelesek?allapot=leadva", text: `${s.ordersNew} új rendelés vár visszaigazolásra.` },
    s.ordersWithConflict > 0 && { href: "/admin/rendelesek?allapot=aktiv", text: `${s.ordersWithConflict} folyamatban lévő rendelésben allergiaütközés van – egyeztess a vendéggel.` },
    s.refundsPending > 0 && { href: "/admin/rendelesek?allapot=lemondva", text: `${s.refundsPending} lemondott rendelés visszatérítésre vár.` },
    s.ingredientsWithoutAllergens > 0 && { href: "/admin/alapanyagok?szuro=allergen", text: `${s.ingredientsWithoutAllergens} alapanyag allergénadata hiányzik – addig a receptjeik nem hagyhatók jóvá.` },
    s.ingredientsWithoutPrice > 0 && { href: "/admin/alapanyagok?szuro=ar", text: `${s.ingredientsWithoutPrice} alapanyagnak nincs beszerzési ára.` },
    s.recipesDraft > 0 && { href: "/admin/receptek", text: `${s.recipesDraft} recept piszkozat.` },
    s.assessmentsPending > 0 && { href: "/admin/receptek", text: `${s.assessmentsPending} súlyos allergiás kockázatértékelés vár egy második admin jóváhagyására.` },
    s.menuRecipes === 0 && { href: "/admin/kinalatok", text: "Az étlapon még nincs étel." },
    s.activeRiskNotice === 0 && { href: "/admin/tajekoztato", text: "Nincs érvényes kockázati tájékoztató – rendelést leadni csak ennek elfogadásával lehet majd." },
  ].filter(Boolean) as { href: string; text: string }[];

  const tiles = [
    { label: "Folyamatban lévő rendelés", value: s.ordersActive, href: "/admin/rendelesek?allapot=aktiv" },
    { label: "Aktív alapanyag", value: s.ingredients, href: "/admin/alapanyagok" },
    { label: "Jóváhagyott recept", value: s.recipesApproved, href: "/admin/receptek" },
    { label: "Étel az étlapon", value: s.menuRecipes, href: "/admin/kinalatok" },
    { label: "Aktív edző", value: s.trainers, href: "/admin/edzok" },
    { label: "Vendég", value: s.customers, href: "/admin/vendegek" },
  ];

  return (
    <>
      <PageTitle eyebrow="AGORA FIT admin" title="Áttekintés" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="press rounded-[var(--radius-card)] border border-sand-200 bg-paper p-4 hover:border-forest-800/30">
            <p className="text-[12.5px] text-muted">{t.label}</p>
            <p className="mt-1 font-display text-[28px] font-medium tabular-nums text-ink">{t.value}</p>
          </Link>
        ))}
      </div>
      <h2 className="mt-10 font-display text-[19px] font-medium text-ink">Teendők</h2>
      {todo.length === 0 ? (
        <p className="mt-2 text-[14px] text-muted">Nincs nyitott teendő.</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {todo.map((t) => (
            <li key={t.text}>
              <Link href={t.href} className="press flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-sand-200 bg-paper px-4 py-3 text-[14px] text-ink-soft hover:border-forest-800/30">
                {t.text}
                <ArrowRight className="size-4 shrink-0 text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
