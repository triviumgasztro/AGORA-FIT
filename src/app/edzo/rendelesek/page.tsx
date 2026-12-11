import Link from "next/link";
import type { Metadata } from "next";
import { PageTitle, Table } from "@/components/admin/fields";
import { liveTrainer } from "@/server/auth/session";
import { listMyGuestOrders } from "@/server/dal/trainer";
import { ORDER_STATUS_LABEL, day, huf } from "@/lib/admin-labels";
import { PendingText } from "@/components/ui/LinkPending";

export const metadata: Metadata = { title: "Rendelések" };

export default async function TrainerOrdersPage() {
  const { db, user } = await liveTrainer();
  const orders = await listMyGuestOrders(db, user);
  return (
    <>
      <PageTitle eyebrow="Vendégeim" title="Rendelések" />
      <p className="mb-4 text-[13.5px] text-muted">
        A vendégeid rendelései, csak olvasásra. Szállítási címet és fizetési adatot itt nem látsz. A rendelés leadása az adatbázisba a következő részszakaszban (4d) indul;
        addig ez a lista üres maradhat.
      </p>
      <Table head={["Vendég", "Szám", "Időszak", "Étkezés", "Összeg", "Kupon", "Állapot"]} empty={orders.length === 0}>
        {orders.map((o) => (
          <tr key={o.id}>
            <td className="px-3 py-2">
              <Link href={`/edzo/vendegek/${o.customerId}`} className="font-medium text-forest-800 hover:underline">
                <PendingText>
                  {o.lastName} {o.firstName}
                </PendingText>
              </Link>
            </td>
            <td className="px-3 py-2">{o.number}</td>
            <td className="px-3 py-2 whitespace-nowrap">
              {day(o.firstDate)} – {day(o.lastDate)}
            </td>
            <td className="px-3 py-2 tabular-nums">{o.mealCount}</td>
            <td className="px-3 py-2 tabular-nums">{huf(o.total)}</td>
            <td className="px-3 py-2">{o.couponRuleId ? "igen" : "–"}</td>
            <td className="px-3 py-2">{ORDER_STATUS_LABEL[o.status]}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}
