import Link from "next/link";
import { siteOrigin } from "@/server/site";
import type { Metadata } from "next";
import { Badge, Input, PageTitle, Section, Table } from "@/components/admin/fields";
import { CopyText } from "@/components/edzo/CopyText";
import { TrainerForm } from "@/components/edzo/TrainerForm";
import { liveTrainer } from "@/server/auth/session";
import { trainerHome } from "@/server/dal/trainer";
import { day } from "@/lib/admin-labels";
import { PendingText } from "@/components/ui/LinkPending";

export const metadata: Metadata = { title: "Vendégeim" };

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
                <PendingText>{g.name}</PendingText>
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
        {code && (
          <div className="mt-4 border-t border-sand-200 pt-4" data-invite-email>
            <p className="mb-2 text-[13px] text-muted">
              Vagy küldd el e-mailben: az AGORA FIT küldi a meghívót a kódoddal (naponta legfeljebb 20). Preview módban valódi levél nem megy ki.
            </p>
            <TrainerForm op="invite.send" layout="inline" submitLabel="Meghívó küldése" resetOnSuccess>
              <Input label="A vendég e-mail-címe" name="email" type="email" required className="w-64" />
            </TrainerForm>
          </div>
        )}
      </Section>
    </>
  );
}
