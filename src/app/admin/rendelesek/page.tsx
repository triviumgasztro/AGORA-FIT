import Link from "next/link";
import type { Metadata } from "next";
import { Badge, Input, PageTitle, Select, Table } from "@/components/admin/fields";
import { buttonStyle } from "@/components/admin/button-style";
import { liveAdmin } from "@/server/auth/session";
import { listOrders, ORDER_STATUSES, parseOrderFilter } from "@/server/dal/admin-orders";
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
  const { rows, counts } = await listOrders(db, user, filter);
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
