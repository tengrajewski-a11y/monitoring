/**
 * Klient HTTP do API Sejmu: limit czasu, ponowienia z wykładniczym odstępem,
 * opisowy User-Agent i ograniczona współbieżność. `fetch` jest wstrzykiwany,
 * żeby testy działały na fixture'ach bez sieci.
 */
import { SEJM_API_BASE } from "./mappers";

export const SEJM_USER_AGENT =
  "OmnitoringBot/1.0 (Trinity Trust Corporate Counsel; monitoring legislacyjny; +https://api.sejm.gov.pl)";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type SejmClientOptions = {
  term?: number;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  retries?: number;
  /** Bazowe opóźnienie ponowienia (ms) — w testach 0. */
  retryDelayMs?: number;
};

export class SejmHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly url: string,
  ) {
    super(message);
    this.name = "SejmHttpError";
  }
}

/**
 * Zapora aplikacyjna przed API Sejmu potrafi odrzucić zapytanie stroną HTML
 * „Request Rejected” z kodem HTTP 200 (obserwowane dla list /MP, /committees,
 * /proceedings, gdy pojedyncze rekordy działają). Ponawianie niewiele daje —
 * wywołujący przechodzi wtedy na pobieranie rekord po rekordzie.
 */
export class SejmRejectedError extends Error {
  constructor(readonly url: string) {
    super(`API Sejmu odrzuciło zapytanie (zapora „Request Rejected”) dla ${url}`);
    this.name = "SejmRejectedError";
  }
}

/** Czy treść to strona odrzucenia zapory (zamiast danych)? */
export function isRejectionPage(body: string): boolean {
  const head = body.slice(0, 600);
  return /<title>\s*Request Rejected\s*<\/title>/i.test(head) || /The requested URL was rejected/i.test(head);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createSejmClient(options: SejmClientOptions = {}) {
  const term = options.term ?? 10;
  const fetchImpl: FetchLike = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const timeoutMs = options.timeoutMs ?? 30_000;
  const retries = options.retries ?? 4;
  const retryDelayMs = options.retryDelayMs ?? 1000;
  let requests = 0;

  /** GET z ponowieniami. 404 → null (zasób jeszcze nie istnieje, np. zapis komisji). */
  async function request(url: string, accept: string): Promise<Response | null> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        requests++;
        const res = await fetchImpl(url, {
          signal: controller.signal,
          headers: { Accept: accept, "User-Agent": SEJM_USER_AGENT },
        });
        if (res.status === 404) return null;
        if (res.ok) return res;
        // 4xx (poza 408/429) — nie ponawiamy.
        if (res.status < 500 && res.status !== 408 && res.status !== 429) {
          throw new SejmHttpError(`HTTP ${res.status} dla ${url}`, res.status, url);
        }
        lastError = new SejmHttpError(`HTTP ${res.status} dla ${url}`, res.status, url);
      } catch (err) {
        if (err instanceof SejmHttpError && err.status < 500 && err.status !== 408 && err.status !== 429) throw err;
        lastError = err;
      } finally {
        clearTimeout(timer);
      }
      if (attempt < retries) await sleep(retryDelayMs * 2 ** attempt);
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  async function getJson<T>(path: string): Promise<T | null> {
    const url = path.startsWith("http") ? path : `${SEJM_API_BASE}/sejm/term${term}${path}`;
    const res = await request(url, "application/json");
    if (!res) return null;
    const body = await res.text();
    const trimmed = body.trimStart();
    if (isRejectionPage(trimmed)) throw new SejmRejectedError(url);
    if (trimmed.startsWith("<")) throw new SejmHttpError(`Odpowiedź HTML zamiast JSON dla ${url}`, res.status, url);
    if (trimmed === "") return null;
    return JSON.parse(trimmed) as T;
  }

  async function getText(url: string): Promise<string | null> {
    const res = await request(url, "text/html");
    if (!res) return null;
    const body = await res.text();
    // Strona odrzucenia zapory nie może trafić do bazy jako treść wypowiedzi/zapisu.
    if (isRejectionPage(body)) throw new SejmRejectedError(url);
    return body;
  }

  return {
    term,
    getJson,
    getText,
    get requestCount() {
      return requests;
    },
  };
}

export type SejmClient = ReturnType<typeof createSejmClient>;

/** `map` z ograniczoną współbieżnością (kolejność wyników = kolejność wejścia). */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}
