/*
 * The Content Security Policy of the pages (2026-12-25; node_modules/next/dist/docs/app/guides/content-security-policy.md).
 *
 * Scripts: only the page's own, by a fresh nonce per request ('strict-dynamic': what those load may run too). No
 * 'unsafe-inline' and no 'unsafe-eval' for scripts in production; an injected <script> or an inline event handler
 * does not run. Next.js puts the nonce on its own scripts itself, read from this header (the pages are rendered per
 * request for it: see src/app/layout.tsx).
 *
 * Styles: 'unsafe-inline' stays, consciously. The interface sets style attributes (React style={…}: progress bars,
 * animation delays) and a nonce cannot cover attributes. Injected CSS cannot run code; the script rules above hold.
 *
 * Everything else comes from the app's own origin: images (and data:/blob: for the generated ones), fonts (self-hosted
 * by next/font), the manifest, the service worker, fetch and server actions. No page may be framed, no plugin runs,
 * forms post only here. On https the browser upgrades any stray http request.
 */

export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function contentSecurityPolicy(nonce: string, opts: { dev: boolean; https: boolean }): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${opts.dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(opts.https ? ["upgrade-insecure-requests"] : []),
  ];
  return directives.join("; ");
}
