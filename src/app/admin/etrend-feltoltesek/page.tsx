import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Section, Select } from "@/components/admin/fields";
import { Notice } from "@/components/ui/Notice";
import { liveAdmin } from "@/server/auth/session";
import { listDietUploads, UPLOAD_STATUS_LABEL, type AdminUploadRow } from "@/server/dal/diet-uploads";
import { formatUploadSize, UPLOAD_TYPE_LABEL } from "@/lib/upload-types";

export const metadata: Metadata = { title: "Feltöltött étrendek" };

const when = new Intl.DateTimeFormat("hu-HU", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Budapest" });
const DIET_STATUS: Record<string, string> = { jovahagyva: "jóváhagyva", lejart: "lejárt", ellenorzes_alatt: "ellenőrzés alatt", feldolgozasra_var: "feldolgozásra vár", piszkozat: "piszkozat" };

/**
 * The review queue of the guests' uploaded diets (0028). The admin downloads the files (always as a download, never
 * opened here), then marks the upload as under review, recorded (with a note, optionally linked to the guest's diet)
 * or refused (with the reason the guest sees). Nothing here creates or approves a diet.
 */
export default async function DietUploadsPage() {
  const { db, user } = await liveAdmin();
  const rows = await listDietUploads(db, user);
  const open = rows.filter((r) => r.status === "feltoltve" || r.status === "ellenorzes_alatt");
  const closed = rows.filter((r) => !open.includes(r));
  return (
    <>
      <PageTitle eyebrow="Vendégek" title="Feltöltött étrendek">
        <p className="mt-1 max-w-3xl text-[13.5px] text-ink-soft">
          A vendégek által feltöltött, külső edzőtől kapott étrendek. A feltöltés magától nem lesz étrend, és nem hagy jóvá semmit: a
          fájlt meg kell nézni, az ételeket és mennyiségeket kézzel kell rögzíteni, és az étrend a megszokott jóváhagyáson megy át.
        </p>
      </PageTitle>
      <Notice tone="info" title="Egészségügyi adat lehet" className="mb-6 max-w-3xl">
        A fájlokat csak adminok látják (edző és konyha nem). Letöltés után ne tárold a saját gépeden tovább, mint amíg a feldolgozáshoz
        kell. A fájlt a rendszer nem nyitja meg és nem olvassa ki (MI sem); letöltéskor mindig mentésre kínálja fel.
      </Notice>

      <Section title={`Ellenőrzésre vár (${open.length})`} description="A legrégebben beküldött van legfelül a saját csoportjában.">
        {open.length === 0 && <p className="text-[13.5px] text-muted">Nincs ellenőrzésre váró feltöltés.</p>}
        <div className="space-y-3">
          {open.map((r) => (
            <UploadCard key={r.id} row={r} />
          ))}
        </div>
      </Section>

      <Section title={`Lezárt (${closed.length})`} description="Feldolgozott, elutasított vagy a vendég által visszavont feltöltések.">
        {closed.length === 0 && <p className="text-[13.5px] text-muted">Még nincs lezárt feltöltés.</p>}
        <div className="space-y-3">
          {closed.map((r) => (
            <UploadCard key={r.id} row={r} />
          ))}
        </div>
      </Section>
    </>
  );
}

function UploadCard({ row: r }: { row: AdminUploadRow }) {
  const canReview = r.status === "feltoltve" || r.status === "ellenorzes_alatt";
  return (
    <article data-admin-upload={r.id} data-admin-upload-status={r.status} className="rounded-xl border border-line bg-surface px-4 py-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium text-ink">{r.guest}</span>
        <span className="text-[12.5px] text-muted">{r.email}</span>
        <Badge tone={r.status === "elutasitva" ? "bad" : r.status === "rogzitve" ? "good" : r.status === "visszavonva" ? "neutral" : "warn"}>
          {UPLOAD_STATUS_LABEL[r.status]}
        </Badge>
        <span className="text-[12.5px] text-muted">beküldve: {r.submittedAt ? when.format(r.submittedAt) : "–"}</span>
      </header>
      <dl className="mt-2 grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
        <div>
          <dt className="inline text-muted">Edző: </dt>
          <dd className="inline">
            {r.trainerName}
            {r.trainerEmail && <span className="text-muted"> · {r.trainerEmail}</span>}
          </dd>
        </div>
        <div>
          <dt className="inline text-muted">Étrend: </dt>
          <dd className="inline">
            {r.title ?? "–"}, érvényes ettől: {r.validFrom}
          </dd>
        </div>
        {r.guestNote && (
          <div className="sm:col-span-2">
            <dt className="inline text-muted">A vendég megjegyzése: </dt>
            <dd className="inline">{r.guestNote}</dd>
          </div>
        )}
      </dl>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
        {r.files.map((f) => (
          <li key={f.id}>
            <a href={`/admin/etrend-feltoltesek/fajl/${f.id}`} download data-admin-upload-file={f.id} className="text-forest-800 underline-offset-2 hover:underline">
              {f.fileName}
            </a>{" "}
            <span className="text-muted">
              ({UPLOAD_TYPE_LABEL[f.mime]}, {formatUploadSize(f.size)})
            </span>
          </li>
        ))}
      </ul>
      {r.reviewNote && (
        <p className="mt-2 text-[13px] text-ink-soft">
          Indoklás: {r.reviewNote}
          {r.reviewer && <span className="text-muted"> – {r.reviewer}{r.reviewedAt ? `, ${when.format(r.reviewedAt)}` : ""}</span>}
          {r.dietId && <span className="text-muted"> · kapcsolt étrend: #{r.dietId}</span>}
        </p>
      )}
      {canReview && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          {r.status === "feltoltve" && (
            <AdminForm op="dietUpload.review" hidden={{ id: String(r.id), next: "ellenorzes_alatt" }} submitLabel="Ellenőrzés megkezdése" variant="secondary" layout="inline" />
          )}
          <AdminForm op="dietUpload.review" hidden={{ id: String(r.id), next: "rogzitve" }} submitLabel="Feldolgozva" layout="inline">
            <Input label="Mit rögzítettél? (kötelező, a vendég is látja)" name="note" required maxLength={1000} className="w-80" />
            <Select
              label="Kapcsolt étrend (nem kötelező)"
              name="dietId"
              options={[
                { value: "", label: "– nincs –" },
                ...r.diets.map((d) => ({ value: d.id, label: `#${d.id} ${d.title} (${d.validFrom} – ${d.validTo}, ${DIET_STATUS[d.status] ?? d.status})` })),
              ]}
              className="w-80"
            />
          </AdminForm>
          <AdminForm op="dietUpload.review" hidden={{ id: String(r.id), next: "elutasitva" }} submitLabel="Elutasítás" variant="secondary" layout="inline">
            <Input label="Az elutasítás oka (kötelező, a vendég is látja)" name="note" required maxLength={1000} className="w-80" />
          </AdminForm>
          <p className="text-[12px] text-muted">A „Feldolgozva” nem hagy jóvá étrendet: a kapcsolt étrend állapota nem változik.</p>
        </div>
      )}
    </article>
  );
}
