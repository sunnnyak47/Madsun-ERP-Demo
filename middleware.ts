import { NextResponse, type NextRequest } from "next/server";

/**
 * Pass the pathname to the root layout (server component) so it can
 * enforce login/setup redirects. Actual session validation happens
 * server-side against the database in app/layout.tsx and API routes —
 * middleware only forwards the path, it never trusts the cookie alone.
 */
export function middleware(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set("x-pathname", req.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|icon.svg|icon.svg|manifest.webmanifest|images/).*)"],
};
