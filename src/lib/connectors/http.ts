/**
 * Wspólne narzędzia HTTP dla konektorów legislacyjnych: limit czasu na żądanie
 * (AbortSignal), ponawianie z wykładniczym odstępem przy błędach sieci / 5xx / 429,
 * opisowy User-Agent i ograniczanie współbieżności.
 */

/**
 * Domyślny User-Agent. Można go nadpisać zmienną `CONNECTOR_USER_AGENT`
 * (np. dopisując adres kontaktowy operatora).
 */
export const DEFAULT_USER_AGENT =
  "Omnitoring/1.0 (Trinity Trust Corporate Counsel; monitoring legislacyjny; bot)";

export function userAgent(): string {
  return process.env.CONNECTOR_USER_AGENT?.trim() || DEFAULT_USER_AGENT;
}

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export type FetchOptions = {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  /** Limit czasu pojedynczej próby (ms). */
  timeoutMs?: number;
  /** Liczba ponowień po pierwszej próbie (tylko błędy sieci, timeout, 5xx, 429). */
  retries?: number;
  /** Bazowy odstęp przed ponowieniem (ms), podwajany przy każdej próbie. */
  backoffMs?: number;
  /** Odstępy ponowień przy odpowiedzi nie-JSON / stronie zapory (fetchJson). */
  firewallBackoffMs?: number[];
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

/** fetch() z limitem czasu i ponawianiem. Zwraca odpowiedź 2xx albo rzuca HttpError. */
export async function fetchWithRetry(url: string, opts: FetchOptions = {}): Promise<Response> {
  const { method = "GET", body, timeoutMs = 20_000, retries = 2, backoffMs = 700 } = opts;
  const headers = { "User-Agent": userAgent(), ...opts.headers };

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      await sleep(backoffMs * 2 ** (attempt - 1) + Math.floor(Math.random() * 250));
    }
    try {
      const res = await fetch(url, {
        method,
        headers,
        body,
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "follow",
      });
      if (res.ok) return res;
      const error = new HttpError(`HTTP ${res.status} dla ${url}`, res.status);
      // Zwolnij połączenie — treść odpowiedzi z błędem nie jest potrzebna.
      await res.body?.cancel().catch(() => undefined);
      if (!isRetryableStatus(res.status)) throw error;
      lastError = error;
    } catch (err) {
      if (err instanceof HttpError && err.status && !isRetryableStatus(err.status)) throw err;
      lastError =
        err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")
          ? new HttpError(`Przekroczono limit czasu (${timeoutMs} ms) dla ${url}`)
          : err;
    }
  }
  throw lastError instanceof Error ? lastError : new HttpError(String(lastError));
}

/** Strona zapory („Request Rejected”) zwracana przez niektóre API z kodem 200 zamiast JSON. */
export function looksLikeFirewallPage(text: string): boolean {
  const head = text.slice(0, 2000);
  return /<title>\s*Request Rejected\s*<\/title>/i.test(head) || /The requested URL was rejected/i.test(head);
}

/** Odstępy ponowień, gdy zapora odrzuca zapytanie (zwykle chwilowo, przy dużym ruchu). */
const FIREWALL_BACKOFF_MS = [4_000, 12_000, 30_000];

export async function fetchJson<T>(url: string, opts: FetchOptions = {}): Promise<T> {
  const backoff = opts.firewallBackoffMs ?? FIREWALL_BACKOFF_MS;
  for (let attempt = 0; ; attempt++) {
    const res = await fetchWithRetry(url, {
      ...opts,
      headers: { Accept: "application/json", ...opts.headers },
    });
    const text = await res.text();
    try {
      return JSON.parse(text) as T;
    } catch {
      const firewall = looksLikeFirewallPage(text);
      if (attempt >= backoff.length) {
        throw new HttpError(
          firewall
            ? `Zapora źródła odrzuciła zapytanie („Request Rejected”) dla ${url}`
            : `Odpowiedź nie jest poprawnym JSON dla ${url}`,
        );
      }
      await sleep(backoff[attempt] + Math.floor(Math.random() * 500));
    }
  }
}

export async function fetchText(url: string, opts: FetchOptions = {}): Promise<string> {
  const res = await fetchWithRetry(url, opts);
  return res.text();
}

/**
 * Mapuje elementy funkcją asynchroniczną z ograniczoną współbieżnością.
 * Kolejność wyników odpowiada kolejności wejścia.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Liczba całkowita ze zmiennej środowiskowej (z wartością domyślną). */
export function envInt(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
