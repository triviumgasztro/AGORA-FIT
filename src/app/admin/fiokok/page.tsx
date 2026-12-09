import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Section, Table } from "@/components/admin/fields";
import { Notice } from "@/components/ui/Notice";
import { liveAdmin } from "@/server/auth/session";
import { listStaffAccounts } from "@/server/dal/admin-orders";
import { day } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Adminfiókok" };

const ROLE = { admin: "Admin", konyha: "Konyha" } as Record<string, string>;

/**
 * The staff accounts. Admin accounts are shown read only: who may be an admin, and whether there is a main
 * administrator with more rights, is the owner's decision – nothing here creates, disables or demotes one.
 * Kitchen accounts can be created, disabled and given a new temporary password.
 */
export default async function StaffAccountsPage() {
  const { db, user } = await liveAdmin();
  const staff = await listStaffAccounts(db, user);
  return (
    <>
      <PageTitle eyebrow="Jogosultságok" title="Adminfiókok" />
      <Notice tone="info" className="mb-5 max-w-3xl">
        Az adminfiókok itt csak megjelennek: adminfiókot létrehozni, letiltani vagy jogosultságát módosítani innen nem lehet – az adminok és a
        főadminisztrátor jogköreiről a tulajdonos dönt. Új adminfiók továbbra is a szerveren futtatott telepítő paranccsal hozható létre.
        Konyhai fiókot az alábbi űrlappal hozhatsz létre; a konyha csak a gyártási nézetet, a csomagolási listát és a címkéket látja.
      </Notice>
      <Table head={["Név", "E-mail", "Szerepkör", "Állapot", "Utolsó belépés", "Létrehozva", ""]} empty={staff.length === 0}>
        {staff.map((s) => (
          <tr key={s.id} data-staff-row={s.role}>
            <td className="px-3 py-2 font-medium">
              {s.lastName} {s.firstName}
              {s.id === user.userId && <span className="ml-2 text-[12px] text-muted">(te)</span>}
            </td>
            <td className="px-3 py-2 break-all">{s.email}</td>
            <td className="px-3 py-2">{ROLE[s.role] ?? s.role}</td>
            <td className="px-3 py-2">
              {!s.active ? <Badge tone="bad">letiltva</Badge> : s.mustChangePassword ? <Badge tone="warn">ideiglenes jelszó</Badge> : <Badge tone="good">aktív</Badge>}
            </td>
            <td className="px-3 py-2">{day(s.lastLoginAt)}</td>
            <td className="px-3 py-2">{day(s.createdAt)}</td>
            <td className="px-3 py-2">
              {s.role === "konyha" && (
                <div className="flex flex-wrap gap-3">
                  <AdminForm
                    op="kitchen.active"
                    hidden={{ id: s.id, active: !s.active }}
                    submitLabel={s.active ? "Letiltás" : "Engedélyezés"}
                    variant="link"
                    layout="inline"
                    confirm={s.active ? "Letiltod a konyhai fiókot? Azonnal kijelentkeztetjük." : undefined}
                  />
                  <AdminForm op="kitchen.resetPassword" hidden={{ id: s.id }} submitLabel="Új ideiglenes jelszó" variant="link" layout="inline" confirm="Új ideiglenes jelszót adsz? A régi azonnal érvényét veszti." />
                </div>
              )}
            </td>
          </tr>
        ))}
      </Table>
      <Section title="Konyhai fiók létrehozása" description="Ideiglenes jelszót kap, amelyet első belépéskor cserélnie kell. A jelszót csak egyszer mutatjuk meg." className="mt-5">
        <AdminForm op="kitchen.create" layout="inline" submitLabel="Fiók létrehozása" resetOnSuccess>
          <Input label="E-mail" name="email" type="email" required className="w-64" />
          <Input label="Vezetéknév" name="lastName" required className="w-40" />
          <Input label="Keresztnév" name="firstName" required className="w-40" />
        </AdminForm>
      </Section>
    </>
  );
}
