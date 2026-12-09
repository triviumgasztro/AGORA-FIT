import type { Metadata } from "next";
import { Badge, PageTitle, Table } from "@/components/admin/fields";
import { Notice } from "@/components/ui/Notice";
import { liveAdmin } from "@/server/auth/session";
import { listStaffAccounts } from "@/server/dal/admin-orders";
import { day } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Adminfiókok" };

const ROLE = { admin: "Admin", konyha: "Konyha" } as Record<string, string>;

/**
 * The staff accounts, read only. Who may be an admin, and whether there is a main administrator with
 * more rights, is the owner's decision: nothing here creates, disables or demotes an admin account.
 */
export default async function StaffAccountsPage() {
  const { db, user } = await liveAdmin();
  const staff = await listStaffAccounts(db, user);
  return (
    <>
      <PageTitle eyebrow="Jogosultságok" title="Adminfiókok" />
      <Notice tone="info" className="mb-5 max-w-3xl">
        Ez az oldal csak megjelenít. Adminfiókot létrehozni, letiltani vagy jogosultságát módosítani innen nem lehet: az adminok és a
        főadminisztrátor jogköreiről a tulajdonos dönt. Új adminfiók továbbra is a szerveren futtatott telepítő paranccsal hozható létre.
      </Notice>
      <Table head={["Név", "E-mail", "Szerepkör", "Állapot", "Utolsó belépés", "Létrehozva"]} empty={staff.length === 0}>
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
          </tr>
        ))}
      </Table>
    </>
  );
}
