import { NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return NextResponse.next();

  const origin = request.headers.get("origin");
  if (origin === request.nextUrl.origin) return NextResponse.next();

  return NextResponse.json({ error: "Diese Anfrage stammt nicht von der Buchungsseite." }, { status: 403 });
}

export const config = {
  matcher: ["/api/life", "/api/account", "/api/operations", "/api/club/:path*", "/api/auth/:path*", "/api/admin/:path*", "/api/bookings/:path*", "/api/guest-bookings/:path*"]
};
