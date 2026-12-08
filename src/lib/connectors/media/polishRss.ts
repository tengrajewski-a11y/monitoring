import type { MediaItem } from "../../types";
import { canonicalizeUrl, urlExternalId } from "./canonical";
import { RSS_FEEDS, envList, maxAgeDays, type FeedConfig, type FeedRegion, type MediaContext } from "./config";
import { errorMessage, fetchText, mapLimit, summarizeErrors } from "./http";
import { looksLikeFeed, parseFeed } from "./rss";
import { truncate } from "./text";
import { isFresh, type MediaConnector } from "./types";

/**
 * Media przez RSS/Atom (lista zweryfikowanych kanałów w `config.ts`) — dwa konektory:
 * "rss" (media polskie) i "rss-eu" (media i instytucje europejskie).
 * Kanały ogólne są filtrowane słowami kluczowymi dziedzin i frazami obserwowanymi
 * (pole `requireRelevance`), kanały branżowe trafiają w całości z domyślną dziedziną.
 * Konfiguracja bez zmiany kodu:
 *  - MEDIA_EXTRA_FEEDS — JSON z dodatkowymi kanałami (kształt FeedConfig),
 *  - MEDIA_FEEDS_DISABLED — lista id kanałów do wyłączenia (np. "onet,tvn24").
 */

export function parseFeedItems(xml: string, feed: FeedConfig): MediaItem[] {
  const parsed = parseFeed(xml);
  return parsed.entries.slice(0, 150).map((e) => {
    const url = canonicalizeUrl(e.link);
    return {
      platform: `rss:${feed.id}`,
      sourceType: "MEDIA" as const,
      externalId: urlExternalId(url),
      url,
      title: e.title,
      summary: truncate(e.summary, 600),
      author: e.author,
      publisher: feed.name,
      publishedAt: e.publishedAt,
      domainSlugs: feed.domains,
      requireRelevance: feed.filter,
      lang: feed.region === "eu" && !feed.id.endsWith("-pl") ? "en" : "pl",
      raw: { feed: feed.id, guid: e.guid, categories: e.categories.slice(0, 10) },
    };
  });
}

export function extraFeedsFromEnv(env: NodeJS.ProcessEnv): FeedConfig[] {
  const raw = env.MEDIA_EXTRA_FEEDS?.trim();
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as Partial<FeedConfig>[];
    return list
      .filter((f) => f && typeof f.id === "string" && typeof f.url === "string")
      .map((f) => ({
        id: String(f.id).replace(/[^a-z0-9-]/gi, "").toLowerCase(),
        name: f.name ?? String(f.id),
        url: String(f.url),
        domains: Array.isArray(f.domains) ? f.domains.map(String) : [],
        filter: f.filter !== false,
        region: f.region === "eu" ? ("eu" as const) : ("pl" as const),
      }));
  } catch {
    return [];
  }
}

export function configuredFeeds(env: NodeJS.ProcessEnv, region?: FeedRegion): FeedConfig[] {
  const disabled = new Set(envList("MEDIA_FEEDS_DISABLED", env).map((s) => s.toLowerCase()));
  return [...RSS_FEEDS, ...extraFeedsFromEnv(env)].filter(
    (f) => !disabled.has(f.id.toLowerCase()) && (!region || (f.region ?? "pl") === region),
  );
}

async function fetchFeed(feed: FeedConfig): Promise<MediaItem[]> {
  const { text } = await fetchText(feed.url, {
    headers: { Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.1" },
  });
  if (!looksLikeFeed(text)) throw new Error("odpowiedź nie jest kanałem RSS/Atom");
  return parseFeedItems(text, feed);
}

function rssConnector(region: FeedRegion): MediaConnector {
  return {
    id: region === "pl" ? "rss" : "rss-eu",
    label: region === "pl" ? "Polskie media (RSS)" : "Media europejskie (RSS)",
    sourceType: "MEDIA",
    checkConfig: () => null,
    async run(ctx: MediaContext) {
      const feeds = configuredFeeds(ctx.env, region);
      const errors: string[] = [];
      const batches = await mapLimit(feeds, 4, async (feed) => {
        try {
          return await fetchFeed(feed);
        } catch (err) {
          errors.push(`${feed.name}: ${errorMessage(err)}`);
          return [];
        }
      });
      const maxAge = maxAgeDays(ctx.env);
      const items = batches.flat().filter((i) => isFresh(i.publishedAt, ctx.now, maxAge));
      return {
        items,
        isFallback: false,
        errorMessage:
          errors.length > 0 && errors.length === feeds.length
            ? `Żaden kanał nie odpowiedział: ${summarizeErrors(errors)}`
            : summarizeErrors(errors),
      };
    },
  };
}

export const polishRssConnector = rssConnector("pl");
export const euRssConnector = rssConnector("eu");
