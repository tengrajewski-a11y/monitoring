/**
 * Odczyt metadanych żądania (adres IP klienta, protokół) z nagłówków —
 * czyste funkcje, testowalne bez Next.js.
 */

type HeaderSource = { get(name: string): string | null };

/**
 * Adres IP klienta. Kolejność zaufania:
 *  1. `x-real-ip` — ustawiany przez Nginx (`proxy_set_header X-Real-IP $remote_addr`)
 *     i przez Vercel; nadpisuje wartość od klienta,
 *  2. pierwszy wpis `x-forwarded-for`,
 *  3. "unknown" (np. aplikacja desktopowa bez reverse proxy).
 *
 * Uwaga: jeśli aplikacja jest wystawiona do internetu BEZ reverse proxy,
 * klient może podać dowolne nagłówki — dlatego na VPS Next.js nasłuchuje
 * tylko na 127.0.0.1 (patrz ecosystem.config.js), a limit logowań ma też
 * klucz „sam e-mail”.
 */
export function getClientIp(headers: HeaderSource): string {
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return "unknown";
}

/** Czy żądanie przyszło po HTTPS (bezpośrednio lub przez reverse proxy). */
export function isHttpsRequest(headers: HeaderSource): boolean {
  const proto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (proto) return proto === "https";
  const origin = headers.get("origin");
  if (origin) return origin.toLowerCase().startsWith("https://");
  const referer = headers.get("referer");
  if (referer) return referer.toLowerCase().startsWith("https://");
  return false;
}

/**
 * Wartość flagi `Secure` ciasteczka sesji.
 *  - COOKIE_SECURE=true/1  → zawsze Secure (zalecane na produkcji za HTTPS),
 *  - COOKIE_SECURE=false/0 → nigdy (np. desktop na http://127.0.0.1),
 *  - auto (domyślnie)      → Secure, gdy żądanie przyszło po HTTPS.
 */
export function resolveCookieSecure(headers: HeaderSource, setting = process.env.COOKIE_SECURE): boolean {
  const mode = (setting ?? "auto").trim().toLowerCase();
  if (mode === "true" || mode === "1") return true;
  if (mode === "false" || mode === "0") return false;
  return isHttpsRequest(headers);
}
