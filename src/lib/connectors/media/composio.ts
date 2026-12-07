import type { MediaItem, MediaMetrics, MediaSourceType } from "../../types";
import { canonicalizeUrl, sha1, urlExternalId } from "./canonical";
import {
  domainHashtags,
  domainQueryTerms,
  envInt,
  envList,
  maxAgeDays,
  orQuery,
  type MediaContext,
} from "./config";
import { HttpError, errorMessage, fetchText, summarizeErrors } from "./http";
import { titleFromText, truncate } from "./text";
import { isFresh, skipped, type MediaConnector } from "./types";
import { xSearchToItems, type XRecentSearchResponse } from "./x";
import { youtubeSearchToItems, type YouTubeSearchResponse } from "./youtube";

/**
 * Composio (composio.dev) — wykonywanie narzędzi z katalogu Composio przez REST API:
 *
 *   POST {COMPOSIO_BASE_URL}/tools/execute/{TOOL_SLUG}
 *   nagłówki: x-api-key: COMPOSIO_API_KEY, Content-Type: application/json
 *   body: { arguments: {...}, user_id?: string, connected_account_id?: string }
 *   odpowiedź 200: { data: <wynik narzędzia>, error: string|null, successful: boolean, log_id: string }
 *   odpowiedź 4xx/5xx: { error: { message, code, slug, status, request_id, suggested_fix } }
 *
 * (docs.composio.dev → API reference → Tools → "Execute tool", odczyt 7.12.2026; domyślnie
 * używamy v3.1 — pominięte `version` = najnowsza wersja narzędzia.)
 *
 * Slugi i schematy wejścia/wyjścia zweryfikowano 7.12.2026 w katalogu Composio
 * (COMPOSIO_GET_TOOL_SCHEMAS). Każdy slug można nadpisać zmienną COMPOSIO_SLUG_<ID>,
 * np. COMPOSIO_SLUG_FACEBOOK=JUST_ONE_API_FACEBOOK_SEARCH_POST.
 *
 * KONTROLA KOSZTÓW:
 *  - COMPOSIO_MAX_REQUESTS_PER_RUN (domyślnie 8) — twardy limit wywołań na przebieg,
 *    dzielony równo między włączone narzędzia (COMPOSIO_MAX_REQUESTS_<ID> nadpisuje udział),
 *  - COMPOSIO_MAX_COST_USD (domyślnie "0.01") — `max_cost_usd` dla narzędzi GETANYAPI
 *    (bramka odrzuca żądanie bez opłaty, gdy cena przekracza limit),
 *  - klucz idempotencji (GETANYAPI) = hash(slug + argumenty + godzina) — powtórzony
 *    przebieg w tej samej godzinie nie jest ponownie rozliczany,
 *  - brak automatycznych ponowień płatnych wywołań,
 *  - narzędzia domyślnie włączone: COMPOSIO_TOOLS="x,facebook,linkedin,news"
 *    (opcjonalne: tiktok, instagram, youtube).
 *
 * KONTA: X i YouTube wymagają konta połączonego w Composio (OAuth) — wskazanego przez
 * COMPOSIO_USER_ID (user_id) lub COMPOSIO_ACCOUNT_<ID> (connected_account_id).
 * Narzędzia dostawców danych (JUST_ONE_API, GETANYAPI, SERPER) domyślnie działają na
 * „instant account” Composio (rozliczane z portfela Composio); COMPOSIO_ACCOUNT_<ID>
 * pozwala wskazać własne połączone konto, a wartość "user" — rozwiązanie po user_id.
 */

export const COMPOSIO_DEFAULT_BASE_URL = "https://backend.composio.dev/api/v3.1";

export type ComposioToolId = "x" | "facebook" | "linkedin" | "news" | "tiktok" | "instagram" | "youtube";

export const COMPOSIO_DEFAULT_TOOLS: ComposioToolId[] = ["x", "facebook", "linkedin", "news"];

/** Zapytanie wyszukiwania wysyłane do narzędzia. */
export type ComposioQuery = {
  /** Tekst zapytania (słowo kluczowe / fraza / hashtag bez #). */
  query: string;
  domainSlugs: string[];
  matchedPhrases: string[];
  /** "phrase" — fraza obserwowana (priorytet), "domain" — zapytanie dziedzinowe. */
  origin: "phrase" | "domain";
};

export type ComposioToolDef = {
  id: ComposioToolId;
  label: string;
  /** Slug narzędzia w katalogu Composio (zweryfikowany 7.12.2026). */
  defaultSlug: string;
  /** Platforma zapisywana w MonitoringItem.platform. */
  platform: string;
  sourceType: MediaSourceType;
  /** Narzędzie wymaga konta użytkownika połączonego w Composio (OAuth). */
  needsUserAccount: boolean;
  /** Narzędzie przyjmuje klucz idempotencji i limit kosztu (bramka GETANYAPI). */
  paidGateway: boolean;
  /** Buduje listę zapytań (w kolejności priorytetu) z kontekstu przebiegu. */
  queries(ctx: MediaContext): ComposioQuery[];
  buildArgs(q: ComposioQuery, ctx: MediaContext): Record<string, unknown>;
  /** Mapuje `data` z odpowiedzi Composio na wzmianki. */
  map(data: unknown, q: ComposioQuery, now: Date): MediaItem[];
};

// --- Pomocnicze ---------------------------------------------------------------

type Rec = Record<string, unknown>;

function isRec(v: unknown): v is Rec {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

function num(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
  return undefined;
}

/** Pierwsza niepusta wartość spośród ścieżek (np. "author.name"). */
function pick(obj: Rec, paths: string[]): unknown {
  for (const path of paths) {
    let cur: unknown = obj;
    for (const key of path.split(".")) {
      cur = isRec(cur) ? cur[key] : undefined;
    }
    if (cur !== undefined && cur !== null && cur !== "") return cur;
  }
  return undefined;
}

/** Czas uniksowy w sekundach lub milisekundach albo tekst ISO → Date. */
export function parseTimestamp(v: unknown): Date | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v === "number" || (typeof v === "string" && /^\d{9,13}(\.\d+)?$/.test(v.trim()))) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return undefined;
    return new Date(n > 1e12 ? n : n * 1000);
  }
  if (typeof v === "string") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  return undefined;
}

/**
 * Daty Serpera bywają względne ("2 hours ago", "3 days ago", "1 week ago") albo
 * w postaci "Dec 5, 2026". Zwraca przybliżoną datę publikacji.
 */
export function parseRelativeDate(input: string | undefined, now: Date): Date | undefined {
  const s = input?.trim().toLowerCase();
  if (!s) return undefined;
  const m = s.match(/^(\d+)\s*(second|sec|minute|min|hour|hr|day|week|month|year)s?\s+ago$/);
  if (m) {
    const n = Number(m[1]);
    const unit = m[2];
    const ms =
      unit.startsWith("sec") ? 1e3 :
      unit.startsWith("min") ? 60e3 :
      unit === "hour" || unit === "hr" ? 3600e3 :
      unit === "day" ? 86400e3 :
      unit === "week" ? 7 * 86400e3 :
      unit === "month" ? 30 * 86400e3 : 365 * 86400e3;
    return new Date(now.getTime() - n * ms);
  }
  if (/^yesterday$/.test(s)) return new Date(now.getTime() - 86400e3);
  const d = new Date(input!.trim());
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function cleanMetrics(m: MediaMetrics): MediaMetrics | undefined {
  const out: MediaMetrics = {};
  for (const [k, v] of Object.entries(m) as [keyof MediaMetrics, number | undefined][]) {
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Hashtag z frazy: "Ministerstwo Zdrowia" -> "ministerstwozdrowia". */
export function toHashtag(phrase: string): string {
  return phrase.replace(/^#/, "").replace(/[^\p{L}\p{N}_]+/gu, "").toLowerCase();
}

/**
 * Wyniki bramki GETANYAPI (AnyAPI): `data` = { output: { found, data: {...} }, cost_usd, provider, items, replayed }.
 * Zwraca wewnętrzny obiekt `output.data` (z polami posts / videos / nextCursor).
 */
export function anyApiPayload(data: unknown): Rec | undefined {
  if (!isRec(data)) return undefined;
  const output = data.output;
  if (isRec(output)) {
    if (isRec(output.data)) return output.data;
    if (output.found === false) return {};
    // Wynik przekształcony parametrem jq albo inny kształt — samo `output`.
    return output;
  }
  return isRec(data.data) ? data.data : data;
}

/** Koszt rozliczony przez bramkę AnyAPI (USD), jeśli podany. */
export function anyApiCost(data: unknown): number | undefined {
  return isRec(data) ? num(data.cost_usd) : undefined;
}

// --- Zapytania -----------------------------------------------------------------

function phraseQueries(ctx: MediaContext): ComposioQuery[] {
  const seen = new Set<string>();
  const out: ComposioQuery[] = [];
  for (const p of ctx.phrases) {
    const key = p.phrase.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      query: p.phrase,
      domainSlugs: p.domainSlug ? [p.domainSlug] : [],
      matchedPhrases: [p.phrase],
      origin: "phrase",
    });
  }
  return out;
}

/** Zapytania: najpierw frazy obserwowane, potem po jednym na dziedzinę. */
function keywordQueries(ctx: MediaContext, domainQuery: (d: MediaContext["domains"][number]) => string | null) {
  const out = phraseQueries(ctx);
  for (const d of ctx.domains) {
    const q = domainQuery(d);
    if (q) out.push({ query: q, domainSlugs: [d.slug], matchedPhrases: [], origin: "domain" });
  }
  return out;
}

function quoteIfSpaced(s: string): string {
  return /\s/.test(s) ? `"${s.replace(/"/g, "")}"` : s;
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function maxCostUsd(ctx: MediaContext): string {
  const raw = ctx.env.COMPOSIO_MAX_COST_USD?.trim();
  return raw && /^\d+(\.\d+)?$/.test(raw) && Number(raw) > 0 ? raw : "0.01";
}

// --- Definicje narzędzi ----------------------------------------------------------

export const COMPOSIO_TOOLS: Record<ComposioToolId, ComposioToolDef> = {
  /**
   * X (Twitter) — TWITTER_RECENT_SEARCH (X API v2 recent search, ostatnie 7 dni).
   * Wymaga połączonego konta X w Composio. Wynik `data` ma kształt odpowiedzi X API v2
   * ({ data: Tweet[], includes: { users }, meta }) — mapowanie jak w konektorze x.ts,
   * te same externalId ("x:<id>"), więc wpisy z obu dróg się deduplikują.
   */
  x: {
    id: "x",
    label: "X / Twitter (Composio)",
    defaultSlug: "TWITTER_RECENT_SEARCH",
    platform: "x",
    sourceType: "SOCIAL",
    needsUserAccount: true,
    paidGateway: false,
    queries: (ctx) =>
      keywordQueries(ctx, (d) => `(${orQuery(domainQueryTerms(d).slice(0, 4))}) lang:pl`).map((q) => ({
        ...q,
        query: `${q.origin === "phrase" ? quoteIfSpaced(q.query) : q.query} -is:retweet`,
      })),
    buildArgs: (q, ctx) => ({
      query: q.query.slice(0, 512),
      max_results: Math.min(100, Math.max(10, envInt("COMPOSIO_X_MAX_RESULTS", 10, ctx.env))),
      sort_order: "recency",
      tweet_fields: ["created_at", "public_metrics", "lang", "author_id"],
      expansions: ["author_id"],
    }),
    map: (data, q) =>
      xSearchToItems((isRec(data) ? data : {}) as XRecentSearchResponse, {
        query: q.query,
        domainSlugs: q.domainSlugs,
        matchedPhrases: q.matchedPhrases,
      }).map((i) => ({ ...i, raw: { ...(i.raw as Rec), via: "composio" } })),
  },

  /**
   * Facebook — JUST_ONE_API_FACEBOOK_SEARCH_POST (publiczne posty wg słowa kluczowego,
   * zakres dat yyyy-MM-dd; ~0,029 USD za wywołanie).
   * ZAŁOŻENIE MAPOWANIA: schemat wyjścia Composio opisuje tylko kopertę
   * `{ code, data, message, requestId, recordTime }` — `data` jest nieopisane. Mapper
   * szuka listy postów w data / data.results / data.posts / data.items / data.data
   * i tolerancyjnie odczytuje pola (post_id|id, message|text, url|post_url|link,
   * author.name|author_name, timestamp|creation_time|created_time, reactions_count…).
   * Do weryfikacji na pierwszej odpowiedzi produkcyjnej (pole `raw` zachowuje oryginał).
   */
  facebook: {
    id: "facebook",
    label: "Facebook (Composio / JustOneAPI)",
    defaultSlug: "JUST_ONE_API_FACEBOOK_SEARCH_POST",
    platform: "facebook",
    sourceType: "SOCIAL",
    needsUserAccount: false,
    paidGateway: false,
    queries: (ctx) => keywordQueries(ctx, (d) => domainQueryTerms(d)[0] ?? null),
    buildArgs: (q, ctx) => {
      const days = Math.min(maxAgeDays(ctx.env), 7);
      return {
        keyword: q.query,
        start_date: isoDate(new Date(ctx.now.getTime() - days * 86400e3)),
        end_date: isoDate(ctx.now),
      };
    },
    map: (data, q) => mapFacebookPosts(data, q),
  },

  /**
   * LinkedIn — GETANYAPI_LINKEDIN_SEARCH_POSTS (publiczne posty; ~0,8–4 USD / 1000 wywołań).
   * Wyjście (schemat Composio): data.output.data.posts[] = { id, url, text, authorName,
   * authorUrl, createdUtc, commentCount, reactionCount }, data.cost_usd.
   * ZAŁOŻENIE: createdUtc to czas uniksowy w sekundach (wartości > 1e12 traktujemy jako ms).
   */
  linkedin: {
    id: "linkedin",
    label: "LinkedIn (Composio / AnyAPI)",
    defaultSlug: "GETANYAPI_LINKEDIN_SEARCH_POSTS",
    platform: "linkedin",
    sourceType: "SOCIAL",
    needsUserAccount: false,
    paidGateway: true,
    queries: (ctx) => keywordQueries(ctx, (d) => domainQueryTerms(d)[0] ?? null),
    buildArgs: (q, ctx) => ({
      query: q.query,
      date_posted: "last-week",
      max_cost_usd: maxCostUsd(ctx),
    }),
    map: (data, q) => {
      const posts = anyApiPayload(data)?.posts;
      if (!Array.isArray(posts)) return [];
      return posts.filter(isRec).flatMap((p): MediaItem[] => {
        const id = str(p.id);
        const url = str(p.url);
        const text = str(p.text) ?? "";
        if (!id || !url || !text) return [];
        const author = str(p.authorName);
        return [
          {
            platform: "linkedin",
            sourceType: "SOCIAL",
            externalId: `linkedin:${id}`,
            url: canonicalizeUrl(url),
            title: titleFromText(text),
            summary: truncate(text, 1000),
            author,
            publisher: "LinkedIn",
            publishedAt: parseTimestamp(p.createdUtc),
            metrics: cleanMetrics({ reactions: num(p.reactionCount), comments: num(p.commentCount) }),
            domainSlugs: q.domainSlugs,
            matchedPhrases: q.matchedPhrases,
            requireRelevance: false,
            raw: { id, authorUrl: str(p.authorUrl), query: q.query, via: "composio" },
          },
        ];
      });
    },
  },

  /**
   * Google News przez Serper — SERPER_SEARCH_NEWS (~0,001 USD / zapytanie).
   * Wyjście: data.articles[] = { title, link, source, date, snippet, position }.
   * Linki prowadzą bezpośrednio do wydawcy (w odróżnieniu od RSS Google News),
   * więc deduplikują się z kanałami RSS po kanonicznym URL.
   */
  news: {
    id: "news",
    label: "Google News przez Serper (Composio)",
    defaultSlug: "SERPER_SEARCH_NEWS",
    platform: "serper-news",
    sourceType: "MEDIA",
    needsUserAccount: false,
    paidGateway: false,
    queries: (ctx) => keywordQueries(ctx, (d) => orQuery(domainQueryTerms(d).slice(0, 3))),
    buildArgs: (q) => ({
      query: q.origin === "phrase" ? quoteIfSpaced(q.query) : q.query,
      country_code: "pl",
      language_code: "pl",
      time_filter: "week",
    }),
    map: (data, q, now) => mapSerperNews(data, q, now),
  },

  /**
   * TikTok — GETANYAPI_TIKTOK_SEARCH_KEYWORD (opcjonalne).
   * Wyjście: data.output.data.videos[] = { id, url, caption, author, authorName, createdUtc,
   * views, likes, comments, shares }.
   */
  tiktok: {
    id: "tiktok",
    label: "TikTok (Composio / AnyAPI)",
    defaultSlug: "GETANYAPI_TIKTOK_SEARCH_KEYWORD",
    platform: "tiktok",
    sourceType: "SOCIAL",
    needsUserAccount: false,
    paidGateway: true,
    queries: (ctx) => keywordQueries(ctx, (d) => domainQueryTerms(d)[0] ?? null),
    buildArgs: (q, ctx) => ({
      query: q.query,
      date_posted: 7,
      sort_by: "date-posted",
      max_cost_usd: maxCostUsd(ctx),
    }),
    map: (data, q) => {
      const videos = anyApiPayload(data)?.videos;
      if (!Array.isArray(videos)) return [];
      return videos.filter(isRec).flatMap((v): MediaItem[] => {
        const id = str(v.id);
        const caption = str(v.caption) ?? "";
        if (!id) return [];
        const handle = str(v.author);
        const url = str(v.url) ?? (handle ? `https://www.tiktok.com/@${handle}/video/${id}` : undefined);
        if (!url) return [];
        const name = str(v.authorName);
        return [
          {
            platform: "tiktok",
            sourceType: "SOCIAL",
            externalId: `tiktok:${id}`,
            url: canonicalizeUrl(url),
            title: titleFromText(caption || `TikTok @${handle ?? id}`),
            summary: truncate(caption, 1000),
            author: name && handle ? `${name} (@${handle})` : name ?? (handle ? `@${handle}` : undefined),
            publisher: "TikTok",
            publishedAt: parseTimestamp(v.createdUtc),
            metrics: cleanMetrics({
              views: num(v.views),
              likes: num(v.likes),
              comments: num(v.comments),
              shares: num(v.shares),
            }),
            domainSlugs: q.domainSlugs,
            matchedPhrases: q.matchedPhrases,
            requireRelevance: false,
            raw: { id, query: q.query, via: "composio" },
          },
        ];
      });
    },
  },

  /**
   * Instagram — GETANYAPI_INSTAGRAM_HASHTAG_RECENT_POSTS (opcjonalne; hashtagi, nie pełny tekst).
   * Wyjście: data.output.data.posts[] = { id, shortcode, url, caption, username, displayName,
   * createdUtc, likes, comments }. Zapytania: hashtagi dziedzin + hashtagi z fraz.
   */
  instagram: {
    id: "instagram",
    label: "Instagram (Composio / AnyAPI)",
    defaultSlug: "GETANYAPI_INSTAGRAM_HASHTAG_RECENT_POSTS",
    platform: "instagram",
    sourceType: "SOCIAL",
    needsUserAccount: false,
    paidGateway: true,
    queries: (ctx) =>
      keywordQueries(ctx, (d) => domainHashtags(d)[0] ?? null)
        .map((q) => ({ ...q, query: toHashtag(q.query) }))
        .filter((q) => q.query.length >= 2),
    buildArgs: (q, ctx) => ({ hashtag: q.query, max_cost_usd: maxCostUsd(ctx) }),
    map: (data, q) => {
      const posts = anyApiPayload(data)?.posts;
      if (!Array.isArray(posts)) return [];
      return posts.filter(isRec).flatMap((p): MediaItem[] => {
        const id = str(p.id);
        const shortcode = str(p.shortcode);
        const url = str(p.url) ?? (shortcode ? `https://www.instagram.com/p/${shortcode}/` : undefined);
        if (!id || !url || p.private === true) return [];
        const caption = str(p.caption) ?? "";
        const username = str(p.username);
        const name = str(p.displayName);
        return [
          {
            platform: "instagram",
            sourceType: "SOCIAL",
            externalId: `instagram:${id}`,
            url: canonicalizeUrl(url),
            title: titleFromText(caption || `Instagram #${q.query}`),
            summary: truncate(caption, 1000),
            author: name && username ? `${name} (@${username})` : username ? `@${username}` : name,
            publisher: "Instagram",
            publishedAt: parseTimestamp(p.createdUtc),
            metrics: cleanMetrics({ likes: num(p.likes), comments: num(p.comments) }),
            domainSlugs: q.domainSlugs,
            matchedPhrases: q.matchedPhrases,
            requireRelevance: false,
            raw: { id, shortcode, hashtag: q.query, via: "composio" },
          },
        ];
      });
    },
  },

  /**
   * YouTube — YOUTUBE_SEARCH_YOU_TUBE (opcjonalne; wymaga połączonego konta Google w Composio).
   * Wyjście = odpowiedź YouTube Data API search.list ({ items: [{ id: { videoId }, snippet }] }).
   */
  youtube: {
    id: "youtube",
    label: "YouTube (Composio)",
    defaultSlug: "YOUTUBE_SEARCH_YOU_TUBE",
    platform: "youtube",
    sourceType: "SOCIAL",
    needsUserAccount: true,
    paidGateway: false,
    queries: (ctx) => keywordQueries(ctx, (d) => orQuery(domainQueryTerms(d).slice(0, 3))),
    buildArgs: (q, ctx) => ({
      q: q.origin === "phrase" ? quoteIfSpaced(q.query) : q.query,
      part: "snippet",
      type: "video",
      order: "date",
      maxResults: 25,
      regionCode: "PL",
      relevanceLanguage: "pl",
      publishedAfter: new Date(ctx.now.getTime() - Math.min(maxAgeDays(ctx.env), 7) * 86400e3).toISOString(),
    }),
    map: (data, q) =>
      youtubeSearchToItems((isRec(data) ? data : {}) as YouTubeSearchResponse, {
        query: q.query,
        domainSlugs: q.domainSlugs,
        matchedPhrases: q.matchedPhrases,
      }),
  },
};

// --- Mapery wymagające tolerancji na kształt -----------------------------------------

const FB_LIST_PATHS = ["results", "posts", "items", "data", "data.results", "data.posts", "data.items", "list"];

function findList(data: unknown): Rec[] {
  if (Array.isArray(data)) return data.filter(isRec);
  if (!isRec(data)) return [];
  // Koperta JustOneAPI: { code, data, message } — schodzimy do `data`.
  const root = isRec(data.data) || Array.isArray(data.data) ? data.data : data;
  if (Array.isArray(root)) return root.filter(isRec);
  if (!isRec(root)) return [];
  for (const path of FB_LIST_PATHS) {
    const v = pick(root, [path]);
    if (Array.isArray(v) && v.some(isRec)) return v.filter(isRec);
  }
  return [];
}

export function mapFacebookPosts(data: unknown, q: ComposioQuery): MediaItem[] {
  if (isRec(data) && typeof data.code === "number" && data.code !== 0 && data.code !== 200) return [];
  return findList(data).flatMap((p): MediaItem[] => {
    const id = str(pick(p, ["post_id", "postId", "id"]));
    const text = str(pick(p, ["message", "text", "content", "description", "title"])) ?? "";
    let url = str(pick(p, ["url", "post_url", "postUrl", "link", "permalink", "permalink_url"]));
    if (!url && id) url = `https://www.facebook.com/${id}`;
    if (!id || !url || !text) return [];
    const author = str(pick(p, ["author.name", "author_name", "authorName", "user.name", "page.name", "page_name", "owner.name"]));
    return [
      {
        platform: "facebook",
        sourceType: "SOCIAL",
        externalId: `facebook:${id}`,
        url: canonicalizeUrl(url),
        title: titleFromText(text),
        summary: truncate(text, 1000),
        author,
        publisher: "Facebook",
        publishedAt: parseTimestamp(
          pick(p, ["timestamp", "creation_time", "created_time", "createdTime", "publish_time", "time", "date"]),
        ),
        metrics: cleanMetrics({
          reactions: num(pick(p, ["reactions_count", "reaction_count", "reactions.count", "reactionCount"])),
          likes: num(pick(p, ["likes", "like_count", "likes_count"])),
          comments: num(pick(p, ["comments_count", "comment_count", "comments.count", "commentCount"])),
          shares: num(pick(p, ["reshare_count", "shares_count", "share_count", "shares", "shareCount"])),
          views: num(pick(p, ["video_view_count", "views", "view_count"])),
        }),
        domainSlugs: q.domainSlugs,
        matchedPhrases: q.matchedPhrases,
        requireRelevance: false,
        raw: { id, query: q.query, via: "composio" },
      },
    ];
  });
}

export function mapSerperNews(data: unknown, q: ComposioQuery, now: Date): MediaItem[] {
  const articles = isRec(data) && Array.isArray(data.articles) ? data.articles.filter(isRec) : [];
  return articles.flatMap((a): MediaItem[] => {
    const link = str(a.link);
    const title = str(a.title);
    if (!link || !title || !/^https?:\/\//.test(link)) return [];
    const url = canonicalizeUrl(link);
    return [
      {
        platform: "serper-news",
        sourceType: "MEDIA",
        externalId: urlExternalId(url),
        url,
        title,
        summary: truncate(str(a.snippet), 600),
        publisher: str(a.source),
        publishedAt: parseRelativeDate(str(a.date), now),
        domainSlugs: q.domainSlugs,
        matchedPhrases: q.matchedPhrases,
        requireRelevance: false,
        lang: "pl",
        raw: { query: q.query, date: str(a.date), via: "composio" },
      },
    ];
  });
}

// --- Konfiguracja i budżet -------------------------------------------------------------

export function composioBaseUrl(env: NodeJS.ProcessEnv): string {
  return (env.COMPOSIO_BASE_URL?.trim() || COMPOSIO_DEFAULT_BASE_URL).replace(/\/+$/, "");
}

export function enabledComposioTools(env: NodeJS.ProcessEnv): ComposioToolDef[] {
  const raw = envList("COMPOSIO_TOOLS", env).map((s) => s.toLowerCase());
  const ids = raw.length > 0 ? raw : COMPOSIO_DEFAULT_TOOLS;
  if (ids.length === 1 && ["-", "off", "none", "0"].includes(ids[0])) return [];
  const seen = new Set<string>();
  return ids.flatMap((id) => {
    if (seen.has(id) || !(id in COMPOSIO_TOOLS)) return [];
    seen.add(id);
    return [COMPOSIO_TOOLS[id as ComposioToolId]];
  });
}

export function composioSlug(tool: ComposioToolDef, env: NodeJS.ProcessEnv): string {
  const override = env[`COMPOSIO_SLUG_${tool.id.toUpperCase()}`]?.trim();
  return override && /^[A-Z0-9_]{3,100}$/.test(override) ? override : tool.defaultSlug;
}

/**
 * Dzieli limit wywołań na przebieg między włączone narzędzia (po równo, reszta dla
 * pierwszych na liście). COMPOSIO_MAX_REQUESTS_<ID> ustawia udział narzędzia wprost
 * (ale suma nigdy nie przekracza COMPOSIO_MAX_REQUESTS_PER_RUN).
 */
export function allocateComposioBudget(
  tools: ComposioToolDef[],
  env: NodeJS.ProcessEnv,
): Map<ComposioToolId, number> {
  const total = envInt("COMPOSIO_MAX_REQUESTS_PER_RUN", 8, env);
  const out = new Map<ComposioToolId, number>();
  if (tools.length === 0 || total === 0) {
    for (const t of tools) out.set(t.id, 0);
    return out;
  }
  const explicit = tools.filter((t) => env[`COMPOSIO_MAX_REQUESTS_${t.id.toUpperCase()}`]?.trim());
  let remaining = total;
  for (const t of explicit) {
    const n = Math.min(remaining, envInt(`COMPOSIO_MAX_REQUESTS_${t.id.toUpperCase()}`, 0, env));
    out.set(t.id, n);
    remaining -= n;
  }
  const rest = tools.filter((t) => !out.has(t.id));
  rest.forEach((t, i) => {
    const share = Math.floor(remaining / rest.length) + (i < remaining % rest.length ? 1 : 0);
    out.set(t.id, share);
  });
  return out;
}

/** Konto, na którym ma być wykonane narzędzie (część body żądania). */
export function composioAccount(tool: ComposioToolDef, env: NodeJS.ProcessEnv): Rec {
  const userId = env.COMPOSIO_USER_ID?.trim();
  const account = env[`COMPOSIO_ACCOUNT_${tool.id.toUpperCase()}`]?.trim();
  if (account && account.toLowerCase() !== "user") {
    return { connected_account_id: account, ...(userId ? { user_id: userId } : {}) };
  }
  if (tool.needsUserAccount || account?.toLowerCase() === "user") {
    return userId ? { user_id: userId } : {};
  }
  return { connected_account_id: "instant_account", ...(userId ? { user_id: userId } : {}) };
}

/** Stabilny w obrębie godziny klucz idempotencji (bramka GETANYAPI, zasięg 24 h). */
export function idempotencyKey(slug: string, args: Rec, now: Date): string {
  const hour = now.toISOString().slice(0, 13);
  return `omnitoring-${sha1(`${slug}|${JSON.stringify(args)}|${hour}`).slice(0, 40)}`;
}

export type ComposioExecuteResponse = {
  data?: unknown;
  error?: string | null | { message?: string; slug?: string; suggested_fix?: string };
  successful?: boolean;
  log_id?: string;
};

function composioErrorText(body: string | undefined): string {
  if (!body) return "";
  try {
    const parsed = JSON.parse(body) as ComposioExecuteResponse;
    const e = parsed.error;
    if (typeof e === "string") return e;
    if (e && typeof e === "object") return [e.message, e.slug].filter(Boolean).join(" / ");
  } catch {
    // nie-JSON
  }
  return body.slice(0, 200);
}

/** Jedno wywołanie narzędzia (bez ponowień — płatne wywołania nie są powtarzane automatycznie). */
export async function executeComposioTool(
  slug: string,
  body: Rec,
  env: NodeJS.ProcessEnv,
): Promise<{ data: unknown; logId?: string }> {
  const apiKey = env.COMPOSIO_API_KEY?.trim();
  if (!apiKey) throw new Error("Brak COMPOSIO_API_KEY");
  let res;
  try {
    res = await fetchText(`${composioBaseUrl(env)}/tools/execute/${encodeURIComponent(slug)}`, {
      method: "POST",
      timeoutMs: envInt("COMPOSIO_TIMEOUT_MS", 60_000, env),
      headers: { "x-api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
  } catch (err) {
    if (err instanceof HttpError) {
      const hint =
        err.status === 401 || err.status === 403 ? " (nieprawidłowy klucz lub brak uprawnień)" :
        err.status === 402 ? " (brak środków w portfelu Composio)" :
        err.status === 404 ? " (nieznany slug narzędzia lub brak połączonego konta)" :
        err.status === 429 ? " (limit zapytań)" : "";
      throw new Error(`Composio HTTP ${err.status}${hint}: ${composioErrorText(err.body)}`);
    }
    throw err;
  }
  let parsed: ComposioExecuteResponse;
  try {
    parsed = JSON.parse(res.text) as ComposioExecuteResponse;
  } catch {
    throw new Error("Composio: odpowiedź nie jest JSON-em");
  }
  if (parsed.successful === false) {
    const e = parsed.error;
    const msg = typeof e === "string" ? e : e?.message ?? "nieznany błąd";
    throw new Error(`Composio: narzędzie zwróciło błąd: ${msg}`);
  }
  return { data: parsed.data, logId: parsed.log_id };
}

export type ComposioRunStats = { requests: number; costUsd: number };

/**
 * Wykonuje jedno narzędzie Composio dla kolejnych zapytań aż do wyczerpania budżetu.
 * `execute` można podmienić w testach.
 */
export async function runComposioTool(
  tool: ComposioToolDef,
  ctx: MediaContext,
  budget: number,
  execute: typeof executeComposioTool = executeComposioTool,
): Promise<{ items: MediaItem[]; errors: string[]; stats: ComposioRunStats }> {
  const slug = composioSlug(tool, ctx.env);
  const account = composioAccount(tool, ctx.env);
  const queries = tool.queries(ctx).slice(0, budget);
  const items: MediaItem[] = [];
  const errors: string[] = [];
  const stats: ComposioRunStats = { requests: 0, costUsd: 0 };

  for (const q of queries) {
    const args = tool.buildArgs(q, ctx);
    if (tool.paidGateway) args.idempotency_key = idempotencyKey(slug, args, ctx.now);
    stats.requests++;
    try {
      const { data } = await execute(slug, { ...account, arguments: args }, ctx.env);
      stats.costUsd += anyApiCost(data) ?? 0;
      items.push(...tool.map(data, q, ctx.now));
    } catch (err) {
      errors.push(`${q.query}: ${errorMessage(err)}`);
      // Błąd uwierzytelnienia / środków dotyczy wszystkich zapytań — nie marnujemy budżetu.
      if (/HTTP (401|402|403)|nieznany slug/.test(errorMessage(err))) break;
    }
  }
  const maxAge = maxAgeDays(ctx.env);
  return { items: items.filter((i) => isFresh(i.publishedAt, ctx.now, maxAge)), errors, stats };
}

/** Jeden konektor na każde włączone narzędzie Composio (osobny wpis IngestionLog per platforma). */
export function composioConnectors(env: NodeJS.ProcessEnv = process.env): MediaConnector[] {
  const tools = enabledComposioTools(env);
  return tools.map((tool) => ({
    id: `composio:${tool.id}`,
    label: tool.label,
    sourceType: tool.sourceType,
    checkConfig: (e) => {
      if (!e.COMPOSIO_API_KEY?.trim()) return "Brak COMPOSIO_API_KEY";
      if (tool.needsUserAccount && !e.COMPOSIO_USER_ID?.trim() && !e[`COMPOSIO_ACCOUNT_${tool.id.toUpperCase()}`]?.trim()) {
        return `Brak COMPOSIO_USER_ID / COMPOSIO_ACCOUNT_${tool.id.toUpperCase()} (narzędzie wymaga połączonego konta)`;
      }
      return null;
    },
    async run(ctx) {
      if (!ctx.env.COMPOSIO_API_KEY?.trim()) return skipped("Brak COMPOSIO_API_KEY");
      const budget = allocateComposioBudget(enabledComposioTools(ctx.env), ctx.env).get(tool.id) ?? 0;
      if (budget === 0) return skipped("Budżet wywołań Composio na ten przebieg wynosi 0");
      const { items, errors, stats } = await runComposioTool(tool, ctx, budget);
      const costNote = stats.costUsd > 0 ? `, koszt ~${stats.costUsd.toFixed(4)} USD` : "";
      return {
        items,
        isFallback: false,
        errorMessage: summarizeErrors(errors),
        note: `${stats.requests} wywołań Composio${costNote}`,
      };
    },
  }));
}
