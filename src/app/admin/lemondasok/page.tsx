import Link from "next/link";
import type { Metadata } from "next";
import { Badge, PageTitle, Table } from "@/components/admin/fields";
import { liveAdmin } from "@/server/auth/session";
import { getGuestCancelSettings, listCancellations } from "@/server/dal/admin-orders";
import { day, huf } from "@/lib/admin-labels";
import { ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL } from "@/lib/order-labels";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Lemondások" };

const when = new Intl.DateTimeFormat("hu-HU", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Budapest" });
const ROLE = { admin: "admin", system: "rendszer", ugyfel: "vendég" } as Record<string, string>;

/**
 * Every cancellation (0031): who cancelled what (the whole order or one day), when, why, for how much, and whether a
 * manual refund is due. Refunds are recorded on the order's page; no money moves through the platform.
 */
export default async function CancellationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { db, user } = await liveAdmin();
  const sp = await searchParams;
  const by = sp.ki === "vendeg" || sp.ki === "admin" ? sp.ki : null;
  const refundDue = sp.visszaterites === "1";
  const [rows, rule] = await Promise.all([listCancellations(db, user, { by, refundDue }), getGuestCancelSettings(db, user)]);
  const chip = (key: string, label: string, href: string, active: boolean) => (
    <Link
      key={key}
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "press inline-flex h-8 items-center rounded-full border px-3 text-[12.5px] font-medium whitespace-nowrap",
        active ? "border-forest-800 bg-forest-800 text-cream" : "border-sand-200 bg-white text-ink-soft hover:border-forest-800/40",
      )}
    >
      {label}
    </Link>
  );
  const ruleText = rule.enabled
    ? `${rule.minDaysBefore === 1 ? "a rendelési napot megelőző nap" : `${rule.minDaysBefore} nappal a rendelési nap előtt`} ${rule.cutoffTime ? `${rule.cutoffTime}-ig` : "végéig"}${rule.allowPartial ? ", napokra is" : ", a teljes rendelésre"}`
    : "kikapcsolva";

  return (
    <>
      <PageTitle eyebrow="Rendelések" title="Lemondások">
        <p className="mt-1 max-w-3xl text-[13.5px] text-ink-soft">
          Minden lemondás, a vendégé és az adminé is: a teljes rendelés vagy egy nap, okkal és értékkel. A vendég saját lemondása:{" "}
          <span className="font-medium text-ink" data-cancel-rule-summary>
            {ruleText}
          </span>{" "}
          (<Link href="/admin/rendelesek" className="text-forest-800 hover:underline">szabály módosítása</Link>). A visszatérítés kézi
          ügyintézés: a rendelés oldalán rögzítsd, ha előkészítetted vagy teljesítetted. Pénz a rendszerből nem mozdul.
        </p>
      </PageTitle>
      <nav aria-label="Szűrés" className="mb-4 flex flex-wrap gap-2" data-cancel-filter>
        {chip("all", "Mind", "/admin/lemondasok", !by && !refundDue)}
        {chip("vendeg", "Vendég mondta le", "/admin/lemondasok?ki=vendeg", by === "vendeg")}
        {chip("admin", "Admin mondta le", "/admin/lemondasok?ki=admin", by === "admin")}
        {chip("due", "Visszatérítési teendő", "/admin/lemondasok?visszaterites=1", refundDue)}
      </nav>
      <Table
        label="Lemondások"
        empty={rows.length === 0}
        head={["Időpont", "Rendelés", "Mit", "Ki", "Ok", "Érték", "Fizetés", "Visszatérítés"]}
      >
        {rows.map((r) => {
          const paid = r.payment === "fizetve";
          return (
            <tr key={r.id} className="border-b border-sand-200/70 last:border-0 align-top" data-cancellation={r.scope} data-cancellation-by={r.byRole}>
              <td className="px-3 py-2.5 whitespace-nowrap">{when.format(new Date(r.at))}</td>
              <td className="px-3 py-2.5">
                <Link href={`/admin/rendelesek/${r.orderId}`} className="font-medium text-forest-800 hover:underline">
                  {r.orderNumber}
                </Link>
                <span className="block text-[12px] text-muted">
                  {r.guest} · {ORDER_STATUS_LABEL[r.orderStatus as keyof typeof ORDER_STATUS_LABEL] ?? r.orderStatus}
                </span>
              </td>
              <td className="px-3 py-2.5 whitespace-nowrap">{r.scope === "nap" && r.day ? `${day(r.day)} (nap)` : "Teljes rendelés"}</td>
              <td className="px-3 py-2.5 whitespace-nowrap">
                {ROLE[r.byRole] ?? r.byRole}
                {r.by && <span className="block text-[12px] text-muted">{r.by}</span>}
              </td>
              <td className="px-3 py-2.5 text-ink-soft">{r.reason || <span className="text-muted">–</span>}</td>
              <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                {huf(r.itemValue)}
                <span className="block text-[12px] text-muted">{r.itemCount} tétel</span>
              </td>
              <td className="px-3 py-2.5 whitespace-nowrap">
                {PAYMENT_STATUS_LABEL[r.payment as keyof typeof PAYMENT_STATUS_LABEL] ?? r.payment}
                {r.paymentStatus !== r.payment && (
                  <span className="block text-[12px] text-muted">most: {PAYMENT_STATUS_LABEL[r.paymentStatus as keyof typeof PAYMENT_STATUS_LABEL] ?? r.paymentStatus}</span>
                )}
              </td>
              <td className="px-3 py-2.5 whitespace-nowrap" data-cancellation-refund={paid ? (r.refundDone > 0 ? "teljesitve" : r.refundPrepared > 0 ? "elokeszitve" : "teendo") : "nincs"}>
                {!paid ? (
                  <span className="text-muted">nem kell</span>
                ) : r.refundDone > 0 ? (
                  <Badge tone="good">teljesítve: {huf(r.refundDone)}</Badge>
                ) : r.refundPrepared > 0 ? (
                  <Badge tone="warn">előkészítve: {huf(r.refundPrepared)}</Badge>
                ) : (
                  <Badge tone="bad">teendő</Badge>
                )}
              </td>
            </tr>
          );
        })}
      </Table>
    </>
  );
}
