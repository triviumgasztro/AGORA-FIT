import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Logo } from "@/components/layout/Logo";
import { ButtonLink } from "@/components/ui/Button";
import { MEAL_SLOTS, getDayPlan } from "@/data/meal-plan";
import { getFood } from "@/data/foods";
import { dayNutrition, formatQuantity, mealNutrition } from "@/lib/nutrition";
import { formatNumber } from "@/lib/format";
import { RESTAURANT } from "@/data/ordering";

const steps = [
  {
    title: "Feltöltöd az étrended",
    text: "A személyi edződ által összeállított étrendet PDF-ben vagy fotón töltöd fel a fiókodba.",
  },
  {
    title: "Pontosan ezt főzzük",
    text: "Minden alapanyagot és mennyiséget úgy készítünk el, ahogyan az edződ előírta – csere és módosítás nélkül.",
  },
  {
    title: "Kiszállítjuk vagy átveszed",
    text: "Napi vagy heti rendelés, választható idősávval és gyakorisággal, kiszállítással vagy személyes átvétellel.",
  },
];

export default function HomePage() {
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-6 sm:px-8">
        <Logo />
        <nav className="flex items-center gap-2">
          <ButtonLink href="/belepes" variant="ghost" size="sm">
            Belépés
          </ButtonLink>
          <ButtonLink href="/regisztracio" size="sm" className="hidden sm:inline-flex">
            Regisztráció
          </ButtonLink>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-5 pb-20 pt-10 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:pt-16">
          <div>
            <p className="eyebrow text-forest-700">AGORA FIT – edzői étrendre főzve</p>
            <h1 className="mt-5 font-serif text-[3.1rem] font-semibold leading-[0.98] tracking-tight text-ink sm:text-[4.25rem]">
              Az edződ étrendje.
              <br />
              <span className="italic text-forest-800">A mi konyhánkból.</span>
            </h1>
            <p className="mt-7 max-w-xl text-[17px] leading-relaxed text-ink-soft">
              Napi öt étkezés, grammra pontosan a személyi edződ előírása szerint. Te edzel – a bevásárlást, a
              főzést és a csomagolást ránk bízhatod.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <ButtonLink href="/regisztracio" size="lg">
                Fiók létrehozása <ArrowRight className="size-4" aria-hidden />
              </ButtonLink>
              <ButtonLink href="/belepes" variant="secondary" size="lg">
                Már van fiókom
              </ButtonLink>
            </div>
            <p className="mt-12 max-w-lg border-t border-sand-300 pt-5 text-[14px] leading-relaxed text-muted">
              Reggeli, tízórai, ebéd, uzsonna és vacsora – napi vagy heti rendeléssel, kiszállítva vagy az étteremben
              átvéve. Az előírt ételeken és mennyiségeken soha nem változtatunk.
            </p>
          </div>

          <SampleDayCard />
        </section>

        <section className="bg-forest-800 text-cream">
          <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8">
            <p className="eyebrow text-cream/60">Így működik</p>
            <h2 className="mt-3 max-w-xl font-serif text-4xl font-semibold leading-tight">
              Három lépés, és az étkezéseid el vannak intézve.
            </h2>
            <ol className="mt-12 grid gap-10 md:grid-cols-3">
              {steps.map(({ title, text }, i) => (
                <li key={title} className="border-t border-cream/15 pt-6">
                  <span className="font-serif text-2xl text-cream/55">{i + 1}.</span>
                  <h3 className="mt-3 text-lg font-semibold">{title}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-cream/70">{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-5 py-20 sm:px-8">
          <h2 className="font-serif text-3xl font-semibold text-ink sm:text-4xl">Kedvezmények</h2>
          <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-muted">
            Rendelésenként egy kedvezmény érvényesíthető, a kettő nem vonható össze.
          </p>
          <div className="mt-10 grid gap-x-12 gap-y-8 md:grid-cols-2">
            <div className="border-t border-forest-800 pt-5">
              <p className="font-serif text-4xl font-semibold text-forest-800">10%</p>
              <h3 className="mt-2 text-lg font-semibold text-ink">Előre fizetett heti rendelés</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-muted">
                Ha a heti rendelésedet előre kifizeted, az ételek árából 10%-ot elengedünk.
              </p>
            </div>
            <div className="border-t border-forest-800 pt-5">
              <p className="font-serif text-4xl font-semibold text-forest-800">10%</p>
              <h3 className="mt-2 text-lg font-semibold text-ink">Személyi edzői ajánlás</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-muted">
                Ha az edződ ajánlott minket, az ajánlói kódjával ugyanennyi kedvezmény jár – napi rendelésnél is.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-sand-200">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-5 py-8 text-[13px] text-muted sm:flex-row sm:justify-between sm:px-8">
          <span>© 2026 {RESTAURANT.name}</span>
          <nav aria-label="Jogi információk" className="flex gap-5">
            <Link href="/aszf" className="hover:text-forest-800">ÁSZF</Link>
            <Link href="/adatkezeles" className="hover:text-forest-800">Adatkezelési tájékoztató</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

/** A real slice of the product: one sample day, with exact prescribed quantities. */
function SampleDayCard() {
  const plan = getDayPlan("hetfo");
  const total = dayNutrition(plan);
  return (
    <figure>
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-sand-300 bg-paper">
        <div className="flex items-baseline justify-between border-b border-sand-200 px-6 py-5">
          <div>
            <p className="eyebrow text-forest-700">Minta: egy hétfő</p>
            <p className="mt-1 font-serif text-2xl font-semibold text-ink">Egy nap az étrendből</p>
          </div>
          <p className="text-sm font-semibold text-ink tabular">{formatNumber(total.kcal)} kcal</p>
        </div>
        <ol className="divide-y divide-sand-200">
          {MEAL_SLOTS.map((slot) => {
            const meal = plan.meals.find((m) => m.slot === slot.id);
            if (!meal) return null;
            return (
              <li key={slot.id} className="grid grid-cols-[76px_1fr_auto] gap-4 px-6 py-3.5">
                <span className="pt-0.5 text-[13px] font-semibold text-forest-800">{slot.label}</span>
                <div className="min-w-0">
                  <p className="text-[14.5px] font-semibold leading-snug text-ink">{meal.name}</p>
                  <p className="mt-0.5 truncate text-[12.5px] text-muted">
                    {meal.items.map((i) => `${getFood(i.foodId).name.toLowerCase()} ${formatQuantity(i)}`).join(" · ")}
                  </p>
                </div>
                <span className="pt-0.5 text-[12.5px] text-muted tabular">{formatNumber(mealNutrition(meal).kcal)} kcal</span>
              </li>
            );
          })}
        </ol>
      </div>
      <figcaption className="mt-4 text-left text-[12.5px] text-muted">
        Minta étrend – a valódi menüt mindig a saját edződ állítja össze.
      </figcaption>
    </figure>
  );
}
