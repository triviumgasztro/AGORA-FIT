import Link from "next/link";
import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Select, Table } from "@/components/admin/fields";
import { buttonStyle } from "@/components/admin/button-style";
import { Notice } from "@/components/ui/Notice";
import { liveAdmin } from "@/server/auth/session";
import { listNotifications, NOTIFICATION_STATUSES, parseNotificationFilter, type NotificationStatus } from "@/server/dal/notifications";
import { EVENT_LABEL, NOTIFICATION_EVENTS } from "@/server/notifications/templates";

export const metadata: Metadata = { title: "Értesítések" };

const STATUS_LABEL: Record<NotificationStatus, string> = {
  varakozik: "Sorban vár",
  elfogva: "Preview – nem ment ki",
  elkuldve: "Elküldve",
  hiba: "Hiba",
  belso: "Csak az alkalmazásban",
};
const STATUS_TONE: Record<NotificationStatus, "neutral" | "good" | "warn" | "bad"> = {
  varakozik: "warn",
  elfogva: "neutral",
  elkuldve: "good",
  hiba: "bad",
  belso: "neutral",
};
const time = (d: Date | null) =>
  d ? new Date(d).toLocaleString("hu-HU", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" }) : "–";

/**
 * Package 6: every message the platform would send – registration, order confirmation, state changes,
 * cancellation, trainer invitation, diet published, password reset. In Preview mode nothing is sent; the
 * text is readable here.
 */
export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { db, user } = await liveAdmin();
  const filter = parseNotificationFilter(await searchParams);
  const { rows, counts, preview } = await listNotifications(db, user, filter);
  const filtered = Boolean(filter.event || filter.status || filter.q);
  return (
    <>
      <PageTitle eyebrow="Értesítések" title="Értesítésnapló" />
      {preview ? (
        <Notice tone="info" title="Preview mód: valódi e-mail nem megy ki" className="mb-5 max-w-3xl">
          Nincs jóváhagyott e-mail-szolgáltató, ezért az értesítések csak itt olvashatók. A jelszó-visszaállító hivatkozás is itt látszik,
          hogy a folyamat kipróbálható legyen; valódi szolgáltató bekötése után a kézbesített hivatkozás innen törlődik.
        </Notice>
      ) : (
        <Notice tone="warning" className="mb-5 max-w-3xl">
          Az értesítési szolgáltató beállítása nem jóváhagyott értéket tartalmaz: az üzenetek a sorban maradnak, nem mennek ki.
        </Notice>
      )}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <form method="get" className="flex flex-wrap items-end gap-2" data-notification-filter>
          <Select
            label="Esemény"
            name="esemeny"
            defaultValue={filter.event ?? ""}
            options={[{ value: "", label: "Mind" }, ...NOTIFICATION_EVENTS.map((e) => ({ value: e, label: EVENT_LABEL[e] }))]}
            className="w-56"
          />
          <Select
            label="Állapot"
            name="allapot"
            defaultValue={filter.status ?? ""}
            options={[{ value: "", label: "Mind" }, ...NOTIFICATION_STATUSES.map((s) => ({ value: s, label: `${STATUS_LABEL[s]} (${counts[s] ?? 0})` }))]}
            className="w-56"
          />
          <Input label="Címzett" name="q" defaultValue={filter.q} placeholder="e-mail-cím" className="w-56" />
          <button type="submit" className={buttonStyle("primary")}>
            Szűrés
          </button>
          {filtered && (
            <Link href="/admin/ertesitesek" className={buttonStyle("link")}>
              Szűrők törlése
            </Link>
          )}
        </form>
        {(counts.varakozik ?? 0) > 0 && (
          <AdminForm op="notifications.deliver" layout="inline" submitLabel={`Sorban várók kézbesítése (${counts.varakozik})`} variant="secondary" />
        )}
      </div>
      <p className="mb-2 text-[12.5px] text-muted">
        {rows.length} értesítés{rows.length === 200 ? " (a legutóbbi 200)" : ""}
      </p>
      <Table head={["Idő", "Esemény", "Címzett", "Tárgy és szöveg", "Állapot"]} empty={rows.length === 0}>
        {rows.map((n) => (
          <tr key={n.id} data-notification={n.event}>
            <td className="px-3 py-2 text-[12.5px] whitespace-nowrap text-muted">{time(n.createdAt)}</td>
            <td className="px-3 py-2 text-[12.5px]">{n.eventLabel}</td>
            <td className="px-3 py-2 text-[12.5px] break-all">{n.email}</td>
            <td className="px-3 py-2">
              <details>
                <summary className="-my-1 cursor-pointer py-1 font-medium" data-notification-subject>
                  {n.subject}
                </summary>
                <pre className="mt-2 max-w-xl font-sans text-[12.5px] whitespace-pre-wrap text-ink-soft break-words" data-notification-text>
                  {n.text}
                </pre>
              </details>
            </td>
            <td className="px-3 py-2">
              <Badge tone={STATUS_TONE[n.status]}>{STATUS_LABEL[n.status]}</Badge>
              {n.error && <span className="mt-1 block max-w-48 text-[11.5px] text-danger">{n.error}</span>}
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}
