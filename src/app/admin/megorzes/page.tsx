import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Select, Table } from "@/components/admin/fields";
import { Notice } from "@/components/ui/Notice";
import { liveAdmin } from "@/server/auth/session";
import {
  getRetention,
  lastRetentionDryRun,
  RETENTION_ACTION_LABEL,
  RETENTION_BASIS,
  RETENTION_LABEL,
  RETENTION_STATUS_LABEL,
  type RetentionKind,
} from "@/server/dal/admin-retention";

export const metadata: Metadata = { title: "Adatmegőrzés" };

const day = new Intl.DateTimeFormat("hu-HU", { dateStyle: "medium", timeZone: "Europe/Budapest" });
const when = new Intl.DateTimeFormat("hu-HU", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Budapest" });
const n = (v: number) => v.toLocaleString("hu-HU");

/**
 * Retention (0022, 0029): the rule of each data category – period, what would happen to older rows, the basis – as a
 * draft, then approved; and a logged dry run. Nothing is deleted here or anywhere: the periods are a legal decision
 * for AGORA, and a deleting job would be a separate, approved change.
 */
export default async function RetentionPage() {
  const { db, user } = await liveAdmin();
  const [rows, dry] = await Promise.all([getRetention(db, user), lastRetentionDryRun(db, user)]);
  const approved = rows.filter((r) => r.status === "jovahagyva").length;
  return (
    <>
      <PageTitle eyebrow="Adatvédelem" title="Adatmegőrzés">
        <p className="mt-1 max-w-3xl text-[13.5px] text-ink-soft">
          Adatkörönként rögzíthető, meddig őrizzük az adatot, mi történne a régebbiekkel (törlés vagy anonimizálás), és mi a döntés
          alapja. A rögzített szabály tervezet; külön jóvá kell hagyni. A megőrzési időket az AGORA adatkezelési tájékoztatója és jogi
          tanácsadója alapján kell meghatározni.
        </p>
      </PageTitle>
      <Notice tone="rule" title="Automatikus törlés: nincs" className="mb-5 max-w-3xl">
        <span data-retention-autodelete="ki">
          A rendszer semmit nem töröl és nem anonimizál – jóváhagyott szabály alapján sem. Törlő futtatás csak a jogi megőrzési idők
          meghatározása után, külön fejlesztéssel, teszteléssel és jóváhagyással vezethető be. A rendelések számviteli adataira külön
          (számviteli) megőrzési kötelezettség vonatkozhat.
        </span>
      </Notice>

      <div className="mb-5 flex max-w-3xl flex-wrap items-end gap-x-6 gap-y-2" data-retention-dryrun>
        <AdminForm op="retention.dryRun" submitLabel="Próbafuttatás (törlés nélkül)" variant="secondary" layout="inline" />
        <p className="text-[12.5px] text-muted">
          {dry ? (
            <>
              Utolsó próbafuttatás: {when.format(new Date(dry.at))} · {dry.by ?? "–"}
            </>
          ) : (
            "Még nem volt próbafuttatás."
          )}{" "}
          · Jóváhagyott szabály: {approved} / {rows.length}
        </p>
      </div>

      <Table head={["Adatkör", "Bejegyzés", "Legrégebbi", "Szabály", "Ennél régebbi", "Döntés"]} label="Megőrzési szabályok">
        {rows.map((r) => (
          <tr key={r.kind} data-retention={r.kind} data-retention-status={r.status} className="align-top">
            <td className="px-3 py-2">
              <span className="font-medium">{RETENTION_LABEL[r.kind]}</span>
              <span className="block text-[12px] text-muted">számítás alapja: {RETENTION_BASIS[r.kind as RetentionKind]}</span>
            </td>
            <td className="px-3 py-2 tabular-nums">{n(r.total)}</td>
            <td className="px-3 py-2 whitespace-nowrap">{r.oldest ? day.format(new Date(r.oldest)) : "–"}</td>
            <td className="px-3 py-2">
              {r.months === null ? (
                <span className="text-muted">{RETENTION_STATUS_LABEL.nincs_dontes}</span>
              ) : (
                <>
                  {r.months} hónap, utána {r.action ? RETENTION_ACTION_LABEL[r.action] : <span className="text-muted">(művelet nincs megadva)</span>}
                  <span className="mt-1 block">
                    <Badge tone={r.status === "jovahagyva" ? "good" : "warn"}>{RETENTION_STATUS_LABEL[r.status]}</Badge>
                  </span>
                </>
              )}
            </td>
            <td className="px-3 py-2 tabular-nums" data-retention-older>
              {r.older === null ? "–" : n(r.older)}
            </td>
            <td className="px-3 py-2 text-[12.5px] text-ink-soft">
              {r.decidedAt ? (
                <>
                  Rögzítette: {r.decidedBy ?? "–"}, {when.format(new Date(r.decidedAt))}
                  {r.note && <span className="block">„{r.note}”</span>}
                  {r.approvedAt && (
                    <span className="block">
                      Jóváhagyta: {r.approvedBy ?? "–"}, {when.format(new Date(r.approvedAt))}
                    </span>
                  )}
                </>
              ) : (
                "–"
              )}
              {r.status === "tervezet" && (
                <AdminForm
                  op="retention.approve"
                  hidden={{ kind: r.kind }}
                  layout="inline"
                  submitLabel="Jóváhagyás"
                  confirm={`Jóváhagyod: ${RETENTION_LABEL[r.kind]} – ${r.months} hónap? A jóváhagyás nyilvántartás; automatikus törlést nem indít.`}
                  className="mt-2"
                />
              )}
              <AdminForm op="retention.set" hidden={{ kind: r.kind }} layout="inline" submitLabel="Rögzítés tervezetként" variant="secondary" className="mt-2">
                <Input label="Hónap (üres = nincs döntés)" name="months" type="number" min={1} max={240} step={1} defaultValue={r.months ?? ""} className="w-28" />
                <Select
                  label="Utána"
                  name="action"
                  defaultValue={r.action ?? ""}
                  options={[
                    { value: "", label: "– nincs eldöntve –" },
                    { value: "torles", label: RETENTION_ACTION_LABEL.torles },
                    { value: "anonimizalas", label: RETENTION_ACTION_LABEL.anonimizalas },
                  ]}
                  className="w-48"
                />
                <Input label="A döntés alapja (kötelező)" name="note" required maxLength={450} className="w-60" />
              </AdminForm>
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}
