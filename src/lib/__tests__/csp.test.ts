import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, newNonce } from "@/lib/csp";

const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

describe("the pages' Content Security Policy", () => {
  it("allows scripts only by the request's nonce: no inline script, no eval in production", () => {
    const nonce = newNonce();
    const csp = contentSecurityPolicy(nonce, { dev: false, https: true });
    const scripts = directive(csp, "script-src");
    expect(scripts).toBe(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(scripts).not.toMatch(/unsafe-inline|unsafe-eval|\*|https?:|data:/);
  });

  it("closes framing, plugins, foreign form targets and the base URL; everything else from the app's own origin", () => {
    const csp = contentSecurityPolicy(newNonce(), { dev: false, https: true });
    expect(directive(csp, "default-src")).toBe("default-src 'self'");
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
    expect(directive(csp, "form-action")).toBe("form-action 'self'");
    expect(directive(csp, "connect-src")).toBe("connect-src 'self'");
    expect(directive(csp, "worker-src")).toBe("worker-src 'self'");
    expect(directive(csp, "img-src")).toBe("img-src 'self' data: blob:");
    expect(csp).toContain("upgrade-insecure-requests");
    // No third-party origin anywhere.
    expect(csp).not.toMatch(/https?:\/\//);
  });

  it("allows eval only in development, and the https upgrade only on https", () => {
    expect(directive(contentSecurityPolicy("x", { dev: true, https: false }), "script-src")).toContain("'unsafe-eval'");
    expect(contentSecurityPolicy("x", { dev: false, https: false })).not.toContain("upgrade-insecure-requests");
  });

  it("makes a new, unguessable nonce for every request", () => {
    const seen = new Set(Array.from({ length: 1000 }, () => newNonce()));
    expect(seen.size).toBe(1000);
    for (const n of [...seen].slice(0, 20)) {
      expect(n).toMatch(/^[A-Za-z0-9+/]{22}==$/);
      expect(atob(n)).toHaveLength(16);
    }
  });
});
