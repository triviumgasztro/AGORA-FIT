import Link from "next/link";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Badge, PageTitle, Section, Table } from "@/components/admin/fields";
import { CopyText } from "@/components/edzo/CopyText";
import { liveTrainer } from "@/server/auth/session";
import { trainerHome } from "@/server/dal/trainer";
import { day } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Vendégeim" };

/** The address of this site as the trainer opened it, for the invitation link. */
async function siteOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export default async function TrainerHomePage() {
  const { db, user } = await liveTrainer();
  const today = new Date().toISOString().slice(0, 10);
  const home = await trainerHome(db, user, today);
  const origin = await siteOrigin();
  const code = home.codes[0];

  return (
    <>
      <PageTitle eyebrow={home.me.title || "Személyi edző"} title="Vendégeim" />
      <Table head={["Vendég", "Elérhetőség", "Allergia", "Közzétett étrend", "Piszkozat", "Rendelés"]} empty={home.guests.length === 0}>
        {home.guests.map((g) => (
          <tr key={g.customerId}>
            <td className="px-3 py-2">
              <Link href={`/edzo/vendegek/${g.customerId}`} className="font-medium text-forest-800 hover:underline">
                {g.name}
              </Link>
              {g.linkedAt && <span className="block text-[12px] text-muted">vendéged {day(g.linkedAt)} óta</span>}
            </td>
            <td className="px-3 py-2">
              {g.email}
              {g.phone && <span className="block text-[12px] text-muted">{g.phone}</span>}
            </td>
            <td className="px-3 py-2">
              {g.severe ? <Badge tone="bad">súlyos allergia</Badge> : g.allergyCount > 0 ? <Badge tone="warn">{g.allergyCount} megadva</Badge> : <span className="text-muted">nincs megadva</span>}
            </td>
            <td className="px-3 py-2">
              {g.published ? (
                <>
                  {g.published.title}
                  <span className="block text-[12px] text-muted">{day(g.published.validTo)}-ig</span>
                </>
              ) : (
                <span className="text-muted">nincs</span>
              )}
            </td>
            <td className="px-3 py-2 tabular-nums">{g.drafts || "–"}</td>
            <td className="px-3 py-2 tabular-nums">{g.orderCount}</td>
          </tr>
        ))}
      </Table>
      {home.guests.length === 0 && (
        <p className="mt-3 text-[13.5px] text-muted">Még nincs hozzád rendelt vendég. Küldd el a meghívót, vagy kérd az AGORA-t, hogy rendelje hozzád a vendégedet.</p>
      )}

      <Section
        title="Meghívó"
        className="mt-6"
        description="Küldd el a vendégednek. Aki az edzői kódoddal regisztrál, automatikusan a vendéged lesz; az allergiáit és az étkezési korlátozásait a regisztráció után adja meg."
      >
        {code ? (
          <CopyText
            label="Meghívó másolása"
            text={`Szia! Az étrendedet az AGORA FIT-ben állítom össze. Regisztrálj itt: ${origin}/regisztracio?kod=${encodeURIComponent(code)} – a regisztrációnál add meg az edzői kódomat: ${code}`}
          />
        ) : (
          <p className="text-[13.5px] text-muted">Még nincs aktív ajánlói kódod. Kérd az AGORA-tól; addig az AGORA az adminfelületen rendelheti hozzád a vendégeidet.</p>
        )}
      </Section>
    </>
  );
}
