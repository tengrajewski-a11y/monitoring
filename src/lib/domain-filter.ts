/**
 * Globalny filtr branż (dziedzin) — część czysta (bez I/O), wspólna dla
 * serwera i testów. Odczyt ciasteczka: `domain-filter.server.ts`,
 * zapis: Server Action `src/app/actions/domain-filter.ts`.
 *
 * Zasady:
 *  - wybór zapisany w ciasteczku `omni-branze` (lista slugów po przecinku),
 *  - parametr URL `?dziedzina=` ma pierwszeństwo przed ciasteczkiem (linki
 *    z kart dziedzin, udostępnione adresy działają jak dotąd),
 *  - slugi z ciasteczka spoza dziedzin widocznych dla użytkownika są
 *    pomijane (klient nie „poszerzy” zakresu; nieaktualne wpisy nie psują filtra),
 *  - filtr zawsze ZAWĘŻA (AND z zakresem widoczności w DAL), nigdy nie poszerza.
 */

export const DOMAIN_FILTER_COOKIE = "omni-branze";
export const DOMAIN_FILTER_MAX_AGE = 60 * 60 * 24 * 365;

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,99}$/;
const MAX_SLUGS = 24;

/** Parsuje wartość ciasteczka (niezaufaną) na unikalną listę poprawnych slugów. */
export function parseDomainCookie(value: string | null | undefined): string[] {
  if (!value) return [];
  let raw = value;
  try {
    raw = decodeURIComponent(value);
  } catch {
    /* niepoprawne kodowanie — używamy surowej wartości */
  }
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const s = part.trim().toLowerCase();
    if (SLUG_RE.test(s) && !out.includes(s)) out.push(s);
    if (out.length >= MAX_SLUGS) break;
  }
  return out;
}

export function serializeDomainCookie(slugs: readonly string[]): string {
  return parseDomainCookie(slugs.join(",")).join(",");
}

export type DomainFilterSource = "url" | "global" | "none";

export type ResolvedDomainFilter = {
  /** Skąd pochodzi zawężenie: parametr URL, filtr globalny albo brak. */
  source: DomainFilterSource;
  /** Dziedzina z parametru URL (pojedyncza; nadpisuje filtr globalny). */
  urlSlug?: string;
  /** Aktywne slugi filtra globalnego (już przecięte z dziedzinami widocznymi). */
  globalSlugs: string[];
  /** Slugi faktycznie zawężające zapytania (URL albo globalne). */
  applied: string[];
};

/**
 * Łączy parametr URL z ciasteczkiem. `visibleSlugs` — dziedziny widoczne dla
 * użytkownika (aktywne i w jego zakresie).
 */
export function resolveDomainSelection(
  urlSlug: string | null | undefined,
  cookieSlugs: readonly string[],
  visibleSlugs: readonly string[],
): ResolvedDomainFilter {
  const visible = new Set(visibleSlugs);
  const globalSlugs = cookieSlugs.filter((s) => visible.has(s));
  // Wszystkie widoczne zaznaczone = brak zawężenia (prościej i bez zbędnego JOIN-a).
  const effectiveGlobal = globalSlugs.length > 0 && globalSlugs.length < visible.size ? globalSlugs : [];
  const url = urlSlug?.trim() || undefined;
  if (url) return { source: "url", urlSlug: url, globalSlugs: effectiveGlobal, applied: [url] };
  if (effectiveGlobal.length) return { source: "global", globalSlugs: effectiveGlobal, applied: effectiveGlobal };
  return { source: "none", globalSlugs: [], applied: [] };
}

/** Filtry dziedziny do przekazania do DAL: pojedynczy slug z URL albo lista z filtra globalnego. */
export function domainQueryFilters(f: ResolvedDomainFilter): { domainSlug?: string; domainSlugs?: string[] } {
  if (f.source === "url") return { domainSlug: f.urlSlug };
  if (f.source === "global") return { domainSlugs: f.globalSlugs };
  return {};
}
