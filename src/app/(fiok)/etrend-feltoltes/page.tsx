import type { Metadata } from "next";
import { FileText } from "lucide-react";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { DietUploadForm } from "@/components/diet/DietUploadForm";
import { uploadedDiets } from "@/data/customer";
import { formatDateLong } from "@/lib/format";

export const metadata: Metadata = { title: "Étrend feltöltése" };

const process = [
  {
    title: "Feltöltés",
    text: "Az edződ által készített étrendet feltöltöd a fiókodba.",
    badge: null,
  },
  {
    title: "Ételek és mennyiségek kinyerése",
    text: "A dokumentumból kiolvassuk a pontos ételeket és mennyiségeket. Az automatikus (AI-alapú) kinyerés fejlesztés alatt áll.",
    badge: "Fejlesztés alatt",
  },
  {
    title: "Ellenőrzés",
    text: "Munkatársunk összeveti a kinyert adatokat az eredeti dokumentummal – csere és módosítás nélkül.",
    badge: null,
  },
  {
    title: "Jóváhagyás",
    text: "Te is átnézed a feldolgozott étrendet, és jóváhagyás után rendelhetsz belőle.",
    badge: null,
  },
];

const statusLabel = {
  jovahagyva: { label: "Jóváhagyva", className: "text-forest-800" },
  lejart: { label: "Lejárt", className: "text-muted" },
};

export default function DietUploadPage() {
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
          <p className="text-[14px] leading-relaxed text-ink-soft">
            <span className="font-semibold text-forest-800">Nem cserélünk, nem módosítunk.</span> Az előírt ételeket és
            mennyiségeket soha nem helyettesítjük és nem írjuk át. Ha valami nem egyértelmű, veled vagy az edződdel
            egyeztetünk.
          </p>

          <section>
            <h2 className="font-display text-[1.0625rem] font-bold text-ink">Mi történik a feltöltés után?</h2>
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
                    <p className="text-[14.5px] font-medium text-ink">
                      {step.title}
                      {step.badge && <span className="ml-2 text-[12.5px] font-medium text-brass">{step.badge}</span>}
                    </p>
                    <p className="mt-1 text-[13px] leading-relaxed text-muted">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section>
            <h2 className="font-display text-[1.0625rem] font-bold text-ink">Korábbi étrendjeid</h2>
            <ul className="mt-2">
              {uploadedDiets.map((diet) => (
                <li key={diet.id} className="flex items-start gap-3 border-b border-sand-200 py-3.5 last:border-0">
                  <FileText className="mt-0.5 size-[18px] shrink-0 text-forest-800" strokeWidth={1.5} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-[14.5px] font-medium text-ink">{diet.title}</p>
                      <span className={`shrink-0 text-[12.5px] font-medium ${statusLabel[diet.status].className}`}>
                        {statusLabel[diet.status].label}
                      </span>
                    </div>
                    <p className="truncate text-[12.5px] text-muted">{diet.fileName}</p>
                    <p className="text-[12.5px] text-muted">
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
