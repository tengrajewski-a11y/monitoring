/**
 * Ochrona przed open redirect: parametr `next` po zalogowaniu może wskazywać
 * wyłącznie ścieżkę w obrębie tej aplikacji.
 */
const BASE = "http://localhost.invalid";

export function sanitizeNextPath(raw: unknown, fallback = "/"): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (value === "" || value.length > 2048) return fallback;
  // Tylko ścieżki względne zaczynające się od pojedynczego "/".
  if (!value.startsWith("/")) return fallback;
  // "//evil.com", "/\evil.com" — przeglądarki traktują je jak adres innego hosta.
  if (value.startsWith("//") || value.startsWith("/\\")) return fallback;
  // Znaki kontrolne i backslashe (normalizowane przez przeglądarki do "/").
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback;

  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return fallback;
  }
  if (url.origin !== BASE) return fallback;

  const path = `${url.pathname}${url.search}${url.hash}`;
  // Nie wracaj na stronę logowania (pętla przekierowań).
  if (url.pathname === "/login" || url.pathname.startsWith("/login/")) return fallback;
  // Po normalizacji (np. "/./\t/evil") ścieżka nadal musi być lokalna.
  if (!path.startsWith("/") || path.startsWith("//")) return fallback;
  return path;
}
