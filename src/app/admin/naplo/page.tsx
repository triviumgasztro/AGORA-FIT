import Link from "next/link";
import type { Metadata } from "next";
import { Input, PageTitle, Select, Table } from "@/components/admin/fields";
import { buttonStyle } from "@/components/admin/button-style";
import { liveAdmin } from "@/server/auth/session";
import { AUDIT_ACTION_LABEL, AUDIT_ENTITY_LABEL, AUDIT_TARGETS, listAuditLog, parseAuditFilter, type AuditEntry, type AuditFilter } from "@/server/dal/admin-audit";
import { ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL } from "@/lib/order-labels";

export const metadata: Metadata = { title: "Napló" };

const when = new Intl.DateTimeFormat("hu-HU", { dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Budapest" });
const ROLE: Record<string, string> = { admin: "admin", system: "rendszer", "": "rendszer", ugyfel: "vendég", edzo: "edző", konyha: "konyha" };
const RECIPE_STATUS: Record<string, string> = { piszkozat: "piszkozat", jovahagyva: "jóváhagyva", archivalt: "archivált" };
const actionLabel = (a: string) => AUDIT_ACTION_LABEL[a] ?? a;

function query(filter: AuditFilter, page: number) {
  const qs = new URLSearchParams();
  if (filter.user) qs.set("ki", filter.user);
  if (filter.action) qs.set("muvelet", filter.action);
  if (filter.target) qs.set("targy", filter.target);
  if (filter.subject) qs.set("erintett", filter.subject);
  if (filter.from) qs.set("tol", filter.from);
  if (filter.to) qs.set("ig", filter.to);
  if (page > 1) qs.set("oldal", String(page));
  return qs.size ? `?${qs}` : "";
}

/** A short, readable summary of what changed (the full record is in the expandable raw view). */
function summary(e: AuditEntry): string {
  const d = e.details as Record<string, unknown>;
  const status = (s: unknown) => (typeof s === "string" ? (ORDER_STATUS_LABEL[s as keyof typeof ORDER_STATUS_LABEL] ?? s) : "");
  const pay = (s: unknown) => (typeof s === "string" ? (PAYMENT_STATUS_LABEL[s as keyof typeof PAYMENT_STATUS_LABEL] ?? s) : "");
  const parts: string[] = [];
  if (e.action === "allapotvaltas") parts.push(d.from ? `${status(d.from)} → ${status(d.to)}` : `leadva: ${status(d.to)}`);
  if (e.action === "fizetes") parts.push(`${pay(d.from_payment)} → ${pay(d.to_payment)}`);
  if (typeof d.reason === "string") parts.push(d.reason);
  if (Array.isArray(d.order_items)) parts.push(`${d.order_items.length} rendelési tétel érintett`);
  if (typeof d.meal === "string" && typeof d.date === "string") parts.push(`${d.date} · ${d.meal}`);
  if (typeof d.note === "string" && d.note) parts.push(`„${d.note}”`);
  if (typeof d.where === "string") parts.push(`hol: ${d.where}`);
  if (e.action === "recept_allapot") {
    const o = d.old as { status?: string; active?: boolean } | undefined;
    const n = d.new as { status?: string; active?: boolean } | undefined;
    const label = (x?: { status?: string; active?: boolean }) => `${RECIPE_STATUS[x?.status ?? ""] ?? x?.status ?? "?"}${x?.active === false ? " (inaktív)" : ""}`;
    parts.push(`${label(o)} → ${label(n)}`);
  }
  if (e.entity === "ingredient_allergens") parts.push(`${JSON.stringify(d.old ?? [])} → ${JSON.stringify(d.new ?? [])}`);
  return parts.join(" · ");
}

/** Every logged change, newest first. Read only: the logs cannot be edited or deleted (the database refuses it too). */
export default async function AuditLogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { db, user } = await liveAdmin();
  const filter = parseAuditFilter(await searchParams);
  const { entries, total, actions, pageSize } = await listAuditLog(db, user, filter);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const filtered = Boolean(filter.user || filter.action || filter.target || filter.subject || filter.from || filter.to);

  return (
    <>
      <PageTitle eyebrow="Ellenőrzés" title="Napló">
        <p className="mt-1 max-w-3xl text-[13.5px] text-ink-soft">
          Minden naplózott változás: allergén- és receptadatok, keresztszennyeződés, kockázatértékelések, fiókok, visszatartott tételek,
          egészségügyi adatok megtekintése és a rendelések állapotváltásai. A napló csak olvasható – innen sem módosítani, sem törölni nem
          lehet, és az adatbázis is megtiltja.
        </p>
      </PageTitle>
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2" data-audit-filter>
        <Input label="Ki (név vagy e-mail)" name="ki" defaultValue={filter.user ?? ""} className="w-52" />
        <Select
          label="Művelet"
          name="muvelet"
          defaultValue={filter.action ?? ""}
          options={[{ value: "", label: "Mind" }, ...actions.map((a) => ({ value: a, label: actionLabel(a) }))]}
          className="w-56"
        />
        <Select
          label="Érintett típusa"
          name="targy"
          defaultValue={filter.target ?? ""}
          options={[{ value: "", label: "Mind" }, ...Object.entries(AUDIT_TARGETS).map(([value, t]) => ({ value, label: t.label }))]}
          className="w-40"
        />
        <Input label="Érintett (név, rendelésszám)" name="erintett" defaultValue={filter.subject ?? ""} placeholder="pl. zabpehely, AF-2026-…" className="w-56" />
        <Input label="Ettől" name="tol" type="date" defaultValue={filter.from ?? ""} />
        <Input label="Eddig" name="ig" type="date" defaultValue={filter.to ?? ""} />
        <button type="submit" className={buttonStyle("primary")}>
          Szűrés
        </button>
        {filtered && (
          <Link href="/admin/naplo" className={buttonStyle("link")}>
            Szűrők törlése
          </Link>
        )}
      </form>
      <p className="mb-2 text-[12.5px] text-muted" data-audit-total={total}>
        {total} bejegyzés{pages > 1 ? ` · ${filter.page}. oldal / ${pages}` : ""}
      </p>
      <Table head={["Időpont", "Ki", "Művelet", "Érintett", "Részletek"]} empty={entries.length === 0}>
        {entries.map((e) => (
          <tr key={e.key} data-audit-entry={e.key} data-audit-action={e.action} className="align-top">
            <td className="px-3 py-2 text-[12.5px] whitespace-nowrap tabular-nums">{when.format(new Date(e.at))}</td>
            <td className="px-3 py-2 text-[13px]">
              {e.userName ?? ROLE[e.role] ?? e.role}
              {e.userEmail && <span className="block text-[12px] text-muted">{e.userEmail}</span>}
              {e.userName && <span className="block text-[12px] text-muted">{ROLE[e.role] ?? e.role}</span>}
            </td>
            <td className="px-3 py-2 text-[13px]">{actionLabel(e.action)}</td>
            <td className="px-3 py-2 text-[13px]">
              <span className="block text-[12px] text-muted">{AUDIT_ENTITY_LABEL[e.entity] ?? e.entity}</span>
              {e.href ? (
                <Link href={e.href} className="text-forest-800 hover:underline">
                  {e.subject ?? `#${e.entityId}`}
                </Link>
              ) : (
                (e.subject ?? (e.entityId !== null ? `#${e.entityId}` : "–"))
              )}
            </td>
            <td className="max-w-md px-3 py-2 text-[12.5px] text-ink-soft">
              {summary(e)}
              {Object.keys(e.details).length > 0 && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-muted">Teljes bejegyzés</summary>
                  <pre className="mt-1 max-h-60 overflow-auto rounded bg-sand-50 p-2 text-[11.5px] whitespace-pre-wrap">{JSON.stringify(e.details, null, 2)}</pre>
                </details>
              )}
            </td>
          </tr>
        ))}
      </Table>
      {pages > 1 && (
        <nav aria-label="Lapozás" className="mt-3 flex items-center gap-2" data-audit-pages>
          {filter.page > 1 && (
            <Link href={`/admin/naplo${query(filter, filter.page - 1)}`} className={buttonStyle("secondary")}>
              Újabbak
            </Link>
          )}
          {filter.page < pages && (
            <Link href={`/admin/naplo${query(filter, filter.page + 1)}`} className={buttonStyle("secondary")}>
              Régebbiek
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
