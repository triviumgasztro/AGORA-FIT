import Link from "next/link";
import type { Metadata } from "next";
import { Badge, Check, Input, PageTitle, Select, Table } from "@/components/admin/fields";
import { AdminForm } from "@/components/admin/AdminForm";
import { buttonStyle } from "@/components/admin/button-style";
import { liveAdmin } from "@/server/auth/session";
import { getGuestCancelSettings, listOrders, ORDER_STATUSES, parseOrderFilter, type GuestCancelSettings } from "@/server/dal/admin-orders";
import { day, huf } from "@/lib/admin-labels";
import { FULFILMENT_LABEL, ORDER_STATUS_LABEL, ORDER_STATUS_TONE, PAYMENT_STATUS_LABEL } from "@/lib/order-labels";
import { cn } from "@/lib/cn";
import { PendingText } from "@/components/ui/LinkPending";

export const metadata: Metadata = { title: "Rendelések" };

const range = (a: string, b: string) => (a === b ? day(a) : `${day(a)} – ${day(b)}`);

/** Every order, newest first; filter by state, guest (name, e-mail, phone, number) and date. */
export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { db, user } = await liveAdmin();
  const params = await searchParams;
  const filter = parseOrderFilter(params);
  const [{ rows, counts }, cancelRule] = await Promise.all([listOrders(db, user, filter), getGuestCancelSettings(db, user)]);
  const filtered = Boolean(filter.q || filter.from || filter.to || filter.status);
  const chip = (status: string | null, label: string, n?: number) => {
    const qs = new URLSearchParams();
    if (status) qs.set("allapot", status);
    if (filter.q) qs.set("q", filter.q);
    if (filter.from) qs.set("tol", filter.from);
    if (filter.to) qs.set("ig", filter.to);
    if (filter.dateBy === "leadas") qs.set("datum", "leadas");
    const active = (filter.status ?? null) === status;
    return (
      <Link
        key={status ?? "mind"}
        href={`/admin/rendelesek${qs.size ? `?${qs}` : ""}`}
        aria-current={active ? "page" : undefined}
        className={cn(
          "press inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium whitespace-nowrap",
          active ? "border-forest-800 bg-forest-800 text-cream" : "border-sand-200 bg-white text-ink-soft hover:border-forest-800/40",
        )}
      >
        {label}
        {n !== undefined && <span className={cn("tabular-nums", active ? "text-cream/80" : "text-muted")}>{n}</span>}
      </Link>
    );
  };

  return (
    <>
      <PageTitle eyebrow="Rendeléskezelés" title="Rendelések" />
      <GuestCancelRule rule={cancelRule} />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2" data-order-filter>
        <Input label="Vendég vagy rendelésszám" name="q" defaultValue={filter.q ?? ""} placeholder="név, e-mail, telefon, AF-…" className="w-64" />
        <Select
          label="Állapot"
          name="allapot"
          defaultValue={filter.status ?? ""}
          options={[{ value: "", label: "Mind" }, { value: "aktiv", label: "Folyamatban lévők" }, ...ORDER_STATUSES.map((s) => ({ value: s, label: ORDER_STATUS_LABEL[s] }))]}
          className="w-52"
        />
        <Select
          label="Dátum szerint"
          name="datum"
          defaultValue={filter.dateBy}
          options={[
            { value: "szallitas", label: "Szállítási nap" },
            { value: "leadas", label: "Leadás napja" },
          ]}
          className="w-40"
        />
        <Input label="Ettől" name="tol" type="date" defaultValue={filter.from ?? ""} />
        <Input label="Eddig" name="ig" type="date" defaultValue={filter.to ?? ""} />
        <button type="submit" className={buttonStyle("primary")}>
          Szűrés
        </button>
        {filtered && (
          <Link href="/admin/rendelesek" className={buttonStyle("link")}>
            Szűrők törlése
          </Link>
        )}
      </form>
      <nav aria-label="Állapot szerint" className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
        {chip(null, "Mind")}
        {chip("aktiv", "Folyamatban")}
        {ORDER_STATUSES.map((s) => chip(s, ORDER_STATUS_LABEL[s], counts[s] ?? 0))}
      </nav>
      <p className="mb-2 text-[12.5px] text-muted">
        {rows.length} rendelés{rows.length === 200 ? " (az első 200 – szűkíts a szűrőkkel)" : ""}
      </p>
      <Table head={["Szám", "Vendég", "Szállítás", "Étkezés", "Végösszeg", "Állapot", "Fizetés", "Leadva"]} empty={rows.length === 0}>
        {rows.map((o) => (
          <tr key={o.id} data-order-row={o.number} className={o.status === "lemondva" ? "text-muted" : ""}>
            <td className="px-3 py-2 font-medium whitespace-nowrap">
              <Link href={`/admin/rendelesek/${o.id}`} className="text-forest-800 hover:underline">
                <PendingText>{o.number}</PendingText>
              </Link>
            </td>
            <td className="px-3 py-2">
              {o.lastName} {o.firstName}
              <span className="block text-[12px] text-muted">{o.trainer ? `edző: ${o.trainer}` : "önálló"}</span>
            </td>
            <td className="px-3 py-2 whitespace-nowrap">
              {range(o.firstDate, o.lastDate)}
              <span className="block text-[12px] text-muted">{FULFILMENT_LABEL[o.mode]}</span>
            </td>
            <td className="px-3 py-2 tabular-nums">
              {o.mealCount}
              {o.conflicts > 0 && (
                <span className="ml-2">
                  <Badge tone="bad">{o.conflicts} visszatartott tétel</Badge>
                </span>
              )}
            </td>
            <td className="px-3 py-2 tabular-nums whitespace-nowrap">{huf(o.total)}</td>
            <td className="px-3 py-2">
              <Badge tone={ORDER_STATUS_TONE[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Badge>
            </td>
            <td className="px-3 py-2 text-[12.5px] whitespace-nowrap">{PAYMENT_STATUS_LABEL[o.paymentStatus]}</td>
            <td className="px-3 py-2 text-[12.5px] whitespace-nowrap text-muted">{day(o.placedAt)}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}

/**
 * The rule for a guest cancelling their own order (0026). Off until an admin switches it on with a deadline; the
 * values come from the business (e.g. the terms and conditions), not from the system. Every change is logged.
 */
function GuestCancelRule({ rule }: { rule: GuestCancelSettings }) {
  const when =
    rule.minDaysBefore === 1
      ? "a rendelési napot megelőző nap"
      : rule.minDaysBefore === 0
        ? "a rendelési nap"
        : `${rule.minDaysBefore} nappal a rendelési nap előtt`;
  const summary = rule.enabled
    ? `bekapcsolva – ${when} ${rule.cutoffTime ? `${rule.cutoffTime}-ig` : "végéig"}` +
      `${rule.allowConfirmed ? ", visszaigazolt rendelésnél is" : ""}${rule.allowPaid ? ", kifizetett rendelésnél is (kézi visszatérítés)" : ""}` +
      `${rule.allowPartial ? ", egy-egy nap is" : ", csak a teljes rendelés"}`
    : "kikapcsolva (csak az admin mondhat le)";
  return (
    <details className="mb-5 rounded-[var(--radius-control)] border border-sand-200 bg-white px-4 py-3" data-guest-cancel-rule={rule.enabled ? "be" : "ki"}>
      <summary className="cursor-pointer text-[13.5px] font-medium text-ink">
        Vendég általi lemondás: <span className={rule.enabled ? "text-forest-800" : "text-muted"}>{summary}</span>
      </summary>
      <div className="mt-3 max-w-3xl text-[13.5px] text-ink-soft">
        <p>
          Jóváhagyott szabály (2026-12-26): a vendég a rendelési napot megelőző nap 12:00-ig mondhatja le a rendelését; utána csak admin
          módosíthat; minden lemondás naplózódik; a visszatérítés kézi ügyintézés. A teljes rendelés határideje az első még élő nap
          határideje. Egy-egy nap lemondása (ha engedélyezett) napi határidővel működik; bekapcsolása üzleti döntés, mert a minimális
          rendelési értéket, a kiszállítási díjat és a kedvezményeket érinti. Az árak egyik esetben sem változnak, pénz nem mozdul. A
          határidő után a napokat a rendelés oldalán az admin mondhatja le, indoklással.
        </p>
        {rule.basis && (
          <p className="mt-1 text-[12.5px] text-muted">
            Utolsó módosítás alapja: „{rule.basis}”{rule.updatedBy ? ` · ${rule.updatedBy}` : ""} · {day(rule.updatedAt)}
          </p>
        )}
        <AdminForm op="order.guestCancel" layout="inline" submitLabel="Szabály mentése" variant="secondary" className="mt-3">
          <Check label="Vendég általi lemondás bekapcsolva" name="enabled" defaultChecked={rule.enabled} />
          <Input
            label="Határidő: ennyi nappal a rendelési nap előtt (1 = előző nap)"
            name="minDaysBefore"
            type="number"
            min={0}
            max={60}
            step={1}
            defaultValue={rule.minDaysBefore ?? ""}
            className="w-80"
          />
          <Input label="Időpont (üres = a nap vége)" name="cutoffTime" type="time" defaultValue={rule.cutoffTime ?? ""} className="w-48" />
          <Check label="Visszaigazolt rendelésnél is" name="allowConfirmed" defaultChecked={rule.allowConfirmed} />
          <Check label="Kifizetett rendelésnél is (kézi visszatérítés)" name="allowPaid" defaultChecked={rule.allowPaid} />
          <Check label="Egy-egy nap is lemondható (üzleti döntés)" name="allowPartial" defaultChecked={rule.allowPartial} />
          <Input label="A szabály alapja (kötelező, pl. ÁSZF pont)" name="basis" required maxLength={450} className="w-72" />
        </AdminForm>
      </div>
    </details>
  );
}
