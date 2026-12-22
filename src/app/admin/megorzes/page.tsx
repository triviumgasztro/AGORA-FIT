import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Input, PageTitle, Table } from "@/components/admin/fields";
import { Notice } from "@/components/ui/Notice";
import { liveAdmin } from "@/server/auth/session";
import { getRetention, RETENTION_LABEL } from "@/server/dal/admin-retention";

export const metadata: Metadata = { title: "Adatmegőrzés" };

const when = new Intl.DateTimeFormat("hu-HU", { dateStyle: "medium", timeZone: "Europe/Budapest" });
const n = (v: number) => v.toLocaleString("hu-HU");

/**
 * Retention (0022): the decided period of each log and what it would affect. Records the decision only – nothing is
 * deleted here; the periods themselves are a legal decision for AGORA.
 */
export default async function RetentionPage() {
  const { db, user } = await liveAdmin();
  const rows = await getRetention(db, user);
  return (
    <>
      <PageTitle eyebrow="Adatvédelem" title="Adatmegőrzés">
        <p className="mt-1 max-w-3xl text-[13.5px] text-ink-soft">
          Itt rögzíthető, meddig őrizzük az egyes naplókat, és látszik, mennyi bejegyzést érintene a döntés. A megőrzési időt az AGORA
          adatkezelési tájékoztatója és jogi tanácsadója alapján kell meghatározni.
        </p>
      </PageTitle>
      <Notice tone="info" title="A rendszer nem töröl adatot" className="mb-5 max-w-3xl">
        A döntés rögzítése csak nyilvántartás és próbaszámítás. Régi bejegyzést a rendszer nem töröl: az automatikus törlés külön
        jóváhagyás és tesztelés után kapcsolható be. A rendelések és számviteli adatok megőrzésére külön (számviteli) szabály vonatkozik.
      </Notice>
      <Table head={["Adatkör", "Bejegyzés", "Legrégebbi", "Megőrzési idő", "Ennél régebbi", "Döntés"]} label="Megőrzési szabályok">
        {rows.map((r) => (
          <tr key={r.kind} data-retention={r.kind} className="align-top">
            <td className="px-3 py-2 font-medium">{RETENTION_LABEL[r.kind]}</td>
            <td className="px-3 py-2 tabular-nums">{n(r.total)}</td>
            <td className="px-3 py-2 whitespace-nowrap">{r.oldest ? when.format(new Date(r.oldest)) : "–"}</td>
            <td className="px-3 py-2">{r.months === null ? <span className="text-muted">nincs döntés – minden megmarad</span> : `${r.months} hónap`}</td>
            <td className="px-3 py-2 tabular-nums" data-retention-older>
              {r.older === null ? "–" : n(r.older)}
            </td>
            <td className="px-3 py-2 text-[12.5px] text-ink-soft">
              {r.decidedAt ? (
                <>
                  {when.format(new Date(r.decidedAt))} · {r.decidedBy ?? "–"}
                  {r.note && <span className="block">„{r.note}”</span>}
                </>
              ) : (
                "–"
              )}
              <AdminForm op="retention.set" hidden={{ kind: r.kind }} layout="inline" submitLabel="Rögzítés" variant="secondary" className="mt-2">
                <Input label="Hónap (üres = nincs döntés)" name="months" type="number" min={1} max={240} step={1} defaultValue={r.months ?? ""} className="w-28" />
                <Input label="A döntés alapja (kötelező)" name="note" required maxLength={450} className="w-60" />
              </AdminForm>
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}
