import Link from "next/link";
import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Select, Table } from "@/components/admin/fields";
import { buttonStyle } from "@/components/admin/button-style";
import { liveAdmin } from "@/server/auth/session";
import { listTrainers } from "@/server/dal/admin-edzok";
import { searchGuests } from "@/server/dal/admin-orders";
import { day } from "@/lib/admin-labels";
import { PendingText } from "@/components/ui/LinkPending";

export const metadata: Metadata = { title: "Vendégek" };

const PATH = { edzoi: "Edzői", onallo: "Önálló (MI)", rendeles: "Csak rendelés" } as const;

/** Contact data and the trainer link only – health and allergy data are not listed here. */
export default async function GuestsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { db, user } = await liveAdmin();
  const raw = (await searchParams).q;
  const q = typeof raw === "string" ? raw.trim().slice(0, 200) : "";
  const [guests, trainers] = await Promise.all([searchGuests(db, user, q || null), listTrainers(db, user)]);
  const trainerOptions = [{ value: "", label: "– nincs edző –" }, ...trainers.filter((t) => t.active).map((t) => ({ value: String(t.id), label: t.displayName }))];
  return (
    <>
      <PageTitle eyebrow="Partnerek" title="Vendégek" />
      <p className="mb-5 max-w-3xl text-[14px] text-ink-soft">
        Az edzőhöz kapcsolás tartós; csak admin módosíthatja, indoklással, és minden változás naplózódik (D6).
      </p>
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2" data-guest-search>
        <Input label="Keresés" name="q" defaultValue={q} placeholder="név, e-mail vagy telefon" className="w-72" />
        <button type="submit" className={buttonStyle("primary")}>
          Keresés
        </button>
        {q && (
          <Link href="/admin/vendegek" className={buttonStyle("link")}>
            Mind
          </Link>
        )}
      </form>
      <Table head={["Vendég", "Elérhetőség", "Útvonal", "Regisztrált", "Rendelés", "Edző"]} empty={guests.length === 0}>
        {guests.map((g) => (
          <tr key={g.customerId} className={g.active ? "" : "text-muted"} data-guest-row={g.email}>
            <td className="px-3 py-2 font-medium">
              <Link href={`/admin/vendegek/${g.customerId}`} className="text-forest-800 hover:underline">
                <PendingText>
                  {g.lastName} {g.firstName}
                </PendingText>
              </Link>{" "}
              {!g.active && <Badge>felfüggesztve</Badge>}
            </td>
            <td className="px-3 py-2 text-[12.5px]">
              {g.email}
              <span className="block text-muted">{g.phone}</span>
            </td>
            <td className="px-3 py-2">
              {g.path ? PATH[g.path] : <span className="text-muted">nincs választva</span>}
              {g.path === "edzoi" && !g.trainer && g.requestedTrainerName && (
                <span className="block text-[12px] text-brass-ink" data-requested-trainer>
                  Megadott edző: {g.requestedTrainerName}
                </span>
              )}
            </td>
            <td className="px-3 py-2">{day(g.createdAt)}</td>
            <td className="px-3 py-2 tabular-nums">{g.orders}</td>
            <td className="px-3 py-2">
              <AdminForm op="guest.trainer" hidden={{ customerId: g.customerId }} layout="inline" submitLabel="Mentés" variant="secondary">
                <Select label="Edző" name="trainerId" defaultValue={g.trainerId ? String(g.trainerId) : ""} options={trainerOptions} className="w-44" />
                <Input label="Indoklás" name="reason" required className="w-44" placeholder="pl. vendég kérése" />
              </AdminForm>
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}
