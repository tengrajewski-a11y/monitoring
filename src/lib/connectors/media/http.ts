/**
 * Wspólne narzędzia HTTP dla konektorów mediów: limit czasu (AbortSignal),
 * opisowy User-Agent, limit rozmiaru odpowiedzi i prosta kontrola współbieżności.
 */

/** Opisowy User-Agent (tylko ASCII — nagłówki HTTP nie przyjmują polskich znaków). */
export function mediaUserAgent(): string {
  return (
    process.env.MEDIA_USER_AGENT?.trim() ||
    "TrinityTrustMonitor/1.0 (media monitoring for a public affairs agency; non-commercial crawler)"
  );
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public url: string,
    public body?: string,
  ) {
    super(`HTTP ${status} dla ${redactUrl(url)}`);
  }
}

/** Usuwa z adresu parametry z kluczami API (do komunikatów błędów i logów). */
export function redactUrl(url: string): string {
  return url.replace(/([?&](?:key|token|access_token|api_key)=)[^&]+/gi, "$1***");
}

export type FetchOptions = {
  timeoutMs?: number;
  headers?: Record<string, string>;
  method?: "GET" | "POST";
  body?: string;
  /** Maksymalny rozmiar odpowiedzi w bajtach (domyślnie 5 MB). */
  maxBytes?: number;
  redirect?: RequestRedirect;
};

export async function fetchText(
  url: string,
  opts: FetchOptions = {},
): Promise<{ status: number; text: string; url: string; headers: Headers }> {
  const { timeoutMs = 15_000, maxBytes = 5_000_000 } = opts;
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method ?? "GET",
      body: opts.body,
      redirect: opts.redirect ?? "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": mediaUserAgent(), ...opts.headers },
      cache: "no-store",
    });
  } catch (err) {
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw new Error(`Przekroczono limit czasu (${timeoutMs} ms) dla ${redactUrl(url)}`);
    }
    throw new Error(`Błąd połączenia z ${redactUrl(url)}: ${err instanceof Error ? err.message : String(err)}`);
  }

  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > maxBytes) {
    throw new Error(`Odpowiedź zbyt duża (${declared} B) z ${redactUrl(url)}`);
  }
  const text = await res.text();
  if (text.length > maxBytes) {
    throw new Error(`Odpowiedź zbyt duża (${text.length} znaków) z ${redactUrl(url)}`);
  }
  if (res.status >= 400) {
    throw new HttpError(res.status, url, text.slice(0, 500));
  }
  return { status: res.status, text, url: res.url || url, headers: res.headers };
}

export async function fetchJson<T>(url: string, opts: FetchOptions = {}): Promise<T> {
  const { text } = await fetchText(url, {
    ...opts,
    headers: { Accept: "application/json", ...opts.headers },
  });
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Niepoprawny JSON z ${redactUrl(url)}`);
  }
}

/** Uruchamia `fn` dla elementów z ograniczoną współbieżnością; zwraca wyniki w kolejności wejścia. */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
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

/** Zbiera komunikaty błędów z wielu zapytań w jeden czytelny tekst (max kilka pozycji). */
export function summarizeErrors(errors: string[], max = 5): string | undefined {
  if (errors.length === 0) return undefined;
  const shown = errors.slice(0, max).join("; ");
  return errors.length > max ? `${shown}; …i ${errors.length - max} innych` : shown;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
