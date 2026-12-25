import type { Metadata } from "next";
import { FileText } from "lucide-react";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { DietUploadForm } from "@/components/diet/DietUploadForm";
import { uploadedDiets } from "@/data/customer";
import { formatDateLong, formatDateRange } from "@/lib/format";
import { liveGuest } from "@/server/auth/session";
import { listMyDiets } from "@/server/dal/customer";
import { listMyDietUploads, UPLOAD_STATUS_LABEL, type UploadRow } from "@/server/dal/diet-uploads";
import { formatUploadSize } from "@/lib/upload-types";
import { todayIso } from "@/lib/ordering/calendar";
import { WithdrawUpload } from "@/components/diet/WithdrawUpload";

export const metadata: Metadata = { title: "Étrend feltöltése" };

const process = [
  {
    title: "Feltöltés",
    text: "Az edződ által készített étrendet feltöltöd a fiókodba.",
    badge: null,
  },
  {
    title: "Ellenőrzés és feldolgozás",
    text: "Munkatársunk megnézi a dokumentumot, és kézzel rögzíti belőle az ételeket és mennyiségeket – csere és módosítás nélkül. Automatikus (MI-alapú) kiolvasás nincs.",
    badge: null,
  },
  {
    title: "Visszajelzés",
    text: "A feltöltés állapotát itt látod. Ha valami nem egyértelmű vagy olvashatatlan, megírjuk az okát.",
    badge: null,
  },
  {
    title: "Jóváhagyott étrend",
    text: "A feltöltés magától nem lesz étrend: csak a rögzített és jóváhagyott étrend jelenik meg a fiókodban, és csak abból rendelhetsz.",
    badge: null,
  },
];

const statusLabel = {
  jovahagyva: { label: "Jóváhagyva", className: "text-forest-800" },
  lejart: { label: "Lejárt", className: "text-muted" },
  ellenorzes_alatt: { label: "Ellenőrzés alatt", className: "text-brass-ink" },
  feldolgozasra_var: { label: "Feldolgozásra vár", className: "text-brass-ink" },
};

export default async function DietUploadPage() {
  const live = await liveGuest();
  // Live: the customer's own diets (documents are not stored yet, so the validity is shown instead of a file name).
  const diets = live
    ? (await listMyDiets(live.db, live.user)).map((d) => ({
        id: d.id,
        title: d.title,
        detail: formatDateRange(d.validFrom, d.validTo),
        trainer: d.trainer,
        uploadedAt: d.uploadedAt,
        status: d.status,
      }))
    : uploadedDiets.map((d) => ({ ...d, detail: d.fileName }));
  const uploads: UploadRow[] = live ? await listMyDietUploads(live.db, live.user) : [];

  return (
    <Screen>
      <ScreenHeader
        back={{ href: "/profil", label: "Fiók" }}
        title="Étrend feltöltése"
        description="Töltsd fel a személyi edződ által összeállított étrendet. Az étkezéseidet pontosan az abban szereplő ételekből és mennyiségekből készítjük el."
      />

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-12 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="rounded-[var(--radius-photo)] bg-white p-5 shadow-[0_1px_2px_rgb(16_22_20/0.04),0_12px_32px_-20px_rgb(16_22_20/0.16)] sm:p-8">
          <DietUploadForm />
        </div>

        <aside className="flex flex-col gap-10">
          <p className="type-body leading-relaxed text-ink-soft">
            <span className="font-semibold text-forest-800">Nem cserélünk, nem módosítunk.</span> Az előírt ételeket és
            mennyiségeket soha nem helyettesítjük és nem írjuk át. Ha valami nem egyértelmű, veled vagy az edződdel
            egyeztetünk.
          </p>

          <section>
            <h2 className="type-title text-ink">Mi történik a feltöltés után?</h2>
            <ol className="mt-5 flex flex-col">
              {process.map((step, i) => (
                <li key={step.title} className="relative flex gap-4 pb-6 last:pb-0">
                  {i < process.length - 1 && (
                    <span aria-hidden className="absolute bottom-1 left-[13px] top-8 w-px bg-sand-300" />
                  )}
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-forest-50 text-xs font-bold text-forest-800 tabular">
                    {i + 1}
                  </span>
                  <div>
                    <p className="type-body font-medium text-ink">
                      {step.title}
                      {step.badge && <span className="ml-2 type-small font-medium text-brass-ink">{step.badge}</span>}
                    </p>
                    <p className="mt-1 type-small leading-relaxed text-muted">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {live && (
            <section data-my-uploads>
              <h2 className="type-title text-ink">Feltöltéseim</h2>
              {uploads.length === 0 && <p className="type-body mt-2 text-muted">Még nem töltöttél fel étrendet.</p>}
              <ul className="mt-2">
                {uploads.map((up) => (
                  <li key={up.id} data-upload={up.id} data-upload-status={up.status} className="border-b border-sand-200 py-3.5 last:border-0">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="type-body font-medium text-ink">{up.title ?? `${up.trainerName} étrendje`}</p>
                      <span className={`shrink-0 type-small font-medium ${up.status === "elutasitva" ? "text-danger" : up.status === "rogzitve" ? "text-forest-800" : up.status === "visszavonva" ? "text-muted" : "text-brass-ink"}`}>
                        {UPLOAD_STATUS_LABEL[up.status]}
                      </span>
                    </div>
                    <p className="type-small text-muted">
                      {up.trainerName} · {formatDateLong(todayIso((up.submittedAt ?? up.createdAt).getTime()))}
                    </p>
                    <ul className="mt-1">
                      {up.files.map((f) => (
                        <li key={f.id} className="truncate type-small">
                          <a href={`/etrend-feltoltes/fajl/${f.id}`} className="text-forest-800 underline-offset-2 hover:underline" download>
                            {f.fileName}
                          </a>{" "}
                          <span className="text-muted">({formatUploadSize(f.size)})</span>
                        </li>
                      ))}
                    </ul>
                    {up.reviewNote && (up.status === "elutasitva" || up.status === "rogzitve") && (
                      <p className="mt-1 type-small text-ink-soft" data-upload-note>
                        {up.reviewNote}
                      </p>
                    )}
                    {up.status === "feltoltve" && (
                      <div className="mt-1.5">
                        <WithdrawUpload id={up.id} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h2 className="type-title text-ink">Korábbi étrendjeid</h2>
            {diets.length === 0 && <p className="type-body mt-2 text-muted">Még nincs étrended.</p>}
            <ul className="mt-2">
              {diets.map((diet) => (
                <li key={diet.id} className="flex items-start gap-3 border-b border-sand-200 py-3.5 last:border-0">
                  <FileText className="mt-0.5 size-[18px] shrink-0 text-forest-800" strokeWidth={1.5} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="type-body font-medium text-ink">{diet.title}</p>
                      <span className={`shrink-0 type-small font-medium ${statusLabel[diet.status].className}`}>
                        {statusLabel[diet.status].label}
                      </span>
                    </div>
                    <p className="truncate type-small text-muted">{diet.detail}</p>
                    <p className="type-small text-muted">
                      {diet.trainer} · {formatDateLong(diet.uploadedAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </Screen>
  );
}
