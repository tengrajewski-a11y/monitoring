import type { MediaItem } from "../../types";
import { canonicalizeUrl } from "./canonical";
import {
  GOOGLE_NEWS_SITES,
  domainEuQueryTerms,
  domainQueryTerms,
  envInt,
  maxAgeDays,
  orQuery,
  phraseInRegion,
  type FeedRegion,
  type MediaContext,
} from "./config";
import { errorMessage, fetchText, mapLimit, summarizeErrors } from "./http";
import { looksLikeFeed, parseFeed } from "./rss";
import { truncate } from "./text";
import { isFresh, type MediaConnector } from "./types";

/**
 * Google News RSS — wyszukiwanie w polskim wydaniu (hl=pl&gl=PL&ceid=PL:pl) oraz
 * w wydaniu anglojęzycznym (hl=en-GB&gl=BE&ceid=BE:en) dla tematów unijnych.
 * Zapytania na przebieg:
 *  - jedno (OR) na dziedzinę po polsku + jedno po angielsku (terminy unijne),
 *  - po jednym na dziedzinę i region dla wydawców z GOOGLE_NEWS_SITES (`site:pap.pl OR …`),
 *  - jedno na każdą aktywną frazę obserwowaną (wariant wg WatchPhrase.region: pl / eu / all).
 *
 * Uwaga prawna: stopka kanału zastrzega użycie "solely ... within a personal feed
 * reader for personal, non-commercial use" — patrz docs/media-sources.md.
 * Linki prowadzą do przekierowań news.google.com (nie do adresu wydawcy).
 */

const BASE = "https://news.google.com/rss/search";

const EDITIONS: Record<FeedRegion, { hl: string; gl: string; ceid: string }> = {
  pl: { hl: "pl", gl: "PL", ceid: "PL:pl" },
  eu: { hl: "en-GB", gl: "BE", ceid: "BE:en" },
};

export function buildGoogleNewsUrl(query: string, region: FeedRegion = "pl"): string {
  const params = new URLSearchParams({ q: query, ...EDITIONS[region] });
  return `${BASE}?${params.toString()}`;
}

/** Usuwa z tytułu doklejoną nazwę wydawcy ("Tytuł - Rzeczpospolita"). */
export function stripPublisherSuffix(title: string, publisher?: string): string {
  if (!publisher) return title;
  const suffix = ` - ${publisher}`;
  return title.endsWith(suffix) ? title.slice(0, -suffix.length).trim() : title;
}

/** Wydawca z końcówki tytułu ("Tytuł - Wydawca"), gdy brak elementu <source>. */
export function publisherFromTitle(title: string): string | undefined {
  const idx = title.lastIndexOf(" - ");
  if (idx <= 0) return undefined;
  const tail = title.slice(idx + 3).trim();
  return tail.length > 0 && tail.length <= 60 ? tail : undefined;
}

export type GoogleNewsQuery = {
  query: string;
  region: FeedRegion;
  domainSlugs: string[];
  matchedPhrases: string[];
};

export function parseGoogleNewsFeed(xml: string, q: GoogleNewsQuery): MediaItem[] {
  const feed = parseFeed(xml);
  return feed.entries.map((e) => {
    const publisher = e.sourceName?.trim() || publisherFromTitle(e.title);
    const title = stripPublisherSuffix(e.title, publisher);
    const guid = e.guid?.trim() || canonicalizeUrl(e.link);
    // Opis w Google News to tylko powtórzony tytuł + nazwa wydawcy — nie zapisujemy go.
    const summary = e.summary && !e.summary.startsWith(title.slice(0, 30)) ? truncate(e.summary, 600) : undefined;
    return {
      platform: "google-news",
      sourceType: "MEDIA" as const,
      externalId: `gn:${guid}`,
      url: canonicalizeUrl(e.link),
      title,
      summary,
      publisher,
      publishedAt: e.publishedAt,
      domainSlugs: q.domainSlugs,
      matchedPhrases: q.matchedPhrases,
      requireRelevance: false,
      lang: q.region === "pl" ? "pl" : "en",
      raw: { query: q.query, region: q.region, guid: e.guid, link: e.link, source: { name: e.sourceName, url: e.sourceUrl } },
    };
  });
}

export function googleNewsQueries(ctx: MediaContext): GoogleNewsQuery[] {
  const window = `when:${Math.min(maxAgeDays(ctx.env), 7)}d`;
  const maxPhrases = envInt("GOOGLE_NEWS_MAX_PHRASES", 30, ctx.env);
  const withEu = ctx.env.GOOGLE_NEWS_EU !== "0";
  const withSites = ctx.env.GOOGLE_NEWS_SITES !== "0";
  const queries: GoogleNewsQuery[] = [];

  for (const d of ctx.domains) {
    const pl = domainQueryTerms(d);
    queries.push({ query: `${orQuery(pl)} ${window}`, region: "pl", domainSlugs: [d.slug], matchedPhrases: [] });
    const eu = domainEuQueryTerms(d);
    if (withEu && eu.length > 0) {
      queries.push({ query: `${orQuery(eu)} ${window}`, region: "eu", domainSlugs: [d.slug], matchedPhrases: [] });
    }
    if (withSites) {
      for (const region of ["pl", "eu"] as const) {
        const terms = region === "pl" ? pl : eu;
        const sites = GOOGLE_NEWS_SITES.filter((s) => s.region === region).map((s) => `site:${s.site}`);
        if (terms.length === 0 || sites.length === 0 || (region === "eu" && !withEu)) continue;
        queries.push({
          query: `(${orQuery(terms)}) (${sites.join(" OR ")}) ${window}`,
          region,
          domainSlugs: [d.slug],
          matchedPhrases: [],
        });
      }
    }
  }

  const seen = new Set<string>();
  for (const p of ctx.phrases) {
    for (const region of ["pl", "eu"] as const) {
      if (!phraseInRegion(p, region) || (region === "eu" && !withEu)) continue;
      const key = `${region}:${p.phrase.toLowerCase()}`;
      if (seen.has(key) || seen.size >= maxPhrases) continue;
      seen.add(key);
      queries.push({
        query: `"${p.phrase}" ${window}`,
        region,
        domainSlugs: p.domainSlug ? [p.domainSlug] : [],
        matchedPhrases: [p.phrase],
      });
    }
  }
  return queries;
}

export const googleNewsConnector: MediaConnector = {
  id: "google-news",
  label: "Google News (RSS)",
  sourceType: "MEDIA",
  checkConfig: () => null,
  async run(ctx) {
    const queries = googleNewsQueries(ctx);
    const errors: string[] = [];
    const perQueryLimit = envInt("GOOGLE_NEWS_MAX_ITEMS_PER_QUERY", 60, ctx.env);

    const batches = await mapLimit(queries, 3, async (q) => {
      try {
        const { text } = await fetchText(buildGoogleNewsUrl(q.query, q.region), {
          headers: { Accept: "application/rss+xml, application/xml;q=0.9" },
        });
        if (!looksLikeFeed(text)) throw new Error("odpowiedź nie jest kanałem RSS");
        return parseGoogleNewsFeed(text, q).slice(0, perQueryLimit);
      } catch (err) {
        errors.push(`${q.query}: ${errorMessage(err)}`);
        return [];
      }
    });

    const maxAge = maxAgeDays(ctx.env);
    const items = batches.flat().filter((i) => isFresh(i.publishedAt, ctx.now, maxAge));
    return {
      items,
      isFallback: false,
      errorMessage: errors.length === queries.length && queries.length > 0
        ? `Google News niedostępny: ${summarizeErrors(errors)}`
        : summarizeErrors(errors),
    };
  },
};
