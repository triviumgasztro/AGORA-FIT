import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Select, Table } from "@/components/admin/fields";
import { liveAdmin } from "@/server/auth/session";
import { listGuests, listTrainers } from "@/server/dal/admin-edzok";
import { day } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Vendégek" };

const PATH = { edzoi: "Edzői", onallo: "Önálló (MI)" } as const;

/** Contact data and the trainer link only – health and allergy data are not listed here. */
export default async function GuestsPage() {
  const { db, user } = await liveAdmin();
  const [guests, trainers] = await Promise.all([listGuests(db, user), listTrainers(db, user)]);
  const trainerOptions = [{ value: "", label: "– nincs edző –" }, ...trainers.filter((t) => t.active).map((t) => ({ value: String(t.id), label: t.displayName }))];
  return (
    <>
      <PageTitle eyebrow="Partnerek" title="Vendégek" />
      <p className="mb-5 max-w-3xl text-[14px] text-ink-soft">
        Az edzőhöz kapcsolás tartós; csak admin módosíthatja, indoklással, és minden változás naplózódik (D6).
      </p>
      <Table head={["Vendég", "Elérhetőség", "Útvonal", "Regisztrált", "Edző"]} empty={guests.length === 0}>
        {guests.map((g) => (
          <tr key={g.customerId} className={g.active ? "" : "text-muted"}>
            <td className="px-3 py-2 font-medium">
              {g.lastName} {g.firstName} {!g.active && <Badge>letiltva</Badge>}
            </td>
            <td className="px-3 py-2 text-[12.5px]">
              {g.email}
              <span className="block text-muted">{g.phone}</span>
            </td>
            <td className="px-3 py-2">{g.path ? PATH[g.path] : <span className="text-muted">nincs választva</span>}</td>
            <td className="px-3 py-2">{day(g.createdAt)}</td>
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
