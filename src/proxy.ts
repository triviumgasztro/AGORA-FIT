import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy, newNonce } from "@/lib/csp";

/*
 * Two jobs before a page is rendered:
 *  1. The Content Security Policy with a fresh nonce (src/lib/csp.ts), on every page. Next.js reads the nonce from
 *     the request's header and puts it on its own scripts; the browser gets the same header.
 *  2. A quick, optimistic check before the account screens: without a session cookie there is no point rendering
 *     them. It only looks at the cookie – whether the session is valid, and whose data may be shown, is decided on
 *     the server by each page and by the database. In the preview (no database) nothing is checked.
 */
const SESSION_COOKIE = "agora_session"; // same as src/server/auth/session.ts

const GUARDED = [
  "/vezerlopult",
  "/etrend",
  "/rendeles",
  "/rendeleseim",
  "/ertesitesek",
  "/profil",
  "/szallitas",
  "/etrend-feltoltes",
  "/etrend-tervezo",
  "/kezelofelulet",
  "/jelszo-csere",
  "/admin",
  "/edzo",
  "/konyha",
];
const guarded = (path: string) => GUARDED.some((p) => path === p || path.startsWith(`${p}/`));
/** Uploaded diet files (0028): the route sets its own, stricter policy (`default-src 'none'; sandbox`) – keep it. */
const DOWNLOAD = /^\/(etrend-feltoltes|admin\/etrend-feltoltesek)\/fajl\//;

export function proxy(request: NextRequest) {
  const nonce = newNonce();
  const csp = contentSecurityPolicy(nonce, {
    dev: process.env.NODE_ENV === "development",
    https: request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https",
  });
  if (process.env.DATABASE_URL && guarded(request.nextUrl.pathname) && !request.cookies.has(SESSION_COOKIE)) {
    const redirect = NextResponse.redirect(new URL("/belepes", request.url));
    redirect.headers.set("Content-Security-Policy", csp);
    return redirect;
  }
  if (DOWNLOAD.test(request.nextUrl.pathname)) return NextResponse.next();
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: not the build's files, the images, the icons, the manifest or the service worker.
      // Prefetches pass through too, so the session check stays as before.
      source: "/((?!_next/static|_next/image|favicon.ico|icons/|brand/|images/|sw.js|manifest.webmanifest|apple-icon.png|icon.png|robots.txt).*)",
    },
  ],
};
