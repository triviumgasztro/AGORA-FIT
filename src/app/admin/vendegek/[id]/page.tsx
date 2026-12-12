import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Section, Select, Table } from "@/components/admin/fields";
import { liveAdmin } from "@/server/auth/session";
import { listTrainers } from "@/server/dal/admin-edzok";
import { getGuestForAdmin, guestDiets } from "@/server/dal/admin-orders";
import { ALLERGEN_LABEL, DIET_STATUS, day, huf, SEVERITY_LABEL } from "@/lib/admin-labels";
import { ORDER_STATUS_LABEL, ORDER_STATUS_TONE, PAYMENT_STATUS_LABEL } from "@/lib/order-labels";
import { PendingText } from "@/components/ui/LinkPending";

export const metadata: Metadata = { title: "Vendég" };

const PATH = { edzoi: "Edzői", onallo: "Önálló (MI)", rendeles: "Csak rendelés" } as const;
const LINK_SOURCE: Record<string, string> = { kod: "ajánlói kód", admin: "admin" };

export default async function AdminGuestPage({ params }: { params: Promise<{ id: string }> }) {
  const { db, user } = await liveAdmin();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const g = await getGuestForAdmin(db, user, id);
  if (!g) notFound();
  const [{ active, upcoming }, trainers] = await Promise.all([guestDiets(db, user, id), listTrainers(db, user)]);
  const trainerName = new Map(trainers.map((t) => [t.id, t.displayName]));
  const trainerOptions = [{ value: "", label: "– nincs edző –" }, ...trainers.filter((t) => t.active).map((t) => ({ value: String(t.id), label: t.displayName }))];

  return (
    <>
      <PageTitle eyebrow="Vendégek" title={`${g.lastName} ${g.firstName}`}>
        <div className="flex flex-wrap items-center gap-2" data-guest-active={g.active}>
          {g.active ? <Badge tone="good">aktív</Badge> : <Badge tone="bad">felfüggesztve</Badge>}
          <AdminForm
            op="guest.active"
            hidden={{ customerId: g.customerId, active: !g.active }}
            submitLabel={g.active ? "Felfüggesztés" : "Újraaktiválás"}
            variant={g.active ? "danger" : "secondary"}
            layout="inline"
            confirm={g.active ? "Felfüggeszted a vendég fiókját? Azonnal kijelentkeztetjük, és nem tud belépni, amíg újra nem aktiválod. A rendelései megmaradnak." : undefined}
          />
        </div>
      </PageTitle>

      <div className="flex flex-col gap-5">
        <div className="grid gap-5 lg:grid-cols-2">
          <Section title="Profil">
            <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5 text-[14px]">
              <dt className="text-muted">E-mail</dt>
              <dd className="break-all">{g.email}</dd>
              <dt className="text-muted">Telefon</dt>
              <dd>{g.phone || "–"}</dd>
              <dt className="text-muted">Útvonal</dt>
              <dd>
                {g.path ? PATH[g.path] : "nincs választva"}
                {g.path === "onallo" && (
                  <Link href="/admin/mi-etrendek" className="ml-2 text-forest-800 hover:underline">
                    MI-étrendek
                  </Link>
                )}
              </dd>
              <dt className="text-muted">Regisztrált</dt>
              <dd>{day(g.createdAt)}</dd>
              <dt className="text-muted">Utolsó belépés</dt>
              <dd>{day(g.lastLoginAt)}</dd>
              <dt className="text-muted">Egészségügyi hozzájárulás</dt>
              <dd>{g.healthDataConsentAt ? day(g.healthDataConsentAt) : "nincs"}</dd>
              <dt className="text-muted">Szállítási cím</dt>
              <dd>{g.delivery?.street ? `${g.delivery.postalCode} ${g.delivery.city}, ${g.delivery.street}` : "nincs megadva"}</dd>
            </dl>
          </Section>
          <Section title="Edző" description="A kapcsolat tartós; csak admin módosíthatja, indoklással, és minden változás naplózódik (D6).">
            <p className="mb-3 text-[14px]">
              {g.trainer ? (
                <>
                  <span className="font-medium">{g.trainer}</span>
                  {g.trainerLinkedAt && <span className="text-muted"> · {day(g.trainerLinkedAt)} óta</span>}
                </>
              ) : (
                <span className="text-muted">Nincs edzője.</span>
              )}
            </p>
            {g.requestedTrainerName && (
              // The name the guest gave at registration: only a note – the link is made here, by an admin.
              <p className="mb-3 text-[13.5px] text-ink-soft" data-requested-trainer>
                Regisztrációkor megadott edző: <span className="font-medium text-ink">{g.requestedTrainerName}</span>
                {!g.trainer && <span className="text-muted"> – ellenőrzés után rendeld hozzá.</span>}
              </p>
            )}
            <AdminForm op="guest.trainer" hidden={{ customerId: g.customerId }} layout="inline" submitLabel="Mentés" variant="secondary">
              <Select label="Edző" name="trainerId" defaultValue={g.trainerId ? String(g.trainerId) : ""} options={trainerOptions} className="w-48" />
              <Input label="Indoklás" name="reason" required className="w-52" placeholder="pl. vendég kérése" />
            </AdminForm>
            {g.trainerHistory.length > 0 && (
              <ul className="mt-4 flex flex-col gap-1 text-[12.5px] text-ink-soft">
                {g.trainerHistory.map((h, i) => (
                  <li key={i}>
                    {day(h.changedAt)}: {h.fromTrainerId ? trainerName.get(h.fromTrainerId) ?? "?" : "–"} → {h.toTrainerId ? trainerName.get(h.toTrainerId) ?? "?" : "–"}{" "}
                    <span className="text-muted">
                      ({LINK_SOURCE[h.source] ?? h.source}
                      {h.reason ? `: ${h.reason}` : ""})
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <Section title="Allergiák és kerülendők" description="Egészségügyi adat. A megtekintést naplózzuk.">
          <div className="flex flex-wrap gap-1.5 text-[13.5px]" data-health>
            {g.health.allergies.length === 0 && g.health.dislikes.length === 0 && <span className="text-muted">Nincs megadva.</span>}
            {g.health.allergies.map((a) => (
              <Badge key={a.allergen} tone={a.severity === "intolerancia" ? "warn" : "bad"}>
                {ALLERGEN_LABEL[a.allergen]} · {SEVERITY_LABEL[a.severity]}
              </Badge>
            ))}
            {g.health.dislikes.map((d) => (
              <Badge key={d.ingredientId}>kerülendő: {d.name}</Badge>
            ))}
          </div>
        </Section>

        <Section title="Étrend">
          {active ? (
            <div data-active-diet className="text-[14px]">
              <p className="font-medium">
                {active.title} <Badge tone="good">{DIET_STATUS[active.status]?.label ?? active.status}</Badge>
              </p>
              <p className="text-[13px] text-muted">
                {day(active.validFrom)} – {day(active.validTo)} · {active.trainerName || "AGORA"} · napi cél {Math.round(active.dailyTarget.kcal)} kcal,{" "}
                {Math.round(active.dailyTarget.protein)} g fehérje
              </p>
            </div>
          ) : (
            <p className="text-[14px] text-muted" data-active-diet="">
              Ma nincs érvényes, közzétett étrendje{g.path === "onallo" || !g.trainer ? " – az étlapról rendelhet." : "."}
            </p>
          )}
          {upcoming.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1 text-[13px] text-ink-soft">
              {upcoming.map((d) => (
                <li key={d.id}>
                  {d.title} · {day(d.validFrom)} – {day(d.validTo)} · {DIET_STATUS[d.status]?.label ?? d.status}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title={`Rendelések (${g.orders.length})`}>
          <Table head={["Szám", "Szállítás", "Étkezés", "Végösszeg", "Állapot", "Fizetés"]} empty={g.orders.length === 0}>
            {g.orders.map((o) => (
              <tr key={o.id} className={o.status === "lemondva" ? "text-muted" : ""}>
                <td className="px-3 py-2 font-medium whitespace-nowrap">
                  <Link href={`/admin/rendelesek/${o.id}`} className="text-forest-800 hover:underline">
                    <PendingText>{o.number}</PendingText>
                  </Link>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{o.firstDate === o.lastDate ? day(o.firstDate) : `${day(o.firstDate)} – ${day(o.lastDate)}`}</td>
                <td className="px-3 py-2 tabular-nums">
                  {o.mealCount}
                  {o.conflicts > 0 && (
                    <span className="ml-2">
                      <Badge tone="bad">{o.conflicts} ütközés</Badge>
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 tabular-nums">{huf(o.total)}</td>
                <td className="px-3 py-2">
                  <Badge tone={ORDER_STATUS_TONE[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Badge>
                </td>
                <td className="px-3 py-2 text-[12.5px]">{PAYMENT_STATUS_LABEL[o.paymentStatus]}</td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
    </>
  );
}
