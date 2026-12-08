import type { Metadata } from "next";
import { Badge, PageTitle, Section, Table } from "@/components/admin/fields";
import { liveTrainer } from "@/server/auth/session";
import { listMyTrainerCodes, myCoupons } from "@/server/dal/trainer";
import { day, dec, huf } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Kuponom" };

export default async function TrainerCouponPage() {
  const { db, user } = await liveTrainer();
  const [coupons, codes] = await Promise.all([myCoupons(db, user), listMyTrainerCodes(db, user)]);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageTitle eyebrow="Edzői felület" title="Kuponom és ajánlói kódom" />
      <Section
        title="Kuponjaim"
        description="A kupont az AGORA állítja be. Csak a te vendégeid válthatják be, az ételek árára; a rendszer a rendeléskor ellenőrzi."
      >
        <Table head={["Kód", "Megnevezés", "Kedvezmény", "Érvényes", "Felhasználás", "Állapot"]} empty={coupons.length === 0}>
          {coupons.map((c) => (
            <tr key={c.code}>
              <td className="px-3 py-2 font-mono font-semibold">{c.code}</td>
              <td className="px-3 py-2">{c.label}</td>
              <td className="px-3 py-2 tabular-nums">{c.kind === "szazalek" ? `${dec(c.value * 100)}%` : huf(c.value)}</td>
              <td className="px-3 py-2 whitespace-nowrap">{c.validFrom || c.validTo ? `${day(c.validFrom)} – ${day(c.validTo)}` : "határidő nélkül"}</td>
              <td className="px-3 py-2 tabular-nums">{c.uses} rendelés</td>
              <td className="px-3 py-2">{c.active && (!c.validTo || c.validTo >= today) ? <Badge tone="good">aktív</Badge> : <Badge>nem aktív</Badge>}</td>
            </tr>
          ))}
        </Table>
        {coupons.length === 0 && <p className="mt-3 text-[13.5px] text-muted">Még nincs kuponod. Az AGORA tud neked kupont beállítani.</p>}
      </Section>
      <Section
        title="Ajánlói kódjaim"
        className="mt-6"
        description="Aki ezzel a kóddal regisztrál, a vendéged lesz. A meghívó szövegét a Vendégeim oldalon másolhatod."
      >
        <Table head={["Kód", "Érvényes", "Állapot"]} empty={codes.length === 0}>
          {codes.map((c) => (
            <tr key={c.code}>
              <td className="px-3 py-2 font-mono font-semibold">{c.code}</td>
              <td className="px-3 py-2 whitespace-nowrap">{c.validFrom || c.validTo ? `${day(c.validFrom)} – ${day(c.validTo)}` : "határidő nélkül"}</td>
              <td className="px-3 py-2">{c.active ? <Badge tone="good">aktív</Badge> : <Badge>nem aktív</Badge>}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}
