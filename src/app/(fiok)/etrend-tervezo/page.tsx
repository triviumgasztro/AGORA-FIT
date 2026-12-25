import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowRight, CalendarRange, PencilLine } from "lucide-react";
import { Screen, ScreenHeader, SectionTitle } from "@/components/app/Screen";
import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { redirect } from "next/navigation";
import { ConsentForm, GenerateForm, OrderOnlyForm, PathChooser } from "@/components/ai/AiForms";
import { formatDateRange } from "@/lib/format";
import { ACTIVITY_LABEL, DIET_STYLE_LABEL, GOAL_LABEL, lossOutlook, PACE_LABEL, TARGET_REVIEW_REASON } from "@/lib/ai-planner/targets";
import { todayIso } from "@/lib/ordering/calendar";
import { liveCustomer } from "@/server/auth/session";
import { getAiStatus } from "@/server/dal/ai-plan";

export const metadata: Metadata = { title: "Céljaim és saját étrend" };

const TITLE = "Céljaim és saját étrend";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="type-small text-muted">{label}</span>
      <span className="type-title tabular text-ink">{value}</span>
    </div>
  );
}

function requestTime() {
  return Date.now();
}

export default async function PlannerPage({ searchParams }: { searchParams: Promise<{ mentve?: string }> }) {
  const live = await liveCustomer();
  if (!live) {
    return (
      <Screen className="max-w-2xl">
        <ScreenHeader back={{ href: "/profil", label: "Fiók" }} title={TITLE} />
        <Notice tone="info">
          Az előnézetben nincs fiók és mentés: a saját, MI-vel tervezett étrendet bejelentkezve, a saját fiókodban készítheted el.
        </Notice>
      </Screen>
    );
  }
  await connection();
  const [s, params] = await Promise.all([getAiStatus(live.db, live.user, todayIso(requestTime())), searchParams]);
  const header = (
    <ScreenHeader
      back={{ href: "/profil", label: "Fiók" }}
      eyebrow="Önálló étrendtervezés"
      title={TITLE}
      description="A céljaid alapján, kizárólag az AGORA jóváhagyott ételeiből állítunk össze heti étrendet. Nem orvosi vagy terápiás étrend."
    />
  );

  if (s.hasTrainer) {
    return (
      <Screen className="max-w-2xl">
        {header}
        <Notice tone="info" title="Az étrendedet az edződ készíti">
          Edzőhöz kapcsolódó vendégként az edződ állítja össze és teszi közzé az étrendedet; az önálló tervező ilyenkor nem érhető el.
        </Notice>
        <div className="mt-5">
          <ButtonLink href="/etrend" variant="secondary">
            Hét nézet
          </ButtonLink>
        </div>
      </Screen>
    );
  }

  if (s.path !== "onallo") {
    return (
      <Screen className="max-w-2xl">
        {header}
        {s.path === "rendeles" && (
          <Notice tone="info" className="mb-5" title="Most csak rendelsz">
            Az étlapról rendelhetsz étrend nélkül. Ha szeretnél, itt bármikor átválthatsz a saját étrend készítésére.
          </Notice>
        )}
        <SectionTitle title="Hogyan szeretnéd használni az AGORA FIT-et?" />
        <PathChooser current={s.path === "rendeles" ? "rendeles" : null} />
      </Screen>
    );
  }

  if (!s.consent) {
    return (
      <Screen className="max-w-2xl">
        {header}
        <Notice tone="info" className="mb-5">
          Az étrend összeállításához az életkorodat, testméreteidet, céljaidat és allergiáidat használjuk. A tervezés az AGORA saját, szabályalapú
          rendszerében történik – adatod nem kerül külső szolgáltatóhoz.
        </Notice>
        <ConsentForm give />
        <div className="mt-6">
          <OrderOnlyForm label="Inkább csak rendelek" />
        </div>
      </Screen>
    );
  }

  const p = s.profile;
  // Own diet chosen, consent given, no questionnaire yet: the questionnaire itself (it is required).
  if (!p) redirect("/etrend-tervezo/kerdoiv");

  const draft = s.plans.find((d) => d.status === "piszkozat");
  const active = s.plans.filter((d) => d.status === "jovahagyva");
  return (
    <Screen className="max-w-2xl">
      {header}
      <div className="flex flex-col gap-8">
        {params.mentve === "1" && !p.riskFlag && (
          <Notice tone="success">Az adataidat elmentettük, a napi célértékeidet újraszámoltuk.</Notice>
        )}

        {p.riskFlag ? (
          <Notice tone="warning" title="Automatikus étrendet most nem készítünk">
            A válaszaid alapján az étrendedet szakembernek (orvos, dietetikus) kell összeállítania vagy jóváhagynia, ezért az automatikus tervezés
            szünetel. Az étlapról továbbra is rendelhetsz; ha a válaszaid megváltoztak, frissítsd a kérdőívet.
          </Notice>
        ) : null}

        {!p.riskFlag && p.review.status === "felulvizsgalatra_var" && (
          <div data-target-review="felulvizsgalatra_var">
          <Notice tone="warning" title="A célértékeidet szakember ellenőrzi">
            Amíg az ellenőrzés tart, új étrendet nem tervezünk és nem aktiválunk; az étlapról továbbra is rendelhetsz.
            <ul className="mt-2 list-disc pl-5">
              {p.review.reasons.map((r) => (
                <li key={r}>{TARGET_REVIEW_REASON[r] ?? r}</li>
              ))}
            </ul>
          </Notice>
          </div>
        )}
        {!p.riskFlag && p.review.status === "elutasitva" && (
          <div data-target-review="elutasitva">
          <Notice tone="warning" title="A célértékeidet szakember nem hagyta jóvá">
            {p.review.note && <span className="block">„{p.review.note}”</span>}
            Automatikus étrendet ezekkel az adatokkal nem készítünk. Ha a válaszaid megváltoztak, frissítsd a kérdőívet; az étlapról
            továbbra is rendelhetsz.
          </Notice>
          </div>
        )}

        {s.hasSevereAllergy && (
          <Notice tone="info" title="Súlyos allergia">
            A tervező csak olyan ételt javasol, amelyre az AGORA dokumentált, négy szem elvével jóváhagyott kockázatértékelést készített. Teljes
            allergénmentességet konyhánk nem tud garantálni.
          </Notice>
        )}

        <section data-targets>
          <SectionTitle
            title="Céljaim"
            trailing={
              <ButtonLink href="/etrend-tervezo/kerdoiv" variant="ghost" size="sm">
                <PencilLine className="size-4" strokeWidth={1.75} aria-hidden />
                Módosítás
              </ButtonLink>
            }
          />
          <div className="rounded-[var(--radius-photo)] bg-white p-5 shadow-[0_1px_2px_rgb(16_22_20/0.04)]">
            <p className="type-body text-ink-soft">
              {GOAL_LABEL[p.goal]}
              {p.goal === "fogyas" ? ` (${PACE_LABEL[p.pace].toLowerCase()})` : ""} · {p.mealsPerDay} étkezés naponta · {DIET_STYLE_LABEL[p.dietStyle]}
            </p>
            <p className="type-small text-muted">
              {p.weightKg} kg{p.targetWeightKg ? ` → ${p.targetWeightKg} kg` : ""} · {ACTIVITY_LABEL[p.activity]}
            </p>
            {!p.riskFlag && (
              <>
                <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4" data-target-values>
                  <Stat label="Energia" value={`${p.targets.kcal} kcal`} />
                  <Stat label="Fehérje" value={`${p.targets.protein} g`} />
                  <Stat label="Szénhidrát" value={`${p.targets.carbs} g`} />
                  <Stat label="Zsír" value={`${p.targets.fat} g`} />
                </div>
                {p.review.status === "jovahagyva" && <p className="mt-3 type-small text-forest-700">Szakember jóváhagyta.</p>}
                <p className="mt-3 type-small text-muted">
                  Becsült alapanyagcsere {p.targets.bmr} kcal, napi energiaigény {p.targets.tdee} kcal (Mifflin–St Jeor-képlet, aktivitási szorzóval).
                  Tájékoztató érték, nem orvosi ajánlás.
                </p>
                <LossPace p={p} />
              </>
            )}
          </div>
        </section>

        {(active.length > 0 || draft) && (
          <section>
            <SectionTitle title="Saját étrendem" />
            <ul className="flex flex-col gap-3">
              {[...active, ...(draft ? [draft] : [])].map((d) => (
                <li key={d.id}>
                  <Link
                    href={`/etrend-tervezo/${d.id}`}
                    className="lift flex items-center gap-3.5 rounded-[var(--radius-photo)] bg-white p-4 shadow-[0_1px_2px_rgb(16_22_20/0.04)] hover:bg-sand-100/50"
                    data-plan-card={d.status}
                  >
                    <CalendarRange className="size-5 shrink-0 text-forest-700" strokeWidth={1.75} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block type-body font-semibold text-ink">{d.status === "piszkozat" ? "Piszkozat" : "Aktív étrend"}</span>
                      <span className="block type-small text-muted">{formatDateRange(d.validFrom, d.validTo)}</span>
                    </span>
                    <ArrowRight className="size-[18px] text-muted" strokeWidth={1.75} aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!p.riskFlag && s.allowed && (
          <section>
            <SectionTitle title={active.length > 0 || draft ? "Új étrend készítése" : "Étrend készítése"} />
            <GenerateForm hasDraft={Boolean(draft)} />
          </section>
        )}

        <section className="flex flex-col gap-3 border-t border-sand-200 pt-6">
          <p className="type-small text-muted">
            A tervezés a megadott adataid alapján történik; a hozzájárulásodat bármikor visszavonhatod. Ilyenkor új étrendet nem tervezünk, a
            leadott rendeléseid megmaradnak.
          </p>
          <ConsentForm give={false} />
        </section>
      </div>
    </Screen>
  );
}

/** Weight loss: the pace the targets' deficit gives, and the weeks to the target weight (informative). */
function LossPace({ p }: { p: NonNullable<Awaited<ReturnType<typeof getAiStatus>>["profile"]> }) {
  const o = lossOutlook(p, p.targets);
  if (!o || o.weeklyKg <= 0) return null;
  const kg = o.weeklyKg.toLocaleString("hu-HU", { maximumFractionDigits: 2 });
  return (
    <p className="mt-2 type-small text-muted" data-loss-pace>
      Várható ütem: napi {o.deficit} kcal energiahiány, heti kb. {kg} kg
      {o.weeks !== null ? `; a célsúly nagyjából ${o.weeks} hét alatt érhető el` : ""}. A napi hiány legfeljebb 500 kcal, így nagyobb cél csak hosszabb
      időt jelent, gyorsabb fogyást nem.
    </p>
  );
}
