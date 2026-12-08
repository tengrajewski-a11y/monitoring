// Tryb „Serwer agencji”: walidacja adresu serwera z aplikacją Omnitoring (GET /api/health).
import { net } from "electron";
import { log } from "./log.mjs";

export function normalizeServerUrl(raw) {
  let s = String(raw || "").trim();
  if (!s) throw new Error("Podaj adres serwera, np. https://omnitoring.twojafirma.pl");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  let u;
  try {
    u = new URL(s);
  } catch {
    throw new Error("To nie wygląda na poprawny adres (URL).");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    throw new Error("Adres musi zaczynać się od https:// (lub http://).");
  }
  if (u.username || u.password) throw new Error("Adres nie może zawierać loginu ani hasła.");
  // Ścieżka (np. /login) nie jest potrzebna — zapamiętujemy adres główny aplikacji.
  return u.origin;
}

async function get(url, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await net.fetch(url, { signal: ctrl.signal, redirect: "follow", cache: "no-store" });
    const body = await res.text();
    return { status: res.status, url: res.url, body, contentType: res.headers.get("content-type") || "" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sprawdza, czy pod adresem działa Omnitoring: GET /api/health → {ok, db, version}.
 * @returns {Promise<{ok: true, url: string, version?: string, warning?: string} | {ok: false, url?: string, error: string}>}
 */
export async function probeServer(raw) {
  let base;
  try {
    base = normalizeServerUrl(raw);
  } catch (err) {
    return { ok: false, error: err.message };
  }
  const warning =
    base.startsWith("http://") && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(base)
      ? "Połączenie nie jest szyfrowane (http://). Zalecamy adres https://."
      : undefined;
  try {
    const health = await get(`${base}/api/health`, 15_000);
    let body = null;
    if (health.contentType.includes("json")) {
      try {
        body = JSON.parse(health.body);
      } catch {
        body = null;
      }
    }
    const isHealth = body && typeof body === "object" && "ok" in body && "db" in body;
    if (!isHealth) {
      return {
        ok: false,
        url: base,
        error: `Serwer odpowiada, ale to nie wygląda na aplikację Omnitoring (GET /api/health → HTTP ${health.status}). Sprawdź adres.`,
      };
    }
    if (body.ok !== true) {
      return {
        ok: false,
        url: base,
        error: "Serwer Omnitoring działa, ale nie ma połączenia z bazą danych. Skontaktuj się z administratorem serwera.",
      };
    }
    return { ok: true, url: base, version: body.version, warning };
  } catch (err) {
    log("Sprawdzanie serwera nie powiodło się:", base, err);
    const msg = err.name === "AbortError" ? "przekroczono czas oczekiwania" : err.message;
    return {
      ok: false,
      url: base,
      error: `Nie udało się połączyć z ${base} (${msg}). Sprawdź adres i połączenie z internetem.`,
    };
  }
}
