import Link from "next/link";
import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Section, Table } from "@/components/admin/fields";
import { Notice } from "@/components/ui/Notice";
import { ALLERGEN_LABEL, SLOT_LABEL, day } from "@/lib/admin-labels";
import { ACTIVITY_LABEL, GOAL_LABEL, SEX_LABEL, TARGET_REVIEW_LABEL, TARGET_REVIEW_REASON, WORK_LABEL } from "@/lib/ai-planner/targets";
import { ORDER_STATUS_LABEL } from "@/lib/order-labels";
import { formatDateRange } from "@/lib/format";
import type { Allergen } from "@/server/db/schema";
import { liveAdmin } from "@/server/auth/session";
import { checkMiCatalog, getAiReview, listAiGuests, listFailedGenerations, type AiReviewRow } from "@/server/dal/admin-ai";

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
  const [guests, failed, mi, review] = await Promise.all([
    listAiGuests(db, user),
    listFailedGenerations(db, user, 50),
    checkMiCatalog(db, user),
    getAiReview(db, user),
  ]);
  const pending = review.rows.filter((r) => r.status === "felulvizsgalatra_var");
  const decided = review.rows.filter((r) => r.status !== "felulvizsgalatra_var");
  const range = review.settings;
  return (
    <>
      <PageTitle eyebrow="Önálló étrendtervezés" title="MI-étrendek" />
      <p className="mb-6 max-w-3xl text-[14px] text-ink-soft">
        A tervező szabályalapú, az AGORA saját rendszerében fut, és csak az MI-kínálat jóváhagyott, aktív receptjeiből választ. Hogy mely ételeket
        használhat, azt az MI-kínálat receptlistája dönti el; a receptek tápértéke és allergénadata a receptoldalon módosítható.
      </p>

      <div className="flex flex-col gap-8">
        <Section
          title={`Célértékek szakmai ellenőrzése (${pending.length} vár)`}
          description="Ellenőrzésre váró vagy elutasított célértékkel a vendég nem tervezhet és nem aktiválhat MI-étrendet. Az étlapról rendelhet."
        >
          <div data-ai-review-settings className="mb-4 max-w-3xl">
            {range.kcalMax === null ? (
              <Notice tone="warning" title="Nincs rögzítve automatikusan elfogadható tartomány">
                Amíg nincs rögzítve, minden MI-célérték szakmai ellenőrzésre vár. A tartományt a rendszer nem javasolja: szakember (pl.
                dietetikus) véleménye alapján kell megadni, a döntés alapjával együtt.
              </Notice>
            ) : (
              <p className="text-[14px] text-ink-soft">
                Automatikusan elfogadható napi energiacél: {range.kcalMin !== null ? `${range.kcalMin}–` : "legfeljebb "}
                {range.kcalMax} kcal.
                {range.basis && <span className="block text-[12.5px] text-muted">Alap: „{range.basis}”{range.updatedBy ? ` · ${range.updatedBy}` : ""}{range.updatedAt ? ` · ${day(range.updatedAt)}` : ""}</span>}
              </p>
            )}
            <AdminForm op="aiReview.settings" layout="inline" submitLabel="Tartomány rögzítése" variant="secondary" className="mt-3">
              <Input label="Alsó határ, kcal (üres = nincs)" name="kcalMin" type="number" min={1} step={1} defaultValue={range.kcalMin ?? ""} className="w-40" />
              <Input label="Felső határ, kcal (üres = mindent ellenőrzünk)" name="kcalMax" type="number" min={1} step={1} defaultValue={range.kcalMax ?? ""} className="w-48" />
              <Input label="A döntés szakmai alapja (kötelező)" name="basis" required maxLength={450} className="w-72" />
            </AdminForm>
            <p className="mt-2 text-[12.5px] text-muted">
              A választott aktivitási szintet a tartománytól függetlenül ellenőrzésre küldjük, ha magasabb annál, amit a vendég munkája és heti
              edzésszáma alátámaszt.
            </p>
          </div>
          <Table head={["Vendég", "Adatok", "Számítás", "Célérték", "Miért vár", "Döntés"]} empty={pending.length === 0} label="Ellenőrzésre váró célértékek">
            {pending.map((r) => (
              <ReviewRow key={r.customerId} r={r} />
            ))}
          </Table>
          {decided.length > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-[13.5px] font-medium text-forest-800">Korábbi döntések ({decided.length})</summary>
              <Table head={["Vendég", "Célérték", "Döntés", "Alap"]} label="Korábbi döntések">
                {decided.map((r) => (
                  <tr key={r.customerId} data-ai-review-decided={r.email}>
                    <td className="px-3 py-2">{r.name}</td>
                    <td className="px-3 py-2 tabular-nums">{r.kcal} kcal</td>
                    <td className="px-3 py-2">
                      <Badge tone={r.status === "jovahagyva" ? "good" : "bad"}>{TARGET_REVIEW_LABEL[r.status]}</Badge>
                      <span className="block text-[12.5px] text-muted">{r.decidedAt ? day(r.decidedAt) : ""}{r.decidedBy ? ` · ${r.decidedBy}` : ""}</span>
                    </td>
                    <td className="px-3 py-2 text-[12.5px] text-ink-soft">„{r.note}”</td>
                  </tr>
                ))}
              </Table>
            </details>
          )}
        </Section>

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
                  {!g.paused && g.targetReview && g.targetReview !== "nem_kell" && (
                    <span className="block"><Badge tone={g.targetReview === "jovahagyva" ? "good" : "warn"}>{TARGET_REVIEW_LABEL[g.targetReview]}</Badge></span>
                  )}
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

const n1 = (v: number) => v.toLocaleString("hu-HU", { maximumFractionDigits: 1 });

/** One guest's targets waiting for a decision: the inputs, the formula's steps, the reasons and the two decisions. */
function ReviewRow({ r }: { r: AiReviewRow }) {
  return (
    <tr data-ai-review={r.email} className="align-top">
      <td className="px-3 py-2 font-medium">
        <Link href={`/admin/vendegek/${r.customerId}`} className="text-forest-800 hover:underline">
          {r.name}
        </Link>
        <span className="block text-[12.5px] font-normal text-muted">{r.email}</span>
        {r.hasActivePlan && (
          <span className="block">
            <Badge tone="warn">korábbi aktív terve van</Badge>
          </span>
        )}
      </td>
      <td className="px-3 py-2 text-[12.5px]">
        {SEX_LABEL[r.sex as keyof typeof SEX_LABEL] ?? r.sex}, {r.age} év, {r.heightCm} cm, {n1(r.weightKg)} kg (BMI {n1(r.bmi)})
        {r.targetWeightKg !== null && <span className="block">célsúly {n1(r.targetWeightKg)} kg</span>}
        <span className="block">{GOAL_LABEL[r.goal as keyof typeof GOAL_LABEL] ?? r.goal}</span>
        <span className="block">
          {WORK_LABEL[r.workType]}, heti {r.trainingPerWeek} edzés
        </span>
      </td>
      <td className="px-3 py-2 text-[12.5px] tabular-nums">
        alapanyagcsere {r.bmr} kcal
        <span className="block">
          × {String(r.activityFactor).replace(".", ",")} ({ACTIVITY_LABEL[r.activity].split(" (")[0]}) = {r.tdee} kcal
        </span>
        <span className="block text-muted">a válaszai alapján javasolt szint: {ACTIVITY_LABEL[r.supportedActivity].split(" (")[0]}</span>
        <span className="block text-muted">{r.formulaVersion}</span>
      </td>
      <td className="px-3 py-2 tabular-nums" data-ai-review-kcal>
        <span className="font-semibold">{r.kcal} kcal</span>
        <span className="block text-[12.5px] text-muted">
          F {r.protein} g · Sz {r.carbs} g · Zs {r.fat} g
        </span>
      </td>
      <td className="px-3 py-2 text-[12.5px] text-ink-soft">
        <ul className="list-disc pl-4">
          {r.reasons.map((x) => (
            <li key={x}>{TARGET_REVIEW_REASON[x] ?? x}</li>
          ))}
        </ul>
      </td>
      <td className="px-3 py-2">
        <AdminForm op="aiReview.decide" hidden={{ customerId: r.customerId, decision: "jovahagy" }} submitLabel="Jóváhagyás" variant="secondary">
          <Input label="Szakmai alap (kötelező)" name="basis" required maxLength={450} className="w-56" />
        </AdminForm>
        <AdminForm op="aiReview.decide" hidden={{ customerId: r.customerId, decision: "elutasit" }} submitLabel="Elutasítás" variant="danger" className="mt-2">
          <Input label="Indoklás a vendégnek (kötelező)" name="basis" required maxLength={450} className="w-56" />
        </AdminForm>
      </td>
    </tr>
  );
}
