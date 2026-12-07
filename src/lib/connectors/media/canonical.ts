import { createHash } from "node:crypto";
import type { MediaItem, MediaMetrics } from "../../types";

/**
 * Kanonizacja adresów URL i deduplikacja wzmianek.
 *
 * Ten sam artykuł potrafi przyjść kilkoma drogami (RSS wydawcy, Google News,
 * import z agregatora) i z różnymi parametrami śledzącymi (utm_*, fbclid…).
 * Klucz deduplikacji to kolejno: identyfikator platformy (externalId),
 * kanoniczny URL oraz — dla artykułów — "odcisk" tytułu.
 */

const TRACKING_PARAM = /^(utm_[a-z_]+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|yclid|mc_cid|mc_eid|igshid|igsh|si|ocid|cmpid|_ga|_gl|ref|ref_src|ref_url|at_[a-z_]+|sr_share|share|smid|spm|feature|srcid|xtor)$/i;

export function canonicalizeUrl(input: string): string {
  const raw = input.trim();
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return raw;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return raw;

  u.protocol = "https:";
  u.hostname = u.hostname.toLowerCase();
  u.hash = "";
  if (u.port === "80" || u.port === "443") u.port = "";

  const isGoogleNews = u.hostname === "news.google.com";
  const kept = [...u.searchParams.entries()]
    .filter(([k]) => !TRACKING_PARAM.test(k) && !(isGoogleNews && (k === "oc" || k === "hl" || k === "gl" || k === "ceid")))
    .sort(([a], [b]) => a.localeCompare(b));
  u.search = "";
  for (const [k, v] of kept) u.searchParams.append(k, v);

  if (u.pathname.length > 1 && u.pathname.endsWith("/")) {
    u.pathname = u.pathname.replace(/\/+$/, "");
  }
  return u.toString();
}

/** Klucz porównania URL: kanoniczny adres bez schematu i bez "www."/"m." na początku hosta. */
export function urlKey(url: string): string {
  return canonicalizeUrl(url)
    .replace(/^https?:\/\//, "")
    .replace(/^(www|m|mobile)\./, "");
}

export function sha1(s: string): string {
  return createHash("sha1").update(s).digest("hex");
}

/** externalId oparty o URL — wspólny dla wszystkich dróg dotarcia do tego samego artykułu. */
export function urlExternalId(url: string): string {
  return `url:${sha1(urlKey(url)).slice(0, 32)}`;
}

/**
 * "Odcisk" tytułu do wykrywania tego samego artykułu z różnych źródeł
 * (np. RSS wydawcy vs Google News). Zwraca null dla zbyt krótkich tytułów.
 */
export function titleFingerprint(title: string): string | null {
  const norm = title
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (norm.length < 24 || norm.split(" ").length < 4) return null;
  return norm;
}

/** Im wyższa wartość, tym bardziej "pierwotne" źródło — wygrywa przy scalaniu duplikatów. */
function platformPriority(platform: string): number {
  if (platform === "google-news") return 1;
  if (platform.startsWith("import")) return 2;
  return 3;
}

function mergeMetrics(a?: MediaMetrics, b?: MediaMetrics): MediaMetrics | undefined {
  if (!a) return b;
  if (!b) return a;
  const out: MediaMetrics = { ...a };
  for (const [k, v] of Object.entries(b) as [keyof MediaMetrics, number][]) {
    out[k] = Math.max(out[k] ?? 0, v);
  }
  return out;
}

function union(a?: string[], b?: string[]): string[] | undefined {
  if (!a?.length) return b;
  if (!b?.length) return a;
  return Array.from(new Set([...a, ...b]));
}

/** Scala dwa duplikaty: bazą jest pozycja z bardziej pierwotnego źródła, reszta pól jest łączona. */
export function mergeMediaItems(a: MediaItem, b: MediaItem): MediaItem {
  const [base, other] = platformPriority(b.platform) > platformPriority(a.platform) ? [b, a] : [a, b];
  return {
    ...base,
    summary: base.summary ?? other.summary,
    author: base.author ?? other.author,
    publisher: base.publisher ?? other.publisher,
    publishedAt: base.publishedAt ?? other.publishedAt,
    metrics: mergeMetrics(base.metrics, other.metrics),
    domainSlugs: union(base.domainSlugs, other.domainSlugs),
    matchedPhrases: union(base.matchedPhrases, other.matchedPhrases),
    // Jeśli którekolwiek źródło jest tematyczne (np. zapytanie o frazę), pozycja jest istotna.
    requireRelevance: Boolean(base.requireRelevance && other.requireRelevance),
  };
}

/**
 * Deduplikacja w obrębie jednego przebiegu. Pozycje uznane za duplikaty, gdy mają
 * ten sam externalId, ten sam kanoniczny URL albo (tylko artykuły, source MEDIA)
 * ten sam odcisk tytułu.
 */
export function dedupMediaItems(items: MediaItem[]): MediaItem[] {
  const out: MediaItem[] = [];
  const byKey = new Map<string, number>();

  for (const item of items) {
    const keys = [`id:${item.externalId}`, `url:${urlKey(item.url)}`];
    if (item.sourceType === "MEDIA") {
      const fp = titleFingerprint(item.title);
      if (fp) keys.push(`title:${fp}`);
    }

    const existingIdx = keys.map((k) => byKey.get(k)).find((i) => i !== undefined);
    if (existingIdx === undefined) {
      out.push(item);
      for (const k of keys) byKey.set(k, out.length - 1);
    } else {
      out[existingIdx] = mergeMediaItems(out[existingIdx], item);
      for (const k of keys) if (!byKey.has(k)) byKey.set(k, existingIdx);
    }
  }
  return out;
}
