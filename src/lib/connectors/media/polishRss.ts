import type { MediaItem } from "../../types";
import { canonicalizeUrl, urlExternalId } from "./canonical";
import { EU_CONTEXT, RSS_FEEDS, envList, maxAgeDays, type FeedConfig, type FeedRegion, type MediaContext } from "./config";
import { errorMessage, fetchText, mapLimit, summarizeErrors } from "./http";
import { checkRobots, isBotChallenge } from "./robots";
import { looksLikeFeed, parseFeed } from "./rss";
import { looksLikeSitemap, parseNewsSitemap } from "./sitemap";
import { truncate } from "./text";
import { isFresh, type MediaConnector } from "./types";

/**
 * Media przez RSS/Atom oraz mapy Google News (news-sitemap) — lista zweryfikowanych źródeł
 * w `sources.ts`. Dwa konektory: "rss" (media polskie) i "rss-eu" (media i instytucje UE).
 * Kanały ogólne są filtrowane słowami kluczowymi dziedzin i frazami obserwowanymi
 * (pole `requireRelevance`), kanały branżowe trafiają w całości z domyślną dziedziną.
 *
 * Przed pobraniem kanału sprawdzamy robots.txt wydawcy; odmowa (Disallow, 401/403 na
 * robots.txt, strona-wyzwanie anty-botowe) = błąd kanału „blokada automatów” — nie
 * obchodzimy tego (taki wydawca powinien trafić do BLOCKED_SOURCES / Google News `site:`).
 *
 * Konfiguracja bez zmiany kodu:
 *  - MEDIA_EXTRA_FEEDS — JSON z dodatkowymi kanałami (kształt FeedConfig),
 *  - MEDIA_FEEDS_DISABLED — lista id kanałów do wyłączenia (np. "onet,tvn24"),
 *  - MEDIA_RESPECT_ROBOTS=0 — wyłącza sprawdzanie robots.txt (tylko diagnostyka; domyślnie włączone).
 */

function feedLang(feed: FeedConfig): string {
  return feed.lang ?? (feed.region === "eu" ? "en" : "pl");
}

function baseItem(feed: FeedConfig, link: string, title: string): Pick<MediaItem, "platform" | "sourceType" | "externalId" | "url" | "title" | "publisher" | "domainSlugs" | "requireRelevance" | "lang" | "region"> {
  const url = canonicalizeUrl(link);
  return {
    platform: `rss:${feed.id}`,
    sourceType: "MEDIA",
    externalId: urlExternalId(url),
    url,
    title,
    publisher: feed.name,
    domainSlugs: feed.domains,
    requireRelevance: feed.filter,
    lang: feedLang(feed),
    region: feed.region ?? "pl",
  };
}

/** Filtr `euOnly`: tylko wpisy z wyraźnym kontekstem unijnym/polskim. */
export function passesEuOnly(feed: FeedConfig, item: Pick<MediaItem, "title" | "summary">): boolean {
  return !feed.euOnly || EU_CONTEXT.test(`${item.title}\n${item.summary ?? ""}`);
}

export function parseFeedItems(xml: string, feed: FeedConfig): MediaItem[] {
  const parsed = parseFeed(xml);
  return parsed.entries
    .slice(0, 150)
    .map(
      (e): MediaItem => ({
        ...baseItem(feed, e.link, e.title),
        summary: truncate(e.summary, 600),
        author: e.author,
        publishedAt: e.publishedAt,
        raw: { feed: feed.id, guid: e.guid, categories: e.categories.slice(0, 10) },
      }),
    )
    .filter((i) => passesEuOnly(feed, i));
}

/** Wpisy z mapy Google News (tylko pozycje z tytułem `news:title`). */
export function parseSitemapItems(xml: string, feed: FeedConfig): MediaItem[] {
  const parsed = parseNewsSitemap(xml);
  if (parsed.kind !== "urlset") return [];
  return parsed.entries
    .filter((e) => e.title && /^https?:\/\//.test(e.url))
    .slice(0, 200)
    .map(
      (e): MediaItem => ({
        ...baseItem(feed, e.url, e.title!),
        publishedAt: e.publishedAt,
        lang: e.language?.slice(0, 2) || feedLang(feed),
        raw: { feed: feed.id, sitemap: true, keywords: e.keywords?.slice(0, 200) },
      }),
    )
    .filter((i) => passesEuOnly(feed, i));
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
        kind: f.kind === "sitemap" ? ("sitemap" as const) : ("rss" as const),
        euOnly: f.euOnly === true,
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

const ACCEPT_FEED = "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.1";

export async function fetchFeed(
  feed: FeedConfig,
  env: NodeJS.ProcessEnv = process.env,
  fetcher: typeof fetchText = fetchText,
): Promise<MediaItem[]> {
  if (env.MEDIA_RESPECT_ROBOTS !== "0") {
    const verdict = await checkRobots(feed.url, fetcher);
    if (!verdict.allowed) throw new Error(`blokada automatów: ${verdict.reason}`);
  }
  const { text } = await fetcher(feed.url, { headers: { Accept: ACCEPT_FEED } });
  if (looksLikeSitemap(text)) {
    const parsed = parseNewsSitemap(text);
    if (parsed.kind === "index" && parsed.sitemaps[0]) {
      // Indeks map: bierzemy pierwszą (najnowszą) podmapę.
      const sub = await fetcher(parsed.sitemaps[0], { headers: { Accept: ACCEPT_FEED } });
      return parseSitemapItems(sub.text, feed);
    }
    return parseSitemapItems(text, feed);
  }
  if (!looksLikeFeed(text)) {
    if (isBotChallenge(text)) throw new Error("blokada automatów: strona-wyzwanie anty-botowe zamiast kanału");
    throw new Error("odpowiedź nie jest kanałem RSS/Atom ani mapą news-sitemap");
  }
  return parseFeedItems(text, feed);
}

function rssConnector(region: FeedRegion): MediaConnector {
  return {
    id: region === "pl" ? "rss" : "rss-eu",
    label: region === "pl" ? "Polskie media (RSS / news-sitemap)" : "Media europejskie (RSS)",
    sourceType: "MEDIA",
    checkConfig: () => null,
    async run(ctx: MediaContext) {
      const feeds = configuredFeeds(ctx.env, region);
      const errors: string[] = [];
      let ok = 0;
      const batches = await mapLimit(feeds, 6, async (feed) => {
        try {
          const items = await fetchFeed(feed, ctx.env);
          ok++;
          return items;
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
        note: `${ok}/${feeds.length} kanałów odpowiedziało`,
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
