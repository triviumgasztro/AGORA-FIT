import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // PGlite (the embedded development database) loads its WebAssembly files from its own package folder.
  serverExternalPackages: ["@electric-sql/pglite"],
  experimental: {
    serverActions: {
      // The guest's diet upload (0028) sends one file per request, at most 4 MB; the multipart overhead fits in the
      // rest. Stays below the hosting's 4.5 MB request limit. Every other action stays far below it.
      bodySizeLimit: "4.2mb",
    },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Pre-launch audit (2026-12-22): no page of the app is meant to be framed (clickjacking), and it uses no
          // camera, microphone, location or browser payment. The pages get the full, nonce-based policy from
          // src/proxy.ts (src/lib/csp.ts), which replaces this one; this baseline stays on the static files.
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
        ],
      },
      {
        // Uploaded diet files (0028): a download that runs nothing even if opened in the browser. Last, so it replaces
        // the baseline above (the route handler sets the same; the proxy leaves these paths alone).
        source: "/:area(etrend-feltoltes|admin/etrend-feltoltesek)/fajl/:id",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; sandbox; frame-ancestors 'none'" }],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
