"use client";

import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from "react";
import { AllergenFields, DislikeFields } from "@/components/account/HealthFields";
import { Button, ButtonLink } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { cn } from "@/lib/cn";
import { saveProfileAction } from "@/app/actions/ai";
import type { Slot } from "@/lib/diet-editor";
import type { Allergen } from "@/server/db/schema";
import type { Severity } from "@/server/dal/allergies";
import {
  ACTIVITIES,
  ACTIVITY_LABEL,
  DIET_STYLES,
  DIET_STYLE_LABEL,
  GOALS,
  GOAL_LABEL,
  PACES,
  PACE_LABEL,
  SCREENING_QUESTIONS,
  SEXES,
  SEX_LABEL,
  TRAINING_LABEL,
  TRAINING_TYPES,
  WORK_LABEL,
  WORK_TYPES,
  suggestedActivity,
  type Goal,
  type ProfileInput,
  type WorkType,
} from "@/lib/ai-planner/targets";

const STEPS = ["Alapadatok", "Cél", "Mozgás", "Étkezés", "Allergiák", "Egészség"] as const;

/** Which step holds each field (to jump to the first error). */
const STEP_OF: Record<string, number> = {
  sex: 0,
  age: 0,
  heightCm: 0,
  weightKg: 0,
  goal: 1,
  pace: 1,
  targetWeightKg: 1,
  activity: 2,
  workType: 2,
  trainingPerWeek: 2,
  trainingType: 2,
  sports: 2,
  mealsPerDay: 3,
  dietStyle: 3,
  likedCategories: 3,
  dislikedRecipes: 3,
};

/** What the guest has recorded on the allergies page: the questionnaire asks the same and saves it there too. */
export interface WizardHealth {
  allergies: Partial<Record<Allergen, Severity>>;
  dislikes: number[];
  ingredients: { id: number; name: string; category: string }[];
  /** The consent to health data is active (else it is asked in the allergy step). */
  consent: boolean;
}

function Radios<T extends string | number>({
  name,
  options,
  labels,
  value,
  onChange,
  error,
}: {
  name: string;
  options: readonly T[];
  labels: Record<string, string>;
  value: T | "";
  onChange: (v: T) => void;
  error?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div role="radiogroup" className="flex flex-col gap-2">
        {options.map((o) => (
          <label
            key={String(o)}
            className={cn(
              "press flex min-h-12 cursor-pointer items-center gap-3 rounded-[var(--radius-control)] border bg-white px-4 py-2.5 type-small text-ink",
              value === o ? "border-forest-800 shadow-[inset_0_0_0_1px_var(--color-forest-800)]" : "border-sand-200",
            )}
          >
            <input type="radio" name={name} value={String(o)} checked={value === o} onChange={() => onChange(o)} className="accent-forest-800" />
            {labels[String(o)]}
          </label>
        ))}
      </div>
      {error && <p className="type-small text-danger">{error}</p>}
    </div>
  );
}

function Question({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="type-body font-semibold text-ink">{title}</legend>
      {hint && <p className="-mt-1 type-small text-muted">{hint}</p>}
      {children}
    </fieldset>
  );
}

/**
 * The planner's questionnaire in six short steps (one form; the steps only hide parts of it, so
 * nothing typed is lost). The allergies are saved by the allergies page's rules; the health questions are
 * answered yes/no and are not stored.
 */
export function ProfileWizard({
  initial,
  startGoal = null,
  categories,
  dishes,
  health,
}: {
  initial: ProfileInput | null;
  /** The goal chosen at registration, until the questionnaire is saved. */
  startGoal?: Goal | null;
  categories: string[];
  /** The planner's dishes (MI catalogue), for "what do you not like". */
  dishes: { id: number; name: string; slot: Slot }[];
  health: WizardHealth;
}) {
  const [step, setStep] = useState(0);
  const [state, formAction, pending] = useActionState(saveProfileAction, null);
  const [sex, setSex] = useState<ProfileInput["sex"] | "">(initial?.sex ?? "");
  const [goal, setGoal] = useState<ProfileInput["goal"] | "">(initial?.goal ?? startGoal ?? "");
  const [allergies, setAllergies] = useState(health.allergies);
  const [avoided, setAvoided] = useState<number[]>(health.dislikes);
  const [pace, setPace] = useState<ProfileInput["pace"]>(initial?.pace ?? "lassu");
  const [activity, setActivity] = useState<ProfileInput["activity"] | "">(initial?.activity ?? "");
  const [work, setWork] = useState<WorkType | "">(initial?.workType ?? "");
  const [trainings, setTrainings] = useState(String(initial?.trainingPerWeek ?? 0));
  const [trainingType, setTrainingType] = useState<ProfileInput["trainingType"]>(initial?.trainingType ?? "nincs");
  const [meals, setMeals] = useState<number>(initial?.mealsPerDay ?? 3);
  const [style, setStyle] = useState<ProfileInput["dietStyle"]>(initial?.dietStyle ?? "mindenevo");
  const [screen, setScreen] = useState<Record<string, string>>({});

  const errors = state && !state.ok ? state.errors : {};
  const suggestion = work !== "" ? suggestedActivity(work, Number(trainings) || 0) : null;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step < STEPS.length - 1) {
      setStep(step + 1);
      return;
    }
    const d = new FormData(event.currentTarget);
    startTransition(() => formAction(d));
  }

  // After a refusal: show the step of the first wrong answer.
  const firstError = Object.keys(errors).find((k) => k in STEP_OF);
  const [shownFor, setShownFor] = useState<unknown>(null);
  if (state && state !== shownFor) {
    setShownFor(state);
    if (firstError) setStep(STEP_OF[firstError]);
  }

  if (state && state.ok && state.risk) {
    return (
      <div className="flex flex-col gap-5" data-risk-notice>
        <Notice tone="warning" title="Most nem készítünk automatikus étrendet">
          <ul className="list-disc pl-4">
            {state.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          {state.closedPlans > 0 && <p className="mt-2">A korábbi saját étrendedet lezártuk; a már leadott rendeléseid nem változnak.</p>}
          <p className="mt-2">
            Kérjük, egyeztess orvossal vagy dietetikussal. Addig is rendelhetsz az étlapról, vagy dolgozhatsz személyi edzővel. Az étrend nem orvosi
            kezelés.
          </p>
        </Notice>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="/rendeles">Rendelés az étlapról</ButtonLink>
          <ButtonLink href="/etrend-tervezo" variant="secondary">
            Vissza
          </ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-7" data-profile-wizard noValidate>
      <ol className="flex gap-1.5" aria-label="Lépések">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1">
            <button
              type="button"
              onClick={() => setStep(i)}
              aria-current={i === step ? "step" : undefined}
              className={cn("h-1.5 w-full rounded-full", i <= step ? "bg-forest-800" : "bg-sand-200")}
              aria-label={`${i + 1}. lépés: ${s}`}
            />
          </li>
        ))}
      </ol>
      <p className="eyebrow -mt-4">
        {step + 1}/{STEPS.length} · {STEPS[step]}
      </p>

      <section hidden={step !== 0} className="flex flex-col gap-6">
        <Question title="Nem" hint="Az energiaszükséglet képletéhez. Ha nem adod meg, átlagos értékkel számolunk.">
          <Radios name="sex" options={SEXES} labels={SEX_LABEL} value={sex} onChange={setSex} error={errors.sex} />
        </Question>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label="Életkor (év)" name="age" inputMode="numeric" defaultValue={initial?.age ?? ""} error={errors.age} />
          <TextField label="Testmagasság (cm)" name="heightCm" inputMode="numeric" defaultValue={initial?.heightCm ?? ""} error={errors.heightCm} />
          <TextField label="Jelenlegi testsúly (kg)" name="weightKg" inputMode="decimal" defaultValue={initial?.weightKg ?? ""} error={errors.weightKg} />
        </div>
      </section>

      <section hidden={step !== 1} className="flex flex-col gap-6">
        <Question title="Mi a célod?">
          <Radios name="goal" options={GOALS} labels={GOAL_LABEL} value={goal} onChange={setGoal} error={errors.goal} />
        </Question>
        {goal === "fogyas" && (
          <Question title="Milyen tempóban?" hint="A napi energiahiány legfeljebb 500 kcal.">
            <Radios name="pace" options={PACES} labels={PACE_LABEL} value={pace} onChange={setPace} error={errors.pace} />
          </Question>
        )}
        {goal !== "fogyas" && <input type="hidden" name="pace" value="lassu" />}
        {goal !== "tartas" && goal !== "" && (
          <TextField
            label="Célsúly (kg, nem kötelező)"
            name="targetWeightKg"
            inputMode="decimal"
            defaultValue={initial?.targetWeightKg ?? ""}
            error={errors.targetWeightKg}
          />
        )}
      </section>

      <section hidden={step !== 2} className="flex flex-col gap-6">
        <Question title="Milyen a munkád?">
          <Radios name="workType" options={WORK_TYPES} labels={WORK_LABEL} value={work} onChange={setWork} error={errors.workType} />
        </Question>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Hány edzésed van egy héten?"
            name="trainingPerWeek"
            inputMode="numeric"
            value={trainings}
            onChange={(e) => setTrainings(e.target.value)}
            error={errors.trainingPerWeek}
          />
          <label className="flex flex-col gap-1.5">
            <span className="type-small font-medium text-ink-soft">Az edzés típusa</span>
            <select
              name="trainingType"
              value={trainingType}
              onChange={(e) => setTrainingType(e.target.value as ProfileInput["trainingType"])}
              className="h-12 rounded-[var(--radius-control)] border border-sand-200 bg-white px-4 type-small text-ink"
            >
              {TRAINING_TYPES.map((x) => (
                <option key={x} value={x}>
                  {TRAINING_LABEL[x]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <TextField
          label="Milyen sportot végzel? (nem kötelező)"
          name="sports"
          maxLength={200}
          placeholder="pl. futás, konditerem, úszás"
          hint="Ha nem sportolsz, hagyd üresen."
          defaultValue={initial?.sports ?? ""}
          error={errors.sports}
        />
        <Question
          title="Mennyire vagy aktív egy átlagos napon?"
          hint={suggestion ? `A munkád és az edzéseid alapján javaslatunk: „${ACTIVITY_LABEL[suggestion]}”.` : undefined}
        >
          <Radios name="activity" options={ACTIVITIES} labels={ACTIVITY_LABEL} value={activity} onChange={setActivity} error={errors.activity} />
        </Question>
      </section>

      <section hidden={step !== 3} className="flex flex-col gap-6">
        <Question title="Hányszor eszel naponta?">
          <Radios
            name="mealsPerDay"
            options={[3, 4, 5] as const}
            labels={{ 3: "3 – reggeli, ebéd, vacsora", 4: "4 – reggeli, ebéd, uzsonna, vacsora", 5: "5 – tízóraival és uzsonnával" }}
            value={meals as 3 | 4 | 5}
            onChange={setMeals}
            error={errors.mealsPerDay}
          />
        </Question>
        <Question title="Étrendi irány">
          <Radios name="dietStyle" options={DIET_STYLES} labels={DIET_STYLE_LABEL} value={style} onChange={setStyle} error={errors.dietStyle} />
        </Question>
        {categories.length > 0 && (
          <Question title="Milyen ételeket szeretsz? (nem kötelező)" hint="Ezeket előnyben részesítjük, ha a célértékeid engedik.">
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <label key={c} className="press flex cursor-pointer items-center gap-2 rounded-full border border-sand-200 bg-white px-3.5 py-2 type-small text-ink">
                  <input type="checkbox" name="liked" value={c} defaultChecked={initial?.likedCategories.includes(c)} className="accent-forest-800" />
                  {c}
                </label>
              ))}
            </div>
          </Question>
        )}
        {dishes.length > 0 && (
          <Question title="Milyen ételeket nem szeretsz? (nem kötelező)" hint="Ezeket az ételeket a tervező nem választja.">
            <div className="flex flex-wrap gap-2" data-disliked-dishes>
              {dishes.map((d) => (
                <label key={d.id} data-slot={d.slot} className="press flex cursor-pointer items-center gap-2 rounded-full border border-sand-200 bg-white px-3.5 py-2 type-small text-ink">
                  <input
                    type="checkbox"
                    name="disliked"
                    value={d.id}
                    defaultChecked={initial?.dislikedRecipes?.includes(d.id)}
                    className="accent-forest-800"
                  />
                  {d.name}
                </label>
              ))}
            </div>
            {errors.dislikedRecipes && <p className="type-small text-danger">{errors.dislikedRecipes}</p>}
          </Question>
        )}
      </section>

      <section hidden={step !== 4} className="flex flex-col gap-8" data-allergy-step>
        <Notice tone="rule" title="Allergiák, intoleranciák, kerülendő alapanyagok">
          Az ezeket tartalmazó ételeket a tervező soha nem választja, és nem is rendelhetők. Ha nincs ilyen, hagyd mindenhol a „Nincs”
          beállítást. Az ételek közös konyhában készülnek, ezért nem garantáltan allergénmentesek. Később a Fiók › Allergiák és kerülendők oldalon
          is módosíthatod.
        </Notice>
        <input type="hidden" name="health" value="1" />
        {(Object.entries(allergies) as [Allergen, Severity][]).map(([a, sev]) => (
          <input key={a} type="hidden" name="allergy" value={`${a}:${sev}`} />
        ))}
        {avoided.map((id) => (
          <input key={id} type="hidden" name="avoid" value={id} />
        ))}
        <AllergenFields
          value={allergies}
          onChange={(a, sev) =>
            setAllergies((prev) => {
              const next = { ...prev };
              if (sev) next[a] = sev;
              else delete next[a];
              return next;
            })
          }
        />
        <DislikeFields ingredients={health.ingredients} value={avoided} onChange={setAvoided} />
        {!health.consent && (
          <label className="press flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] bg-sand-100 px-3.5 py-3 type-small text-ink">
            <input type="checkbox" name="healthConsent" className="mt-0.5 size-4 shrink-0 accent-[var(--color-forest-800)]" />
            <span>
              Kifejezetten hozzájárulok, hogy az AGORA FIT az allergiáimra és a kerülendő alapanyagaimra vonatkozó egészségügyi adataimat az
              étkezéseim összeállításához és elkészítéséhez kezelje.
            </span>
          </label>
        )}
      </section>

      <section hidden={step !== 5} className="flex flex-col gap-5">
        <p className="type-small text-muted">
          Ezekre a kérdésekre csak igennel vagy nemmel válaszolj. A válaszaidat nem tároljuk – csak azt, hogy készíthetünk-e automatikus étrendet.
        </p>
        {SCREENING_QUESTIONS.map((q) => (
          <fieldset key={q.key} className="flex flex-col gap-2">
            <legend className="type-small font-medium text-ink">{q.text}</legend>
            <div className="flex gap-2">
              {["nem", "igen"].map((v) => (
                <label
                  key={v}
                  className={cn(
                    "press flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[var(--radius-control)] border bg-white type-small",
                    screen[q.key] === v ? "border-forest-800 shadow-[inset_0_0_0_1px_var(--color-forest-800)]" : "border-sand-200",
                  )}
                >
                  <input
                    type="radio"
                    name={`s_${q.key}`}
                    value={v}
                    checked={screen[q.key] === v}
                    onChange={() => setScreen({ ...screen, [q.key]: v })}
                    className="accent-forest-800"
                  />
                  {v === "igen" ? "Igen" : "Nem"}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <Notice tone="info">Az étrend nem orvosi kezelés, és nem helyettesíti az orvosi vagy dietetikusi tanácsot.</Notice>
      </section>

      {errors.form && (
        <p role="alert" className="type-small text-danger">
          {errors.form}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        {step > 0 && (
          <Button type="button" variant="secondary" onClick={() => setStep(step - 1)}>
            Vissza
          </Button>
        )}
        <Button type="submit" disabled={pending}>
          {step < STEPS.length - 1 ? "Tovább" : pending ? "Mentés…" : "Mentés és célértékek"}
        </Button>
      </div>
    </form>
  );
}
