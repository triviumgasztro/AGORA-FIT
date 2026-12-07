"use client";

import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { FileText, ImageIcon, UploadCloud, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Checkbox, TextArea, TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { cn } from "@/lib/cn";

const ACCEPTED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/heic",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];
const ACCEPT_ATTR = ".pdf,.jpg,.jpeg,.png,.heic,.docx";
const MAX_SIZE = 15 * 1024 * 1024; // 15 MB
const MAX_FILES = 10;

interface SelectedFile {
  id: string;
  file: File;
  error?: string;
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

function validate(file: File): string | undefined {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const typeOk = ACCEPTED_TYPES.includes(file.type) || ["pdf", "jpg", "jpeg", "png", "heic", "docx"].includes(ext);
  if (!typeOk) return "Nem támogatott fájltípus.";
  if (file.size > MAX_SIZE) return "A fájl nagyobb 15 MB-nál.";
  return undefined;
}

export function DietUploadForm() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);

  function addFiles(list: FileList | null) {
    if (!list) return;
    // Copy now: the FileList is live and is emptied when the input is reset.
    const picked = Array.from(list);
    setSubmitted(false);
    setFiles((prev) => {
      const next = [...prev];
      for (const file of picked) {
        if (next.length >= MAX_FILES) break;
        if (next.some((f) => f.file.name === file.name && f.file.size === file.size)) continue;
        next.push({ id: `${file.name}-${file.size}-${file.lastModified}`, file, error: validate(file) });
      }
      return next;
    });
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const d = new FormData(event.currentTarget);
    const next: Record<string, string> = {};
    if (files.filter((f) => !f.error).length === 0) next.files = "Válassz ki legalább egy érvényes fájlt.";
    if (files.some((f) => f.error)) next.files = "Távolítsd el a hibás fájlokat a feltöltés előtt.";
    if (!String(d.get("trainerName") ?? "").trim()) next.trainerName = "Add meg az edződ nevét.";
    if (!d.get("validFrom")) next.validFrom = "Add meg, mikortól érvényes az étrend.";
    if (!d.get("confirm")) next.confirm = "Erősítsd meg, hogy az étrendet a személyi edződ készítette.";
    setErrors(next);
    setSubmitted(Object.keys(next).length === 0);
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
      {/* Drop zone */}
      <div>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={onDrop}
          className={cn(
            "flex flex-col items-center justify-center rounded-[var(--radius-card)] border-2 border-dashed px-6 py-12 text-center transition-colors",
            dragging ? "border-forest-700 bg-forest-50" : "border-sand-300 bg-paper",
            errors.files && "border-danger/60",
          )}
        >
          <span className="flex size-14 items-center justify-center rounded-2xl bg-forest-800 text-cream">
            <UploadCloud className="size-6" strokeWidth={1.5} aria-hidden />
          </span>
          <p className="mt-5 text-[17px] font-semibold text-ink">Húzd ide az étrended fájljait</p>
          <p className="mt-1.5 max-w-sm text-sm text-muted">
            PDF, Word (DOCX) vagy fotó (JPG, PNG, HEIC) · fájlonként legfeljebb 15 MB, összesen {MAX_FILES} fájl
          </p>
          <Button variant="secondary" size="sm" className="mt-5" onClick={() => inputRef.current?.click()}>
            Fájlok kiválasztása
          </Button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPT_ATTR}
            className="sr-only"
            aria-label="Étrend fájlok kiválasztása"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
        {errors.files && <p className="mt-2 text-[13px] text-danger">{errors.files}</p>}

        {files.length > 0 && (
          <ul className="mt-4 flex flex-col gap-2">
            {files.map(({ id, file, error }) => {
              const isImage = file.type.startsWith("image/");
              return (
                <li
                  key={id}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border bg-white px-4 py-3",
                    error ? "border-danger/40" : "border-sand-200",
                  )}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sand-100 text-forest-800">
                    {isImage ? <ImageIcon className="size-4" aria-hidden /> : <FileText className="size-4" aria-hidden />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{file.name}</p>
                    <p className={cn("text-[12.5px]", error ? "text-danger" : "text-muted")}>
                      {error ?? `${formatSize(file.size)} · feltöltésre kész`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((f) => f.id !== id))}
                    className="rounded-full p-1.5 text-muted transition-colors hover:bg-sand-100 hover:text-ink"
                    aria-label={`${file.name} eltávolítása`}
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Diet details */}
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Személyi edző neve" name="trainerName" placeholder="pl. Szabó Dániel" error={errors.trainerName} />
        <TextField label="Edző e-mail-címe (nem kötelező)" name="trainerEmail" type="email" placeholder="edzo@example.hu" hint="Kérdés esetén vele egyeztetünk." />
        <TextField label="Étrend megnevezése (nem kötelező)" name="title" placeholder="pl. Szálkásító étrend – 3. fázis" />
        <TextField label="Érvényesség kezdete" name="validFrom" type="date" error={errors.validFrom} />
      </div>
      <TextArea
        label="Megjegyzés a konyhának (nem kötelező)"
        name="note"
        placeholder="pl. Laktózérzékeny vagyok – az edzőm ennek megfelelően állította össze az étrendet."
        hint="Allergiát, intoleranciát itt is jelezz. Az étrend tartalmát ettől függetlenül nem módosítjuk."
      />

      <div>
        <Checkbox
          name="confirm"
          label="Megerősítem, hogy az étrendet a személyi edzőm állította össze, és az AGORA FIT ennek megfelelően, módosítás nélkül készítse el az étkezéseimet."
        />
        {errors.confirm && <p className="ml-7.5 mt-1 text-[13px] text-danger">{errors.confirm}</p>}
      </div>

      <div className="flex flex-col gap-4 border-t border-sand-200 pt-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[13px] text-muted">Az étrend egészségügyi adatnak minősül – bizalmasan kezeljük.</p>
        <Button type="submit" size="lg">
          Étrend beküldése
        </Button>
      </div>

      {submitted && (
        <Notice tone="warning" title="A feltöltés még nincs bekötve" className="-mt-1">
          Az űrlap rendben van, de a fájlok tárolása és feldolgozása a szerveroldal elkészültével lesz elérhető. A
          kiválasztott fájlok nem hagyták el az eszközödet.
        </Notice>
      )}
    </form>
  );
}
