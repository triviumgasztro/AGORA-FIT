import { Screen } from "@/components/app/Screen";
import type { Metadata } from "next";
import { FileText } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Notice } from "@/components/ui/Notice";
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
  jovahagyva: { label: "Jóváhagyva", tone: "forest" as const },
  lejart: { label: "Lejárt", tone: "outline" as const },
};

export default function DietUploadPage() {
  return (
    <Screen className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Étrend"
        title="Étrend feltöltése"
        description="Töltsd fel a személyi edződ által összeállított étrendet. Az étkezéseidet pontosan az abban szereplő ételekből és mennyiségekből készítjük el."
      />

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="p-5 sm:p-8">
          <DietUploadForm />
        </Card>

        <aside className="flex flex-col gap-5">
          <Notice tone="rule" title="Nem cserélünk, nem módosítunk">
            Az előírt ételeket és mennyiségeket soha nem helyettesítjük és nem írjuk át. Ha valami nem egyértelmű,
            veled vagy az edződdel egyeztetünk.
          </Notice>

          <Card className="p-6">
            <p className="eyebrow text-muted">Mi történik a feltöltés után?</p>
            <ol className="mt-5 flex flex-col">
              {process.map((step, i) => (
                <li key={step.title} className="relative flex gap-4 pb-6 last:pb-0">
                  {i < process.length - 1 && (
                    <span aria-hidden className="absolute left-[13px] top-8 bottom-1 w-px bg-sand-300" />
                  )}
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-forest-800/30 bg-paper text-xs font-bold text-forest-800 tabular">
                    {i + 1}
                  </span>
                  <div>
                    <p className="flex flex-wrap items-center gap-2 text-[14.5px] font-semibold text-ink">
                      {step.title}
                      {step.badge && <Badge tone="brass">{step.badge}</Badge>}
                    </p>
                    <p className="mt-1 text-[13px] leading-relaxed text-muted">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>

          <Card className="p-6">
            <p className="eyebrow text-muted">Korábbi étrendjeid</p>
            <ul className="mt-4 divide-y divide-sand-200">
              {uploadedDiets.map((diet) => (
                <li key={diet.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <FileText className="mt-0.5 size-4.5 shrink-0 text-forest-800" strokeWidth={1.5} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                      <p className="text-sm font-semibold text-ink">{diet.title}</p>
                      <Badge tone={statusLabel[diet.status].tone}>{statusLabel[diet.status].label}</Badge>
                    </div>
                    <p className="truncate text-[12.5px] text-muted">{diet.fileName}</p>
                    <p className="text-[12.5px] text-muted">
                      {diet.trainer} · {formatDateLong(diet.uploadedAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </aside>
      </div>
    </Screen>
  );
}
