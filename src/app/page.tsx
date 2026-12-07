import Link from "next/link";
import { ArrowRight, ClipboardList, ChefHat, Truck } from "lucide-react";
import { Logo } from "@/components/layout/Logo";
import { ButtonLink } from "@/components/ui/Button";
import { MEAL_SLOTS, getDayPlan } from "@/data/meal-plan";
import { getFood } from "@/data/foods";
import { dayNutrition, formatQuantity, mealNutrition } from "@/lib/nutrition";
import { formatNumber } from "@/lib/format";
import { RESTAURANT } from "@/data/ordering";

const steps = [
  {
    icon: ClipboardList,
    title: "Feltöltöd az étrended",
    text: "A személyi edződ által összeállított étrendet PDF-ben vagy fotón töltöd fel a fiókodba.",
  },
  {
    icon: ChefHat,
    title: "Pontosan ezt főzzük",
    text: "Minden alapanyagot és mennyiséget úgy készítünk el, ahogyan az edződ előírta – csere és módosítás nélkül.",
  },
  {
    icon: Truck,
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
            <p className="eyebrow text-forest-700">Fitnesz étkezések heti rendeléssel</p>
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
            <dl className="mt-12 grid max-w-lg grid-cols-3 gap-6 border-t border-sand-300 pt-6">
              {[
                ["5", "étkezés naponta"],
                ["10%", "kedvezmény előre fizetett heti rendelésre"],
                ["0", "csere az előírt ételekben"],
              ].map(([value, label]) => (
                <div key={label}>
                  <dt className="sr-only">{label}</dt>
                  <dd className="font-serif text-4xl font-semibold text-forest-800">{value}</dd>
                  <p className="mt-1 text-[12.5px] leading-snug text-muted">{label}</p>
                </div>
              ))}
            </dl>
          </div>

          <SampleDayCard />
        </section>

        <section className="bg-forest-800 text-cream">
          <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8">
            <p className="eyebrow text-cream/60">Így működik</p>
            <h2 className="mt-3 max-w-xl font-serif text-4xl font-semibold leading-tight">
              Három lépés, és a heted étkezései el vannak intézve.
            </h2>
            <ol className="mt-12 grid gap-10 md:grid-cols-3">
              {steps.map(({ icon: Icon, title, text }, i) => (
                <li key={title} className="border-t border-cream/15 pt-6">
                  <div className="flex items-center gap-3">
                    <span className="font-serif text-xl text-cream/50">0{i + 1}</span>
                    <Icon className="size-5 text-cream/80" strokeWidth={1.5} aria-hidden />
                  </div>
                  <h3 className="mt-4 text-lg font-semibold">{title}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-cream/70">{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto grid max-w-7xl gap-6 px-5 py-20 sm:px-8 md:grid-cols-2">
          <div className="rounded-[var(--radius-card)] border border-sand-200 bg-paper p-8">
            <p className="eyebrow text-brass">−10%</p>
            <h3 className="mt-3 font-serif text-3xl font-semibold">Előre fizetett heti rendelés</h3>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              Ha a teljes heti rendelést előre kifizeted, 10% kedvezményt adunk az ételek árából.
            </p>
          </div>
          <div className="rounded-[var(--radius-card)] border border-sand-200 bg-paper p-8">
            <p className="eyebrow text-brass">−10%</p>
            <h3 className="mt-3 font-serif text-3xl font-semibold">Személyi edzői ajánlás</h3>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              Edződ ajánlói kódjával is 10% kedvezmény jár. A két kedvezmény nem vonható össze.
            </p>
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
      <div className="relative">
      <div aria-hidden className="absolute -inset-2.5 -z-10 rotate-[-1.5deg] rounded-[1.75rem] bg-forest-800" />
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-sand-200 bg-paper shadow-[0_30px_60px_-30px_rgba(14,39,34,0.35)]">
        <div className="flex items-baseline justify-between border-b border-sand-200 px-6 py-5">
          <div>
            <p className="eyebrow text-forest-700">Minta · hétfő</p>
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
                <span className="pt-0.5 text-[11px] font-bold uppercase tracking-[0.1em] text-forest-800">{slot.label}</span>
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
      </div>
      <figcaption className="mt-7 text-center text-[12.5px] text-muted">
        Minta étrend – a valódi menüt mindig a saját edződ állítja össze.
      </figcaption>
    </figure>
  );
}
