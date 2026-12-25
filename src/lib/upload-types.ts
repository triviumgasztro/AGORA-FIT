/*
 * The files a guest may upload as their trainer's diet (0028): what they are, how big, and how to tell the type from
 * the file's first bytes. Shared by the browser (to warn early) and the server (which decides; the database checks the
 * same bytes again). The browser's own type and the extension alone are never trusted.
 */

export const UPLOAD_MAX_BYTES = 4 * 1024 * 1024;
export const UPLOAD_MAX_FILES = 10;

export type UploadMime =
  | "application/pdf"
  | "image/jpeg"
  | "image/png"
  | "image/heic"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export const UPLOAD_ACCEPT = ".pdf,.jpg,.jpeg,.png,.heic,.docx";
export const UPLOAD_TYPE_LABEL: Record<UploadMime, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "image/heic": "HEIC",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
};

const EXT: Record<string, UploadMime> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  heic: "image/heic",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export const extensionType = (name: string): UploadMime | null => EXT[name.split(".").pop()?.toLowerCase() ?? ""] ?? null;

const starts = (b: Uint8Array, sig: number[], at = 0) => b.length >= at + sig.length && sig.every((x, i) => b[at + i] === x);
const HEIC_BRANDS = ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"];

/**
 * The type by the file's first bytes. A ZIP is only accepted as DOCX when the name says .docx (a DOCX is a ZIP);
 * anything else – a renamed program, a script, an HTML page – is refused.
 */
export function detectUploadType(bytes: Uint8Array, name: string): UploadMime | null {
  if (starts(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  if (starts(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (starts(bytes, [0x66, 0x74, 0x79, 0x70], 4) && HEIC_BRANDS.includes(String.fromCharCode(...bytes.slice(8, 12)))) return "image/heic";
  if (starts(bytes, [0x50, 0x4b, 0x03, 0x04]) && extensionType(name) === EXT.docx) return EXT.docx;
  return null;
}

/** A file name safe to store and to send back: no folders, no control characters, at most 200 characters. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "_")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 200);
  return clean || "feltoltes";
}

export function formatUploadSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}
