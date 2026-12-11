import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Badge, Input, NumberInput, PageTitle, Section } from "@/components/admin/fields";
import { Notice } from "@/components/ui/Notice";
import { DietEditor } from "@/components/edzo/DietEditor";
import { TrainerForm } from "@/components/edzo/TrainerForm";
import { liveTrainer } from "@/server/auth/session";
import { ForbiddenError } from "@/server/dal/access";
import { getDietEditor } from "@/server/dal/trainer-diets";
import { ALLERGEN_LABEL, DIET_STATUS, SEVERITY_LABEL, day } from "@/lib/admin-labels";
import { PendingText } from "@/components/ui/LinkPending";

export const metadata: Metadata = { title: "Étrend" };

const plusDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export default async function DietPage({ params }: { params: Promise<{ id: string }> }) {
  const { db, user } = await liveTrainer();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const data = await getDietEditor(db, user, id).catch((e: unknown) => {
    // Another trainer's diet, or not a trainer's diet at all: as if it did not exist.
    if (e instanceof ForbiddenError) notFound();
    throw e;
  });
  const { diet, guest } = data;
  const status = DIET_STATUS[diet.status] ?? { label: diet.status, tone: "neutral" as const };
  const archived = diet.status === "lejart";
  const span = Math.round((Date.parse(diet.validTo) - Date.parse(diet.validFrom)) / 86_400_000);
  const nextFrom = plusDays(diet.validTo, 1);

  return (
    <>
      <PageTitle eyebrow={`Étrend · ${guest.name}`} title={diet.title}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={status.tone}>{status.label}</Badge>
          {diet.status === "piszkozat" && (
            <TrainerForm
              op="diet.status"
              hidden={{ id, status: "jovahagyva" }}
              submitLabel="Közzététel a vendégnek"
              layout="inline"
              confirm="Közzéteszed? A vendég azonnal látja a saját felületén."
            />
          )}
          {diet.status === "jovahagyva" && (
            <TrainerForm
              op="diet.status"
              hidden={{ id, status: "piszkozat" }}
              submitLabel="Visszavonás piszkozatba"
              variant="secondary"
              layout="inline"
              confirm="Visszavonod? A vendég addig nem látja, amíg újra közzé nem teszed."
            />
          )}
          {!archived ? (
            <TrainerForm op="diet.status" hidden={{ id, status: "lejart" }} submitLabel="Archiválás" variant="link" layout="inline" confirm="Archiválod az étrendet?" />
          ) : (
            <TrainerForm op="diet.status" hidden={{ id, status: "piszkozat" }} submitLabel="Visszaállítás piszkozatba" variant="secondary" layout="inline" />
          )}
        </div>
      </PageTitle>

      <div className="mb-5 flex flex-wrap items-center gap-2 text-[13.5px]">
        <Link href={`/edzo/vendegek/${diet.customerId}`} className="-my-2 inline-block py-2 font-semibold text-forest-800 hover:underline">
          <PendingText>← {guest.name}</PendingText>
        </Link>
        <span className="text-muted">
          · {day(diet.validFrom)} – {day(diet.validTo)}
        </span>
        {guest.allergies.map((a) => (
          <Badge key={a.allergen} tone={a.severity === "sulyos" ? "bad" : "warn"}>
            {ALLERGEN_LABEL[a.allergen]} – {SEVERITY_LABEL[a.severity]}
          </Badge>
        ))}
        {guest.dislikes.map((d) => (
          <Badge key={d.id}>kerüli: {d.name}</Badge>
        ))}
      </div>

      {diet.status === "jovahagyva" && (
        <Notice tone="info" className="mb-5">
          Ez az étrend közzé van téve: minden mentett módosítást a vendég azonnal lát, és a rendszer naplózza.
        </Notice>
      )}
      {!data.hasCatalog && !archived && (
        <Notice tone="warning" title="Még nincs kiosztott kínálatod" className="mb-5">
          Étrendet az AGORA által neked kiosztott kínálatból állíthatsz össze. Kérd az AGORA-t, hogy rendeljen hozzád kínálatot.
        </Notice>
      )}

      <DietEditor dietId={id} editable={!archived} target={diet.target} meals={data.meals} recipes={data.recipes} components={data.components} />

      {!archived && (
        <Section title="Az étrend adatai" className="mt-8">
          <TrainerForm op="diet.update" hidden={{ id }}>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input label="Cím" name="title" required defaultValue={diet.title} className="sm:col-span-3" />
              <Input label="Érvényes ettől" name="validFrom" type="date" required defaultValue={diet.validFrom} />
              <Input label="Érvényes eddig" name="validTo" type="date" required defaultValue={diet.validTo} hint="legfeljebb 13 hét" />
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <NumberInput label="Napi energia (kcal)" name="targetKcal" required defaultValue={diet.target.kcal} />
              <NumberInput label="Fehérje (g)" name="targetProtein" required defaultValue={diet.target.protein} />
              <NumberInput label="Szénhidrát (g)" name="targetCarbs" required defaultValue={diet.target.carbs} />
              <NumberInput label="Zsír (g)" name="targetFat" required defaultValue={diet.target.fat} />
            </div>
          </TrainerForm>
        </Section>
      )}

      <Section title="Másolat új időszakra" className="mt-6" description="Új piszkozat ugyanezekkel az ételekkel és célokkal, például a következő hétre.">
        <TrainerForm op="diet.copy" hidden={{ id }} submitLabel="Másolat készítése">
          <div className="grid gap-3 sm:grid-cols-3">
            <Input label="Cím" name="title" required defaultValue={`${diet.title} (folytatás)`} />
            <Input label="Érvényes ettől" name="validFrom" type="date" required defaultValue={nextFrom} />
            <Input label="Érvényes eddig" name="validTo" type="date" required defaultValue={plusDays(nextFrom, span)} />
          </div>
        </TrainerForm>
      </Section>
    </>
  );
}
