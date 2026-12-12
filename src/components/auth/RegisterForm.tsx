"use client";

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Dumbbell, ShoppingBag, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ChoiceCard } from "@/components/ui/ChoiceCard";
import { Checkbox, TextField } from "@/components/ui/Field";
import { AI_CONSENT_TEXT } from "@/components/ai/AiForms";
import { cn } from "@/lib/cn";
import { GOALS, GOAL_LABEL, type Goal } from "@/lib/ai-planner/targets";
import { registerAction } from "@/app/actions/auth";
import { EMAIL_RE, MIN_PASSWORD_LENGTH, PHONE_RE } from "@/lib/auth-rules";
import { AuthPreviewResult } from "./AuthResult";

/**
 * `live`: a database is configured and the server creates the account. Otherwise: the preview.
 * `trainerCode`: from a trainer's invitation link; only a starting value – the server checks it as before.
 */
export function RegisterForm({ live = false, trainerCode = "" }: { live?: boolean; trainerCode?: string }) {
  const [clientErrors, setErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  // The three paths: with a trainer (an invitation link implies it), own diet with the planner, ordering only.
  const [path, setPath] = useState<string>(trainerCode ? "edzoi" : "");
  // Own diet: the goal is chosen here, the questionnaire (straight after registration) starts from it.
  const [goal, setGoal] = useState<Goal | "">("");
  const [state, formAction, pending] = useActionState(registerAction, null);
  // The server checks everything again (and knows whether the e-mail or the code is taken).
  const server = state?.errors ?? {};
  const errors: Record<string, string | undefined> = {
    ...clientErrors,
    ...server,
    terms: clientErrors.terms ?? server.acceptTerms,
    healthData: clientErrors.healthData ?? server.acceptHealthData,
    aiPlanning: clientErrors.aiPlanning ?? server.acceptAiPlanning,
  };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const d = new FormData(event.currentTarget);
    const get = (k: string) => String(d.get(k) ?? "").trim();
    const next: Record<string, string> = {};

    if (!get("lastName")) next.lastName = "Add meg a vezetékneved.";
    if (!get("firstName")) next.firstName = "Add meg a keresztneved.";
    if (!EMAIL_RE.test(get("email"))) next.email = "Adj meg egy érvényes e-mail-címet.";
    if (!PHONE_RE.test(get("phone"))) next.phone = "Adj meg egy érvényes telefonszámot, pl. +36 30 123 4567.";
    if (get("password").length < MIN_PASSWORD_LENGTH) next.password = `A jelszó legalább ${MIN_PASSWORD_LENGTH} karakter legyen.`;
    if (get("password") !== get("passwordConfirm")) next.passwordConfirm = "A két jelszó nem egyezik.";
    if (!d.get("terms")) next.terms = "A regisztrációhoz el kell fogadnod a feltételeket.";
    if (!d.get("healthData")) next.healthData = "Az étrend feldolgozásához szükséges a hozzájárulásod.";
    if (!path) next.path = "Válaszd ki, hogyan szeretnéd használni az AGORA FIT-et.";
    if (path === "edzoi" && get("trainerName").length < 2) next.trainerName = "Add meg a személyi edződ nevét.";
    if (path === "onallo" && !goal) next.goal = "Válaszd ki a célodat.";
    if (path === "onallo" && !d.get("aiPlanning")) next.aiPlanning = "Az automatikus étrendtervezéshez szükséges a hozzájárulásod.";

    setErrors(next);
    const valid = Object.keys(next).length === 0;
    if (valid && live) startTransition(() => formAction(d));
    else setSubmitted(valid);
  }

  return (
    <div>
      <h1 className="type-display text-ink">Regisztráció</h1>
      <p className="mt-1 type-small text-muted">
        Hozd létre a fiókod, válaszd ki, hogyan szeretnéd használni az AGORA FIT-et, és rendeld meg az első étkezéseidet.
      </p>

      <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Vezetéknév" name="lastName" autoComplete="family-name" placeholder="Kovács" error={errors.lastName} />
          <TextField label="Keresztnév" name="firstName" autoComplete="given-name" placeholder="Eszter" error={errors.firstName} />
        </div>
        <TextField label="E-mail-cím" name="email" type="email" autoComplete="email" placeholder="nev@example.hu" error={errors.email} />
        <TextField label="Telefonszám" name="phone" type="tel" autoComplete="tel" placeholder="+36 30 123 4567" hint="A futár ezen a számon ér el." error={errors.phone} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Jelszó" name="password" type="password" autoComplete="new-password" hint={`Legalább ${MIN_PASSWORD_LENGTH} karakter.`} error={errors.password} />
          <TextField label="Jelszó újra" name="passwordConfirm" type="password" autoComplete="new-password" error={errors.passwordConfirm} />
        </div>
        <fieldset className="flex flex-col gap-2.5" data-register-path>
          <legend className="mb-2 type-small font-medium text-ink-soft">Hogyan szeretnéd használni az AGORA FIT-et?</legend>
          <ChoiceCard
            name="path"
            value="edzoi"
            checked={path === "edzoi"}
            onChange={setPath}
            icon={<Dumbbell className="size-5" strokeWidth={1.75} aria-hidden />}
            title="Van személyi edzőm"
            description="Az edződtől kapott étrend alapján szeretnék étkezni."
          />
          <ChoiceCard
            name="path"
            value="onallo"
            checked={path === "onallo"}
            onChange={setPath}
            icon={<Sparkles className="size-5" strokeWidth={1.75} aria-hidden />}
            title="Nincs személyi edzőm, saját étrendet szeretnék"
            description="Néhány kérdés után a jóváhagyott AGORA-ételekből összeállítjuk a heti étrendedet."
          />
          <ChoiceCard
            name="path"
            value="rendeles"
            checked={path === "rendeles"}
            onChange={setPath}
            icon={<ShoppingBag className="size-5" strokeWidth={1.75} aria-hidden />}
            title="Csak ételt szeretnék rendelni"
            description="Étrend és kérdőív nélkül, közvetlenül az étlapról."
          />
          {errors.path && <p className="type-small text-danger">{errors.path}</p>}
        </fieldset>
        {path === "edzoi" && (
          <div className="flex flex-col gap-4" data-trainer-fields>
            <TextField label="Személyi edző neve" name="trainerName" autoComplete="off" placeholder="pl. Szabó Dávid" error={errors.trainerName} />
            <TextField
              label="Edzői ajánlói vagy meghívókód (ha kaptál)"
              name="trainerCode"
              defaultValue={trainerCode}
              placeholder="pl. SZABO-D-24"
              hint="Az edződtől kapod. Ha az edződ erre az e-mail-címre küldött meghívót, kód nélkül is összekapcsolunk vele; egyébként az AGORA munkatársa teszi meg."
              error={errors.trainerCode}
            />
          </div>
        )}
        {path === "onallo" && (
          <fieldset className="flex flex-col gap-2" data-register-goal>
            <legend className="mb-2 type-small font-medium text-ink-soft">Mi a célod?</legend>
            {GOALS.map((g) => (
              <label
                key={g}
                className={cn(
                  "press flex min-h-12 cursor-pointer items-center gap-3 rounded-[var(--radius-control)] border bg-white px-4 py-2.5 type-small text-ink",
                  goal === g ? "border-forest-800 shadow-[inset_0_0_0_1px_var(--color-forest-800)]" : "border-sand-200",
                )}
              >
                <input type="radio" name="goal" value={g} checked={goal === g} onChange={() => setGoal(g)} className="accent-forest-800" />
                {GOAL_LABEL[g]}
              </label>
            ))}
            {errors.goal && <p className="type-small text-danger">{errors.goal}</p>}
            <p className="type-small text-muted">Regisztráció után egy rövid kérdőív következik – ebből számoljuk ki a napi céljaidat.</p>
          </fieldset>
        )}

        <div className="flex flex-col gap-3 rounded-lg border border-sand-200 bg-paper p-4">
          <div>
            <Checkbox
              name="terms"
              label={
                <>
                  Elfogadom az <Link href="/aszf" target="_blank" className="font-semibold text-forest-800 underline underline-offset-2">Általános Szerződési Feltételeket</Link> és az{" "}
                  <Link href="/adatkezeles" target="_blank" className="font-semibold text-forest-800 underline underline-offset-2">Adatkezelési tájékoztatót</Link>.
                </>
              }
            />
            {errors.terms && <p className="ml-7.5 mt-1 type-small text-danger">{errors.terms}</p>}
          </div>
          <div>
            <Checkbox
              name="healthData"
              label="Kifejezetten hozzájárulok, hogy a feltöltött étrendemet és az abban szereplő egészségügyi adatokat az AGORA FIT az étkezéseim elkészítéséhez kezelje."
            />
            {errors.healthData && <p className="ml-7.5 mt-1 type-small text-danger">{errors.healthData}</p>}
          </div>
          {path === "onallo" && (
            <div>
              <Checkbox name="aiPlanning" label="Hozzájárulok az automatikus étrendtervezéshez." description={AI_CONSENT_TEXT} />
              {errors.aiPlanning && <p className="ml-7.5 mt-1 type-small text-danger">{errors.aiPlanning}</p>}
            </div>
          )}
        </div>

        {live && errors.form && (
          <p role="alert" className="type-small text-danger">
            {errors.form}
          </p>
        )}
        <Button type="submit" size="lg" className="mt-1 w-full" disabled={pending}>
          {pending ? "Fiók létrehozása…" : "Fiók létrehozása"}
        </Button>
      </form>

      {submitted && (
        <AuthPreviewResult message="Minden adat helyesen van kitöltve, de a fiók létrehozása a szerveroldali regisztráció elkészültével lesz elérhető." />
      )}

      <p className="mt-8 text-center type-small text-muted">
        Már van fiókod?{" "}
        <Link href="/belepes" className="font-semibold text-forest-800 underline-offset-4 hover:underline">
          Lépj be
        </Link>
      </p>
    </div>
  );
}
