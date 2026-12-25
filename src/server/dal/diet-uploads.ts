import { asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { withContext, type Tx } from "@/server/db/context";
import * as t from "@/server/db/schema";
import { contextOf, type AuthUser } from "@/server/auth/core";
import { detectUploadType, safeFileName, UPLOAD_MAX_BYTES, type UploadMime } from "@/lib/upload-types";
import { assertRole } from "./access";
import { adminRead, adminWrite, dbMessage, fail, ok, type Result } from "./admin-common";

/*
 * The guest's upload of the diet they received from their trainer (0028), and the admin's review. An upload never
 * becomes a diet or an approval by itself: the admin looks at the files, records what is needed (or refuses with a
 * reason), and the diet – if one is made – goes through the usual approval. No file is opened or parsed on the server,
 * and no AI reads it. Only the guest (their own) and the admin see the files; the trainer and the kitchen do not.
 */

export type UploadStatus = "piszkozat" | "feltoltve" | "ellenorzes_alatt" | "rogzitve" | "elutasitva" | "visszavonva";
export const UPLOAD_STATUS_LABEL: Record<UploadStatus, string> = {
  piszkozat: "Félbemaradt feltöltés",
  feltoltve: "Beküldve, ellenőrzésre vár",
  ellenorzes_alatt: "Ellenőrzés alatt",
  rogzitve: "Feldolgozva",
  elutasitva: "Nem dolgozható fel",
  visszavonva: "Visszavonva",
};

export interface UploadFileInfo {
  id: number;
  fileName: string;
  mime: UploadMime;
  size: number;
}
export interface UploadRow {
  id: number;
  trainerName: string;
  trainerEmail: string | null;
  title: string | null;
  validFrom: string;
  guestNote: string | null;
  status: UploadStatus;
  reviewNote: string | null;
  reviewedAt: Date | null;
  dietId: number | null;
  submittedAt: Date | null;
  createdAt: Date;
  files: UploadFileInfo[];
}

const guestWrite = async <T>(db: Database, user: AuthUser, fn: (tx: Tx) => Promise<Result<T>>): Promise<Result<T>> => {
  assertRole(user, "ugyfel");
  try {
    return await withContext(db, contextOf(user), fn);
  } catch (e) {
    const message = dbMessage(e);
    if (message) return fail(message);
    throw e;
  }
};

const fileCols = { id: t.dietUploadFiles.id, uploadId: t.dietUploadFiles.uploadId, fileName: t.dietUploadFiles.fileName, mime: t.dietUploadFiles.mime, size: t.dietUploadFiles.size };

async function withFiles<R extends { id: number }>(tx: Tx, rows: R[]): Promise<(R & { files: UploadFileInfo[] })[]> {
  if (!rows.length) return [];
  const files = await tx.select(fileCols).from(t.dietUploadFiles).where(inArray(t.dietUploadFiles.uploadId, rows.map((r) => r.id))).orderBy(asc(t.dietUploadFiles.id));
  return rows.map((r) => ({
    ...r,
    files: files.filter((f) => f.uploadId === r.id).map((f) => ({ id: f.id, fileName: f.fileName, size: f.size, mime: f.mime as UploadMime })),
  }));
}

const uploadCols = {
  id: t.dietUploads.id,
  trainerName: t.dietUploads.trainerName,
  trainerEmail: t.dietUploads.trainerEmail,
  title: t.dietUploads.title,
  validFrom: t.dietUploads.validFrom,
  guestNote: t.dietUploads.guestNote,
  status: t.dietUploads.status,
  reviewNote: t.dietUploads.reviewNote,
  reviewedAt: t.dietUploads.reviewedAt,
  dietId: t.dietUploads.dietId,
  submittedAt: t.dietUploads.submittedAt,
  createdAt: t.dietUploads.createdAt,
};

/* ================================================================ the guest */

export interface UploadStart {
  trainerName: string;
  trainerEmail: string;
  title: string;
  validFrom: string;
  note: string;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Opens an upload (a draft); the files follow one by one, then `submitMyDietUpload`. */
export function startMyDietUpload(db: Database, user: AuthUser, input: UploadStart): Promise<Result<number>> {
  const trainer = input.trainerName.trim();
  const email = input.trainerEmail.trim();
  if (!trainer || trainer.length > 120) return Promise.resolve(fail("Add meg az edződ nevét (legfeljebb 120 karakter)."));
  if (email && (email.length > 200 || !EMAIL_RE.test(email))) return Promise.resolve(fail("Az edző e-mail-címe hibás."));
  if (input.title.trim().length > 120) return Promise.resolve(fail("Az étrend megnevezése legfeljebb 120 karakter lehet."));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.validFrom) || Number.isNaN(Date.parse(input.validFrom))) return Promise.resolve(fail("Add meg, mikortól érvényes az étrend."));
  if (input.note.trim().length > 1000) return Promise.resolve(fail("A megjegyzés legfeljebb 1000 karakter lehet."));
  return guestWrite(db, user, async (tx) => {
    const r = await tx.execute(sql`select app_diet_upload_start(${trainer}, ${email}, ${input.title.trim()}, ${input.validFrom}::date, ${input.note.trim()}) as id`);
    return ok(Number((r.rows[0] as { id: number }).id));
  });
}

/** One file of a draft. Its type is told by its first bytes (the database checks them again), at most 4 MB. */
export function addMyDietUploadFile(db: Database, user: AuthUser, uploadId: number, name: string, bytes: Uint8Array): Promise<Result<number>> {
  if (bytes.byteLength === 0) return Promise.resolve(fail("A fájl üres."));
  if (bytes.byteLength > UPLOAD_MAX_BYTES) return Promise.resolve(fail("A fájl nagyobb 4 MB-nál."));
  const fileName = safeFileName(name);
  const mime = detectUploadType(bytes, fileName);
  if (!mime) return Promise.resolve(fail(`A(z) „${fileName}” nem PDF, JPG, PNG, HEIC vagy DOCX fájl (a tartalma alapján).`));
  return guestWrite(db, user, async (tx) => {
    const r = await tx.execute(sql`select app_diet_upload_add_file(${uploadId}, ${fileName}, ${mime}, ${Buffer.from(bytes)}::bytea) as id`);
    return ok(Number((r.rows[0] as { id: number }).id));
  });
}

export function submitMyDietUpload(db: Database, user: AuthUser, uploadId: number): Promise<Result<undefined>> {
  return guestWrite(db, user, async (tx) => {
    await tx.execute(sql`select app_diet_upload_submit(${uploadId})`);
    return ok(undefined);
  });
}

export function withdrawMyDietUpload(db: Database, user: AuthUser, uploadId: number): Promise<Result<undefined>> {
  return guestWrite(db, user, async (tx) => {
    await tx.execute(sql`select app_diet_upload_withdraw(${uploadId})`);
    return ok(undefined);
  });
}

/** The guest's own uploads, newest first (the files without their content). */
export async function listMyDietUploads(db: Database, user: AuthUser): Promise<UploadRow[]> {
  assertRole(user, "ugyfel");
  return withContext(db, contextOf(user), async (tx) => {
    // Only what was submitted: a half-done upload withdrawn after a refused file was never sent.
    const rows = await tx.select(uploadCols).from(t.dietUploads).where(isNotNull(t.dietUploads.submittedAt)).orderBy(desc(t.dietUploads.id));
    return (await withFiles(tx, rows)) as UploadRow[];
  });
}

export interface UploadFileContent {
  fileName: string;
  mime: UploadMime;
  content: Buffer;
}

/** One of the guest's own files (the database lets the guest read only their own). */
export async function getMyDietUploadFile(db: Database, user: AuthUser, fileId: number): Promise<UploadFileContent | null> {
  assertRole(user, "ugyfel");
  return withContext(db, contextOf(user), async (tx) => {
    const [f] = await tx
      .select({ fileName: t.dietUploadFiles.fileName, mime: t.dietUploadFiles.mime, content: t.dietUploadFiles.content })
      .from(t.dietUploadFiles)
      .where(eq(t.dietUploadFiles.id, fileId));
    return f ? { ...f, mime: f.mime as UploadMime } : null;
  });
}

/* ================================================================ the admin */

export interface AdminUploadRow extends UploadRow {
  customerId: number;
  guest: string;
  email: string;
  reviewer: string | null;
  diets: { id: number; title: string; status: string; validFrom: string; validTo: string }[];
}

/** The review queue: everything submitted (unsent drafts are the guest's own business), open ones first, oldest first. */
export function listDietUploads(db: Database, user: AuthUser): Promise<AdminUploadRow[]> {
  return adminRead(db, user, async (tx) => {
    const rows = await tx
      .select({
        ...uploadCols,
        customerId: t.dietUploads.customerId,
        guest: sql<string>`btrim(coalesce(${t.users.lastName}, '') || ' ' || coalesce(${t.users.firstName}, ''))`,
        email: t.users.email,
        reviewer: sql<string | null>`(select nullif(btrim(coalesce(r.last_name, '') || ' ' || coalesce(r.first_name, '')), '') from users r where r.id = ${t.dietUploads.reviewedBy})`,
      })
      .from(t.dietUploads)
      .innerJoin(t.customers, eq(t.customers.id, t.dietUploads.customerId))
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .where(isNotNull(t.dietUploads.submittedAt))
      // Open ones oldest first (a queue), closed ones newest first.
      .orderBy(
        sql`case when ${t.dietUploads.status} in ('feltoltve', 'ellenorzes_alatt') then 0 else 1 end`,
        sql`case when ${t.dietUploads.status} in ('feltoltve', 'ellenorzes_alatt') then extract(epoch from ${t.dietUploads.submittedAt}) else -extract(epoch from ${t.dietUploads.submittedAt}) end`,
      );
    const withF = await withFiles(tx, rows);
    const customerIds = [...new Set(rows.map((r) => r.customerId))];
    const diets = customerIds.length
      ? await tx
          .select({ id: t.diets.id, customerId: t.diets.customerId, title: t.diets.title, status: t.diets.status, validFrom: t.diets.validFrom, validTo: t.diets.validTo })
          .from(t.diets)
          .where(inArray(t.diets.customerId, customerIds))
          .orderBy(desc(t.diets.validFrom))
      : [];
    return withF.map((r) => ({
      ...(r as unknown as AdminUploadRow),
      diets: diets.filter((d) => d.customerId === r.customerId).map((d) => ({ id: d.id, title: d.title, status: d.status, validFrom: d.validFrom, validTo: d.validTo })),
    }));
  });
}

export function getDietUploadFileForAdmin(db: Database, user: AuthUser, fileId: number): Promise<UploadFileContent | null> {
  return adminRead(db, user, async (tx) => {
    const [f] = await tx
      .select({ fileName: t.dietUploadFiles.fileName, mime: t.dietUploadFiles.mime, content: t.dietUploadFiles.content })
      .from(t.dietUploadFiles)
      .where(eq(t.dietUploadFiles.id, fileId));
    return f ? { ...f, mime: f.mime as UploadMime } : null;
  });
}

export type ReviewStatus = "ellenorzes_alatt" | "rogzitve" | "elutasitva";

/** The admin's step. Never creates or approves a diet; the database checks the transition and logs it. */
export function reviewDietUpload(db: Database, user: AuthUser, uploadId: number, next: ReviewStatus, note: string, dietId: number | null): Promise<Result<undefined>> {
  if (!["ellenorzes_alatt", "rogzitve", "elutasitva"].includes(next)) return Promise.resolve(fail("Ismeretlen állapot."));
  if (note.trim().length > 1000) return Promise.resolve(fail("Az indoklás legfeljebb 1000 karakter lehet."));
  return adminWrite(db, user, async (tx) => {
    await tx.execute(sql`select app_diet_upload_review(${uploadId}, ${next}, ${note.trim()}, ${dietId}::integer)`);
    return ok(undefined);
  });
}
