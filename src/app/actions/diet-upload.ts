"use server";

import { revalidatePath } from "next/cache";
import { liveCustomer } from "@/server/auth/session";
import { addMyDietUploadFile, startMyDietUpload, submitMyDietUpload, withdrawMyDietUpload } from "@/server/dal/diet-uploads";
import { UPLOAD_MAX_BYTES } from "@/lib/upload-types";

/*
 * The guest's diet upload (0028), in three steps so that no request is larger than one file (at most 4 MB – below the
 * hosting's request limit): open the upload, send the files one by one, submit it. The signed-in guest comes from the
 * session cookie; the database checks the owner, the type (by the file's bytes), the size and the limits again.
 * Nothing here makes a diet or approves anything.
 */

export type UploadActionResult<T = undefined> = { ok: true; value: T } | { ok: false; error: string };
const NO_DB = { ok: false as const, error: "Az adatbázis nincs beállítva – az előnézetben a feltöltés nem működik." };

export async function startDietUploadAction(input: {
  trainerName: string;
  trainerEmail: string;
  title: string;
  validFrom: string;
  note: string;
  confirm: boolean;
}): Promise<UploadActionResult<number>> {
  const live = await liveCustomer();
  if (!live) return NO_DB;
  if (input?.confirm !== true) return { ok: false, error: "Erősítsd meg, hogy az étrendet a személyi edződ készítette." };
  const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 2000) : "");
  return startMyDietUpload(live.db, live.user, {
    trainerName: str(input.trainerName),
    trainerEmail: str(input.trainerEmail),
    title: str(input.title),
    validFrom: str(input.validFrom),
    note: str(input.note),
  });
}

export async function addDietUploadFileAction(data: FormData): Promise<UploadActionResult<number>> {
  const live = await liveCustomer();
  if (!live) return NO_DB;
  const uploadId = Number(data.get("uploadId"));
  const file = data.get("file");
  if (!Number.isSafeInteger(uploadId) || uploadId <= 0 || !(file instanceof File)) return { ok: false, error: "Hibás feltöltés." };
  if (file.size > UPLOAD_MAX_BYTES) return { ok: false, error: `A(z) „${file.name}” nagyobb 4 MB-nál.` };
  return addMyDietUploadFile(live.db, live.user, uploadId, file.name, new Uint8Array(await file.arrayBuffer()));
}

export async function submitDietUploadAction(uploadId: number): Promise<UploadActionResult> {
  const live = await liveCustomer();
  if (!live) return NO_DB;
  if (!Number.isSafeInteger(uploadId) || uploadId <= 0) return { ok: false, error: "Hibás feltöltés." };
  const r = await submitMyDietUpload(live.db, live.user, uploadId);
  if (r.ok) revalidatePath("/etrend-feltoltes");
  return r;
}

/** Withdraws a draft (after a failed file) or a submitted upload that nobody has started to review. */
export async function withdrawDietUploadAction(uploadId: number): Promise<UploadActionResult> {
  const live = await liveCustomer();
  if (!live) return NO_DB;
  if (!Number.isSafeInteger(uploadId) || uploadId <= 0) return { ok: false, error: "Hibás feltöltés." };
  const r = await withdrawMyDietUpload(live.db, live.user, uploadId);
  if (r.ok) revalidatePath("/etrend-feltoltes");
  return r;
}
