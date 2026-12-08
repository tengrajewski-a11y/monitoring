import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";

/**
 * Proxy (dawny middleware) — szybkie, „optymistyczne” sprawdzenie sesji na
 * podstawie podpisu JWT. NIE jest jedyną barierą: każda strona, Server Action
 * i Route Handler ponownie weryfikuje użytkownika w bazie (`getCurrentUser`),
 * więc wyłączone konto / zmieniona rola przestają działać od razu.
 */

/** Ścieżki dostępne bez logowania. */
function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname.startsWith("/login/") ||
    pathname === "/api/health"
  );
}

/** Route Handlery, które same uwierzytelniają żądania (sekret crona LUB sesja). */
function isSelfAuthenticatingApi(pathname: string): boolean {
  // /api/media/import — import wzmianek z narzędzi zewnętrznych (nagłówek x-import-secret).
  return pathname === "/api/ingest" || pathname === "/api/media/import";
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (isPublicPath(pathname) || isSelfAuthenticatingApi(pathname)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? await verifySessionToken(token) : null;

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ ok: false, error: "Brak autoryzacji." }, { status: 401 });
    }
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/") loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  if (pathname.startsWith("/panel-admina") && session.role !== "ADMIN") {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Dopasuj wszystkie ścieżki poza:
     * - plikami statycznymi Next.js (_next/static, _next/image)
     * - favicon.ico
     * - publicznymi zasobami marki (ikony, obraz OG, /brand/*) — potrzebne
     *   na ekranie logowania, zanim użytkownik ma sesję; nie zawierają danych.
     */
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|opengraph-image.png|brand/).*)",
  ],
};
