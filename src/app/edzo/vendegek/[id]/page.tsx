import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Badge, Input, NumberInput, PageTitle, Section, Table } from "@/components/admin/fields";
import { TrainerForm } from "@/components/edzo/TrainerForm";
import { liveTrainer } from "@/server/auth/session";
import { ForbiddenError } from "@/server/dal/access";
import { getMyGuest, listMyGuestOrders } from "@/server/dal/trainer";
import { ALLERGEN_LABEL, DIET_SOURCE, DIET_STATUS, ORDER_STATUS_LABEL, SEVERITY_LABEL, day, huf } from "@/lib/admin-labels";
import { PendingText } from "@/components/ui/LinkPending";

export const metadata: Metadata = { title: "Vendég" };

const nextMonday = () => {
  const d = new Date();
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
};
const plusDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export default async function GuestPage({ params }: { params: Promise<{ id: string }> }) {
  const { db, user } = await liveTrainer();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const guest = await getMyGuest(db, user, id).catch((e: unknown) => {
    // Not this trainer's guest: as if it did not exist.
    if (e instanceof ForbiddenError) notFound();
    throw e;
  });
  const orders = (await listMyGuestOrders(db, user)).filter((o) => o.customerId === id);
  const from = nextMonday();

  return (
    <>
      <PageTitle eyebrow="Vendégeim" title={guest.name}>
        <p className="text-[13.5px] text-muted">
          {guest.email}
          {guest.phone && ` · ${guest.phone}`}
          {guest.linkedAt && ` · vendéged ${day(guest.linkedAt)} óta`}
        </p>
      </PageTitle>

      <Section
        title="Allergiák és kerülendő alapanyagok"
        description="A vendég adja meg és módosítja. Az étrend-szerkesztő ehhez méri az ételeket: ütköző ételt nem kínál fel, és az adatbázis sem enged be."
      >
        {guest.allergies.length === 0 && guest.dislikes.length === 0 ? (
          <p className="text-[13.5px] text-muted">A vendég nem adott meg allergiát vagy kerülendő alapanyagot.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {guest.allergies.map((a) => (
              <Badge key={a.allergen} tone={a.severity === "sulyos" ? "bad" : "warn"}>
                {ALLERGEN_LABEL[a.allergen]} – {SEVERITY_LABEL[a.severity]}
              </Badge>
            ))}
            {guest.dislikes.map((d) => (
              <Badge key={d.id}>kerüli: {d.name}</Badge>
            ))}
          </div>
        )}
      </Section>

      <Section title="Étrendek" className="mt-6" description="A piszkozatot a vendég nem látja; közzététel után a saját felületén jelenik meg.">
        <Table head={["Cím", "Időszak", "Állapot", "Étkezés", ""]} empty={guest.diets.length === 0}>
          {guest.diets.map((d) => (
            <tr key={d.id}>
              <td className="px-3 py-2 font-medium">{d.title}</td>
              <td className="px-3 py-2 whitespace-nowrap">
                {day(d.validFrom)} – {day(d.validTo)}
              </td>
              <td className="px-3 py-2">
                <Badge tone={DIET_STATUS[d.status]?.tone ?? "neutral"}>{DIET_STATUS[d.status]?.label ?? d.status}</Badge>
                {!d.mine && <span className="block text-[12px] text-muted">készítette: {DIET_SOURCE[d.source]}</span>}
              </td>
              <td className="px-3 py-2 tabular-nums">{d.meals}</td>
              <td className="px-3 py-2 text-right">
                {d.mine ? (
                  <Link href={`/edzo/etrendek/${d.id}`} className="font-semibold text-forest-800 hover:underline">
                    <PendingText>Szerkesztés</PendingText>
                  </Link>
                ) : (
                  <span className="text-[12px] text-muted">csak olvasható</span>
                )}
              </td>
            </tr>
          ))}
        </Table>
        <details className="mt-4 rounded-[var(--radius-card)] border border-sand-200 bg-white p-4" open={guest.diets.length === 0}>
          <summary className="-my-2 cursor-pointer py-2 text-[13.5px] font-semibold text-forest-800">Új étrend</summary>
          <TrainerForm op="diet.create" hidden={{ customerId: id }} submitLabel="Létrehozás és szerkesztés" className="mt-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Input label="Cím" name="title" required defaultValue="Heti étrend" className="sm:col-span-3" />
              <Input label="Érvényes ettől" name="validFrom" type="date" required defaultValue={from} />
              <Input label="Érvényes eddig" name="validTo" type="date" required defaultValue={plusDays(from, 6)} hint="legfeljebb 13 hét" />
            </div>
            <p className="text-[13px] font-semibold text-ink">Napi célok</p>
            <div className="grid gap-3 sm:grid-cols-4">
              <NumberInput label="Energia (kcal)" name="targetKcal" required defaultValue={2000} />
              <NumberInput label="Fehérje (g)" name="targetProtein" required defaultValue={140} />
              <NumberInput label="Szénhidrát (g)" name="targetCarbs" required defaultValue={200} />
              <NumberInput label="Zsír (g)" name="targetFat" required defaultValue={65} />
            </div>
          </TrainerForm>
        </details>
      </Section>

      <Section title="Rendelések" className="mt-6" description="Csak olvasható. A rendelések leadása az adatbázisba a következő részszakaszban (4d) indul.">
        <Table head={["Szám", "Időszak", "Étkezés", "Összeg", "Állapot"]} empty={orders.length === 0}>
          {orders.map((o) => (
            <tr key={o.id}>
              <td className="px-3 py-2">{o.number}</td>
              <td className="px-3 py-2 whitespace-nowrap">
                {day(o.firstDate)} – {day(o.lastDate)}
              </td>
              <td className="px-3 py-2 tabular-nums">{o.mealCount}</td>
              <td className="px-3 py-2 tabular-nums">{huf(o.total)}</td>
              <td className="px-3 py-2">{ORDER_STATUS_LABEL[o.status]}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}
