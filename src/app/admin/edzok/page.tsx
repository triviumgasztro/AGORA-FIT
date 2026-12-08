import Link from "next/link";
import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Section, Table } from "@/components/admin/fields";
import { liveAdmin } from "@/server/auth/session";
import { listTrainers } from "@/server/dal/admin-edzok";
import { day } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Edzők" };

export default async function TrainersPage() {
  const { db, user } = await liveAdmin();
  const rows = await listTrainers(db, user);
  return (
    <>
      <PageTitle eyebrow="Partnerek" title="Edzők és kuponok" />
      <Table head={["Edző", "E-mail", "Ajánlói kód", "Vendég", "Utolsó belépés", "Állapot"]} empty={rows.length === 0}>
        {rows.map((t) => (
          <tr key={t.id}>
            <td className="px-3 py-2">
              <Link href={`/admin/edzok/${t.id}`} className="font-medium text-forest-800 hover:underline">
                {t.displayName}
              </Link>
              <span className="block text-[12px] text-muted">{t.title}</span>
            </td>
            <td className="px-3 py-2">{t.email}</td>
            <td className="px-3 py-2">{t.codes.join(", ") || "–"}</td>
            <td className="px-3 py-2 tabular-nums">{t.guests}</td>
            <td className="px-3 py-2">{day(t.lastLoginAt)}</td>
            <td className="px-3 py-2">
              {!t.active ? <Badge>letiltva</Badge> : t.mustChangePassword ? <Badge tone="warn">ideiglenes jelszó</Badge> : <Badge tone="good">aktív</Badge>}
            </td>
          </tr>
        ))}
      </Table>
      <Section
        title="Új edzői fiók"
        className="mt-6"
        description="Az edző ideiglenes jelszót kap, amelyet csak most látsz: add át személyesen. Első belépéskor saját jelszót kell választania. (E-mail-küldés még nincs.)"
      >
        <AdminForm op="trainer.create" submitLabel="Fiók létrehozása">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Input label="E-mail-cím (belépéshez)" name="email" type="email" required autoComplete="off" />
            <Input label="Vezetéknév" name="lastName" required />
            <Input label="Keresztnév" name="firstName" required />
            <Input label="Megjelenített név" name="displayName" required hint="ezt látják a vendégek" />
            <Input label="Titulus" name="title" placeholder="Személyi edző" />
            <Input label="Ajánlói kód (nem kötelező)" name="code" placeholder="pl. KOVACS-24" hint="4–20 karakter: nagybetű, szám, kötőjel" />
          </div>
        </AdminForm>
      </Section>
    </>
  );
}
