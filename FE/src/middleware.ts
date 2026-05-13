import { auth } from "@/auth";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const backendSessionCookie = process.env.BACKEND_SESSION_COOKIE_NAME?.trim();

function hasBackendSession(req: NextRequest): boolean {
  return !!(backendSessionCookie && req.cookies.get(backendSessionCookie)?.value);
}

export default async function middleware(req: NextRequest) {
  const { nextUrl } = req;
  const path = nextUrl.pathname;

  if (path.startsWith("/login")) {
    const nextAuthUser = (await auth())?.user;
    const loggedIn = !!nextAuthUser || hasBackendSession(req);
    if (loggedIn) {
      return NextResponse.redirect(new URL("/", nextUrl));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
