"use client";

import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FileText, ImageIcon, UploadCloud, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Checkbox, TextArea, TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { cn } from "@/lib/cn";
import { extensionType, formatUploadSize, UPLOAD_ACCEPT, UPLOAD_MAX_BYTES, UPLOAD_MAX_FILES } from "@/lib/upload-types";
import { addDietUploadFileAction, startDietUploadAction, submitDietUploadAction, withdrawDietUploadAction } from "@/app/actions/diet-upload";

/*
 * The guest's diet upload (0028). The browser only warns early (by the extension and the size); the server decides by
 * the file's own bytes, and the database checks them again. The upload is sent in steps – open, each file, submit – so
 * that no request carries more than one file. If a file is refused, the half-done upload is withdrawn and nothing is
 * submitted. A submitted upload is never a diet by itself: a member of staff reviews it.
 */

const MAX_SIZE = UPLOAD_MAX_BYTES;
const MAX_FILES = UPLOAD_MAX_FILES;
const formatSize = formatUploadSize;

interface SelectedFile {
  id: string;
  file: File;
  error?: string;
}

function validate(file: File): string | undefined {
  if (!extensionType(file.name)) return "Nem támogatott fájltípus.";
  if (file.size === 0) return "A fájl üres.";
  if (file.size > MAX_SIZE) return "A fájl nagyobb 4 MB-nál.";
  return undefined;
}

type Outcome = { tone: "success"; text: string } | { tone: "error"; text: string } | null;

export function DietUploadForm() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const router = useRouter();

  function addFiles(list: FileList | null) {
    if (!list) return;
    // Copy now: the FileList is live and is emptied when the input is reset.
    const picked = Array.from(list);
    setOutcome(null);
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
    if (Object.keys(next).length > 0) return;
    const form = event.currentTarget;
    void send(form, d);
  }

  async function send(form: HTMLFormElement, d: FormData) {
    const text = (k: string) => String(d.get(k) ?? "");
    setOutcome(null);
    setBusy("Feltöltés indítása…");
    try {
      const started = await startDietUploadAction({
        trainerName: text("trainerName"),
        trainerEmail: text("trainerEmail"),
        title: text("title"),
        validFrom: text("validFrom"),
        note: text("note"),
        confirm: Boolean(d.get("confirm")),
      });
      if (!started.ok) return setOutcome({ tone: "error", text: started.error });
      const ready = files.filter((f) => !f.error);
      for (const [i, { file }] of ready.entries()) {
        setBusy(`Fájlok küldése: ${i + 1} / ${ready.length}`);
        const one = new FormData();
        one.set("uploadId", String(started.value));
        one.set("file", file);
        const added = await addDietUploadFileAction(one);
        if (!added.ok) {
          await withdrawDietUploadAction(started.value);
          return setOutcome({ tone: "error", text: `${added.error} A feltöltést nem küldtük be; javítsd, és próbáld újra.` });
        }
      }
      setBusy("Beküldés…");
      const done = await submitDietUploadAction(started.value);
      if (!done.ok) return setOutcome({ tone: "error", text: done.error });
      form.reset();
      setFiles([]);
      setOutcome({
        tone: "success",
        text: "Beküldted. Munkatársunk ellenőrzi; automatikusan nem lesz belőle étrend. Az állapotát lent, a Feltöltéseim között látod.",
      });
      router.refresh();
    } catch {
      setOutcome({ tone: "error", text: "A feltöltés megszakadt (hálózati hiba vagy túl nagy fájl). Próbáld újra." });
    } finally {
      setBusy(null);
    }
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
          <span className="flex size-14 items-center justify-center rounded-lg bg-forest-800 text-cream">
            <UploadCloud className="size-6" strokeWidth={1.5} aria-hidden />
          </span>
          <p className="mt-5 text-[17px] font-semibold text-ink">Húzd ide az étrended fájljait</p>
          <p className="mt-1.5 max-w-sm type-small text-muted">
            PDF, Word (DOCX) vagy fotó (JPG, PNG, HEIC) · fájlonként legfeljebb 4 MB, összesen {MAX_FILES} fájl
          </p>
          <Button variant="secondary" size="sm" className="mt-5" onClick={() => inputRef.current?.click()}>
            Fájlok kiválasztása
          </Button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={UPLOAD_ACCEPT}
            className="sr-only"
            aria-label="Étrend fájlok kiválasztása"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
        {errors.files && <p className="mt-2 type-small text-danger">{errors.files}</p>}

        {files.length > 0 && (
          <ul className="mt-4 flex flex-col gap-2">
            {files.map(({ id, file, error }) => {
              const isImage = file.type.startsWith("image/");
              return (
                <li
                  key={id}
                  className={cn(
                    "flex items-center gap-3 rounded-md border bg-white px-4 py-3",
                    error ? "border-danger/40" : "border-sand-200",
                  )}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sand-100 text-forest-800">
                    {isImage ? <ImageIcon className="size-4" aria-hidden /> : <FileText className="size-4" aria-hidden />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate type-body font-semibold text-ink">{file.name}</p>
                    <p className={cn("type-small", error ? "text-danger" : "text-muted")}>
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
        {errors.confirm && <p className="ml-7.5 mt-1 type-small text-danger">{errors.confirm}</p>}
      </div>

      <div className="flex flex-col gap-4 border-t border-sand-200 pt-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="type-small text-muted">Az étrend egészségügyi adatnak minősül – bizalmasan kezeljük.</p>
        <Button type="submit" size="lg" disabled={busy !== null} data-upload-submit>
          {busy ?? "Étrend beküldése"}
        </Button>
      </div>

      {outcome && (
        <Notice
          tone={outcome.tone === "success" ? "success" : "warning"}
          title={outcome.tone === "success" ? "Az étrendet megkaptuk" : "A feltöltés nem sikerült"}
          className="-mt-1"
        >
          <span data-upload-outcome={outcome.tone}>{outcome.text}</span>
        </Notice>
      )}
    </form>
  );
}
