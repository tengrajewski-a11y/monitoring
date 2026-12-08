/**
 * Globalny filtr branż — odczyt po stronie serwera (strony, layout).
 * Zasady: `src/lib/domain-filter.ts`.
 */
import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { getDomains, type Viewer } from "./queries";
import {
  DOMAIN_FILTER_COOKIE,
  domainQueryFilters,
  parseDomainCookie,
  resolveDomainSelection,
  type ResolvedDomainFilter,
} from "./domain-filter";

/** Slugi z ciasteczka (niezweryfikowane względem zakresu) — memoizowane na żądanie. */
export const readDomainFilterCookie = cache(async (): Promise<string[]> => {
  const store = await cookies();
  return parseDomainCookie(store.get(DOMAIN_FILTER_COOKIE)?.value);
});

/** Dziedziny widoczne dla użytkownika — memoizowane na żądanie (layout + strona). */
export const getVisibleDomains = cache((viewer: Viewer) => getDomains(viewer));

export type VisibleDomain = Awaited<ReturnType<typeof getDomains>>[number];

export type PageDomainFilter = ResolvedDomainFilter & {
  /** Dziedziny widoczne dla użytkownika (do chipów, selektorów). */
  domains: VisibleDomain[];
  /** Dziedziny filtra globalnego (w kolejności dziedzin). */
  selected: VisibleDomain[];
  /** Dziedzina z URL (jeśli istnieje i jest widoczna). */
  urlDomain?: VisibleDomain;
  /** Filtry do przekazania do DAL (`domainSlug` albo `domainSlugs`). */
  query: { domainSlug?: string; domainSlugs?: string[] };
};

/**
 * Filtr dziedzin dla strony: parametr URL (`?dziedzina=`) ma pierwszeństwo
 * przed ciasteczkiem; ciasteczko przecinane z dziedzinami użytkownika.
 */
export async function getDomainFilter(viewer: Viewer, urlSlug?: string | null): Promise<PageDomainFilter> {
  const [domains, cookieSlugs] = await Promise.all([getVisibleDomains(viewer), readDomainFilterCookie()]);
  const resolved = resolveDomainSelection(
    urlSlug,
    cookieSlugs,
    domains.map((d) => d.slug),
  );
  return {
    ...resolved,
    domains,
    selected: domains.filter((d) => resolved.globalSlugs.includes(d.slug)),
    urlDomain: resolved.urlSlug ? domains.find((d) => d.slug === resolved.urlSlug) : undefined,
    query: domainQueryFilters(resolved),
  };
}
