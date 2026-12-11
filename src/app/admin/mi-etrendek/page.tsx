import Link from "next/link";
import type { Metadata } from "next";
import { Badge, PageTitle, Section, Table } from "@/components/admin/fields";
import { ALLERGEN_LABEL, SLOT_LABEL, day } from "@/lib/admin-labels";
import { GOAL_LABEL } from "@/lib/ai-planner/targets";
import { ORDER_STATUS_LABEL } from "@/lib/order-labels";
import { formatDateRange } from "@/lib/format";
import type { Allergen } from "@/server/db/schema";
import { liveAdmin } from "@/server/auth/session";
import { checkMiCatalog, listAiGuests, listFailedGenerations } from "@/server/dal/admin-ai";

export const metadata: Metadata = { title: "MI-étrendek" };

const r0 = (n: number) => Math.round(n);
const KIND = { het: "heti terv", nap: "nap újratervezése", etkezes: "étkezés újratervezése" } as Record<string, string>;
const PATH = { onallo: "Önálló (MI)", rendeles: "Csak rendelés", edzoi: "Edzői" } as const;
const allergenList = (xs: string[]) => xs.map((a) => ALLERGEN_LABEL[a as Allergen]?.split(" ")[0].toLowerCase() ?? a).join(", ");

/**
 * Self-service (MI) planning for the admin: the guests who plan for themselves and their orders, the failed
 * generations (usually a narrow MI catalogue), and a check of the MI catalogue's dishes. The questionnaire's
 * health answers are never stored or shown; only whether planning is paused.
 */
export default async function AiPlansPage() {
  const { db, user } = await liveAdmin();
  const [guests, failed, mi] = await Promise.all([listAiGuests(db, user), listFailedGenerations(db, user, 50), checkMiCatalog(db, user)]);
  return (
    <>
      <PageTitle eyebrow="Önálló étrendtervezés" title="MI-étrendek" />
      <p className="mb-6 max-w-3xl text-[14px] text-ink-soft">
        A tervező szabályalapú, az AGORA saját rendszerében fut, és csak az MI-kínálat jóváhagyott, aktív receptjeiből választ. Hogy mely ételeket
        használhat, azt az MI-kínálat receptlistája dönti el; a receptek tápértéke és allergénadata a receptoldalon módosítható.
      </p>

      <div className="flex flex-col gap-8">
        <Section title={`MI-étrendes vendégek (${guests.length})`} description="Edző nélküli vendégek, akik saját étrendet terveznek vagy terveztek. A kérdőív egészségügyi válaszait nem tároljuk.">
          <Table head={["Vendég", "Útvonal", "Cél", "Étrend", "Utolsó tervezés", "Rendelések", "Utolsó rendelés"]} empty={guests.length === 0}>
            {guests.map((g) => (
              <tr key={g.customerId} data-ai-guest={g.email}>
                <td className="px-3 py-2 font-medium">
                  <Link href={`/admin/vendegek/${g.customerId}`} className="text-forest-800 hover:underline">
                    {g.name}
                  </Link>
                  <span className="block text-[12.5px] font-normal text-muted">{g.email}</span>
                </td>
                <td className="px-3 py-2">
                  {g.path ? PATH[g.path] : <span className="text-muted">–</span>}
                  {g.hasTrainer && <span className="block"><Badge>edzőhöz kapcsolva</Badge></span>}
                  {!g.consent && <span className="block"><Badge tone="warn">nincs hozzájárulás</Badge></span>}
                </td>
                <td className="px-3 py-2">
                  {g.goal ? `${GOAL_LABEL[g.goal as keyof typeof GOAL_LABEL] ?? g.goal}` : <span className="text-muted">nincs kérdőív</span>}
                  {g.targetKcal !== null && !g.paused && <span className="block text-[12.5px] text-muted">{g.targetKcal} kcal · {g.mealsPerDay} étkezés</span>}
                  {g.paused && <span className="block"><Badge tone="warn">tervezés szünetel</Badge></span>}
                </td>
                <td className="px-3 py-2">
                  {g.activePlan ? (
                    <>
                      <Badge tone="good">aktív</Badge>
                      <span className="block text-[12.5px] text-muted">{formatDateRange(g.activePlan.validFrom, g.activePlan.validTo)}</span>
                    </>
                  ) : g.hasDraft ? (
                    <Badge>piszkozat</Badge>
                  ) : (
                    <span className="text-muted">–</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {g.lastGeneration ? (
                    <>
                      <Badge tone={g.lastGeneration.ok ? "good" : "bad"}>{g.lastGeneration.ok ? "sikeres" : "sikertelen"}</Badge>
                      <span className="block text-[12.5px] text-muted">{day(g.lastGeneration.at)}</span>
                    </>
                  ) : (
                    <span className="text-muted">–</span>
                  )}
                </td>
                <td className="px-3 py-2 tabular-nums">
                  {g.orders}
                  {g.aiOrders > 0 && <span className="block text-[12.5px] text-muted">ebből MI-étrendből: {g.aiOrders}</span>}
                </td>
                <td className="px-3 py-2">
                  {g.lastOrder ? (
                    <Link href={`/admin/rendelesek/${g.lastOrder.id}`} className="text-forest-800 hover:underline">
                      {g.lastOrder.number}
                      <span className="block text-[12.5px] text-muted">
                        {ORDER_STATUS_LABEL[g.lastOrder.status] ?? g.lastOrder.status}
                      </span>
                    </Link>
                  ) : (
                    <span className="text-muted">–</span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </Section>

        <Section
          title={`Sikertelen tervezések (${failed.length})`}
          description="Ha a célértékek a kínálatból nem érhetők el a tűréshatáron belül, a tervező nem ad ki pontatlan étrendet. A megoldás jellemzően az MI-kínálat bővítése."
        >
          <Table head={["Időpont", "Vendég", "Művelet", "Ok"]} empty={failed.length === 0}>
            {failed.map((f) => (
              <tr key={f.id} data-failed-generation>
                <td className="px-3 py-2 whitespace-nowrap">{day(f.at)}</td>
                <td className="px-3 py-2">
                  <Link href={`/admin/vendegek/${f.customerId}`} className="text-forest-800 hover:underline">
                    {f.name}
                  </Link>
                </td>
                <td className="px-3 py-2">{KIND[f.kind] ?? f.kind}</td>
                <td className="px-3 py-2 text-[13px]">{f.reason}</td>
              </tr>
            ))}
          </Table>
        </Section>

        <Section
          title="MI-kínálat ellenőrzése"
          description="Tápérték a recept alapadagjára (a tervező ezt az összetevők tartományán és az adagszorzón belül igazítja). A hiányos ételeket a tervező kihagyja."
          actions={
            <div className="flex flex-wrap gap-3">
              {mi.catalogs.map((c) => (
                <Link key={c.id} href={`/admin/kinalatok/${c.id}`} className="text-[13.5px] font-medium text-forest-800 hover:underline">
                  {c.name} – ételek kezelése{!c.active && " (inaktív)"}
                </Link>
              ))}
            </div>
          }
        >
          <p className="mb-3 text-[13.5px] text-ink-soft" data-mi-per-slot>
            Tervezhető ételek étkezésenként:{" "}
            {(Object.keys(SLOT_LABEL) as (keyof typeof SLOT_LABEL)[]).map((s) => `${SLOT_LABEL[s]} ${mi.perSlot[s] ?? 0}`).join(" · ")}
          </p>
          <Table head={["Étel", "Étkezés", "kcal", "F", "Sz", "Zs", "Allergének", "Nyomokban", "MI-étrendekben", "Ellenőrzés"]} empty={mi.recipes.length === 0}>
            {mi.recipes.map((r) => (
              <tr key={`${r.catalogId}-${r.recipeId}`} data-mi-recipe={r.recipeId}>
                <td className="px-3 py-2 font-medium">
                  <Link href={`/admin/receptek/${r.recipeId}`} className="text-forest-800 hover:underline">
                    {r.name}
                  </Link>
                </td>
                <td className="px-3 py-2">{SLOT_LABEL[r.slot]}</td>
                <td className="px-3 py-2 tabular-nums">{r0(r.nutrition.kcal)}</td>
                <td className="px-3 py-2 tabular-nums">{r0(r.nutrition.protein)}</td>
                <td className="px-3 py-2 tabular-nums">{r0(r.nutrition.carbs)}</td>
                <td className="px-3 py-2 tabular-nums">{r0(r.nutrition.fat)}</td>
                <td className="px-3 py-2 text-[12.5px]">{r.allergens.length ? allergenList(r.allergens) : <span className="text-muted">–</span>}</td>
                <td className="px-3 py-2 text-[12.5px]">{r.crossContact.length ? allergenList(r.crossContact) : <span className="text-muted">–</span>}</td>
                <td className="px-3 py-2 tabular-nums">{r.usedInPlans}</td>
                <td className="px-3 py-2 text-[12.5px]">
                  {r.problems.length === 0 ? <Badge tone="good">rendben</Badge> : r.problems.map((p) => <span key={p} className="block text-danger">{p}</span>)}
                </td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
    </>
  );
}
