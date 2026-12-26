/*
 * Server error report (H10, 2026-12-26), written by src/instrumentation.ts as one JSON line to the server log. It
 * carries what is needed to find the fault – where, when, which kind, the error's digest – and leaves out what may
 * hold personal data: no request headers, cookies, body or query string, and the message is cut short with e-mail
 * addresses, phone-like numbers, tokens and connection strings masked. An error-monitoring service, once one is
 * chosen (a business decision: none is connected), receives this same report and nothing more.
 */

export type ErrorReport = {
  tipus: "szerverhiba";
  ido: string;
  utvonal: string;
  modszer: string;
  fajl: string;
  kontextus: string;
  digest: string | null;
  hiba: string;
  uzenet: string;
};

const MAX = 300;

export function maskSensitive(text: string): string {
  return text
    .replace(/\b(postgres(ql)?|pglite|https?):\/\/\S+/gi, "[cím]")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[e-mail]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[token]")
    .replace(/\+?\d[\d\s/-]{7,}\d/g, "[szám]")
    .replace(/(jelsz[óo]|password|token|secret|titok)\s*[:=]\s*\S+/gi, "$1=[rejtve]");
}

export function errorReport(
  err: unknown,
  request: { path: string; method: string },
  context: { routePath?: string; routeType?: string },
  now: Date = new Date(),
): ErrorReport {
  const e = err instanceof Error ? err : null;
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : null;
  const raw = e ? e.message : typeof err === "string" ? err : "nem Error típusú hiba";
  const masked = maskSensitive(raw);
  return {
    tipus: "szerverhiba",
    ido: now.toISOString(),
    utvonal: request.path.split("?")[0].split("#")[0],
    modszer: request.method,
    fajl: context.routePath ?? "",
    kontextus: context.routeType ?? "",
    digest,
    hiba: e ? e.name : typeof err,
    uzenet: masked.length > MAX ? `${masked.slice(0, MAX)}…` : masked,
  };
}
