import type { UploadFileContent } from "@/server/dal/diet-uploads";

/**
 * The response for a downloaded diet file (0028): always a download (never shown inline), the stored type, no
 * guessing by the browser, no caching, and a policy that runs nothing even if the file is opened in the browser.
 */
export function downloadResponse(f: UploadFileContent): Response {
  const ascii = f.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(new Uint8Array(f.content), {
    headers: {
      "Content-Type": f.mime,
      "Content-Length": String(f.content.byteLength),
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'; sandbox; frame-ancestors 'none'",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}

export const notFound = () => new Response("Nincs ilyen fájl.", { status: 404, headers: { "Cache-Control": "no-store" } });
