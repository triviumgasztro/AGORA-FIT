import { NextResponse, type NextRequest } from "next/server";

/*
 * A quick, optimistic check before the account screens: without a session cookie
 * there is no point rendering them. It only looks at the cookie – whether the
 * session is valid, and whose data may be shown, is decided on the server by each
 * page and by the database. In the preview (no database) nothing is checked.
 */
const SESSION_COOKIE = "agora_session"; // same as src/server/auth/session.ts

export function proxy(request: NextRequest) {
  if (!process.env.DATABASE_URL) return NextResponse.next();
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  return NextResponse.redirect(new URL("/belepes", request.url));
}

export const config = {
  matcher: [
    "/vezerlopult",
    "/etrend/:path*",
    "/rendeles",
    "/rendeleseim/:path*",
    "/ertesitesek",
    "/profil/:path*",
    "/szallitas",
    "/etrend-feltoltes",
    "/etrend-tervezo/:path*",
    "/kezelofelulet",
    "/jelszo-csere",
    "/admin/:path*",
    "/edzo/:path*",
    "/konyha/:path*",
  ],
};
