import type { MediaItem } from "../../types";
import { canonicalizeUrl } from "./canonical";
import { domainQueryTerms, envInt, maxAgeDays, orQuery, type MediaContext } from "./config";
import { errorMessage, fetchText, mapLimit, summarizeErrors } from "./http";
import { looksLikeFeed, parseFeed } from "./rss";
import { truncate } from "./text";
import { isFresh, type MediaConnector } from "./types";

/**
 * Google News RSS — wyszukiwanie w polskim wydaniu (hl=pl&gl=PL&ceid=PL:pl).
 * Jedno zapytanie (OR) na dziedzinę + jedno na każdą aktywną frazę obserwowaną.
 *
 * Uwaga prawna: stopka kanału zastrzega użycie "solely ... within a personal feed
 * reader for personal, non-commercial use" — patrz docs/media-sources.md.
 * Linki prowadzą do przekierowań news.google.com (nie do adresu wydawcy).
 */

const BASE = "https://news.google.com/rss/search";

export function buildGoogleNewsUrl(query: string): string {
  const params = new URLSearchParams({ q: query, hl: "pl", gl: "PL", ceid: "PL:pl" });
  return `${BASE}?${params.toString()}`;
}

/** Usuwa z tytułu doklejoną nazwę wydawcy ("Tytuł - Rzeczpospolita"). */
export function stripPublisherSuffix(title: string, publisher?: string): string {
  if (!publisher) return title;
  const suffix = ` - ${publisher}`;
  return title.endsWith(suffix) ? title.slice(0, -suffix.length).trim() : title;
}

export type GoogleNewsQuery = {
  query: string;
  domainSlugs: string[];
  matchedPhrases: string[];
};

export function parseGoogleNewsFeed(xml: string, q: GoogleNewsQuery): MediaItem[] {
  const feed = parseFeed(xml);
  return feed.entries.map((e) => {
    const publisher = e.sourceName;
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
      raw: { query: q.query, guid: e.guid, link: e.link, source: { name: e.sourceName, url: e.sourceUrl } },
    };
  });
}

export function googleNewsQueries(ctx: MediaContext): GoogleNewsQuery[] {
  const window = `when:${Math.min(maxAgeDays(ctx.env), 7)}d`;
  const maxPhrases = envInt("GOOGLE_NEWS_MAX_PHRASES", 30, ctx.env);
  const queries: GoogleNewsQuery[] = ctx.domains.map((d) => ({
    query: `${orQuery(domainQueryTerms(d))} ${window}`,
    domainSlugs: [d.slug],
    matchedPhrases: [],
  }));
  const seen = new Set<string>();
  for (const p of ctx.phrases) {
    const key = p.phrase.toLowerCase();
    if (seen.has(key) || seen.size >= maxPhrases) continue;
    seen.add(key);
    queries.push({
      query: `"${p.phrase}" ${window}`,
      domainSlugs: p.domainSlug ? [p.domainSlug] : [],
      matchedPhrases: [p.phrase],
    });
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
        const { text } = await fetchText(buildGoogleNewsUrl(q.query), {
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
