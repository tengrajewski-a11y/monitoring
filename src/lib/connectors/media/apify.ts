import type { MediaItem } from "../../types";
import { canonicalizeUrl } from "./canonical";
import { envInt, envList, maxAgeDays, type MediaContext } from "./config";
import { HttpError, errorMessage, fetchText, summarizeErrors } from "./http";
import { cleanMetrics, isRec, num, parseTimestamp, pick, str, type Rec } from "./mapping";
import {
  isSearchWatch,
  watchHandle,
  watchHashtag,
  watchLimit,
  watchMeta,
  watchSearchText,
  watchesFor,
  type MediaSocialWatch,
  type SocialPlatform,
} from "./social";
import { titleFromText, truncate } from "./text";
import { isFresh, skipped, type MediaConnector } from "./types";

/**
 * Apify (apify.com) — domyślna droga dla X, LinkedIna, Facebooka, Instagrama i TikToka.
 *
 *   POST https://api.apify.com/v2/acts/{owner~actor}/run-sync-get-dataset-items
 *        ?timeout=…&maxItems=…&maxTotalChargeUsd=…
 *   Authorization: Bearer APIFY_TOKEN, body = input aktora (JSON)
 *   201 => tablica elementów zbioru danych; 402 => brak środków / limit planu; 408 => limit czasu.
 *
 * Zapytania pochodzą WYŁĄCZNIE z konfiguracji nasłuchu social (SocialWatch, /panel-admina/frazy):
 * pozycja włączona dla platformy, z własnym limitem wyników. Bez pozycji — żadnego wywołania.
 *
 * Aktory i schematy wejścia zweryfikowano 8.12.2026 w publicznym API Apify
 * (`GET /v2/acts/{id}` — cennik, `GET /v2/actor-builds/{buildId}` — inputSchema i README
 * z przykładowym wynikiem). Każdy aktor można podmienić zmienną APIFY_ACTOR_<PLATFORMA>[_<TRYB>],
 * np. APIFY_ACTOR_LINKEDIN_PROFILE=harvestapi/linkedin-profile-posts.
 *
 * | tryb               | aktor                               | wejście                                              | cena (USD)            |
 * |--------------------|-------------------------------------|------------------------------------------------------|-----------------------|
 * | x                  | apidojo/twitter-scraper-lite        | searchTerms[], sort, maxItems, start, includeSearchTerms | 0,016/zapytanie (≈40 wyników) + 0,0004/wynik ponad |
 * | linkedin_search    | harvestapi/linkedin-post-search     | searchQueries[], maxPosts, postedLimit, sortBy       | 0,002/post            |
 * | linkedin_profile   | harvestapi/linkedin-profile-posts   | targetUrls[], maxPosts, postedLimit                  | 0,002/post            |
 * | linkedin_company   | harvestapi/linkedin-company-posts   | targetUrls[], maxPosts, postedLimit                  | 0,002/post            |
 * | facebook_search    | scraper_one/facebook-posts-search   | query, resultsCount, searchType, startDate, endDate  | 0,004/wynik           |
 * | facebook_pages     | apify/facebook-posts-scraper        | startUrls[{url}], resultsLimit, onlyPostsNewerThan   | 0,004/post + 0,001 start |
 * | instagram_hashtag  | apify/instagram-hashtag-scraper     | hashtags[], resultsType, resultsLimit                | 0,0023/wynik          |
 * | instagram_profile  | apify/instagram-post-scraper        | username[], resultsLimit, onlyPostsNewerThan         | 0,0015/post           |
 * | tiktok             | clockworks/tiktok-scraper           | hashtags[], searchQueries[], profiles[], resultsPerPage | 0,003/wynik, min. opłata 0,50 |
 *
 * KONTROLA KOSZTÓW (żadne wywołanie bez APIFY_TOKEN, brak automatycznych ponowień):
 *  - APIFY_MAX_RUNS_PER_RUN (8) — uruchomienia aktorów na przebieg importu (kolejność: X, LinkedIn,
 *    Facebook, Instagram, TikTok),
 *  - APIFY_MAX_USD_PER_RUN (1.00) — łączny limit kosztu przebiegu (suma limitów uruchomień),
 *  - APIFY_MAX_CHARGE_USD (0.25) — `maxTotalChargeUsd` jednego uruchomienia; aktor o wyższej
 *    minimalnej opłacie (TikTok: 0,50) jest pomijany z komunikatem,
 *  - APIFY_MAX_ITEMS (100) — `maxItems` jednego uruchomienia (suma limitów pozycji, przycięta),
 *  - APIFY_PLATFORMS (domyślnie "x,linkedin,facebook,instagram,tiktok") — włączone platformy.
 */

export const APIFY_API = "https://api.apify.com/v2";

export type ApifyPlatform = "x" | "linkedin" | "facebook" | "instagram" | "tiktok";
export const APIFY_DEFAULT_PLATFORMS: ApifyPlatform[] = ["x", "linkedin", "facebook", "instagram", "tiktok"];

export type ApifyMode = {
  /** Identyfikator trybu (np. "linkedin_profile") — także sufiks zmiennej APIFY_ACTOR_*. */
  id: string;
  platform: ApifyPlatform;
  label: string;
  defaultActor: string;
  /** true = jedno uruchomienie obsługuje wiele pozycji. */
  batch: boolean;
  /** Cennik (Apify Store, 8.12.2026) — do szacunku kosztu w panelu i limitu uruchomienia. */
  pricing: { perRunUsd: number; perItemUsd: number; includedItemsPerQuery?: number; perQueryUsd?: number; minChargeUsd: number };
  /** Pozycje nasłuchu obsługiwane przez ten tryb. */
  select(watches: MediaSocialWatch[]): MediaSocialWatch[];
  buildInput(watches: MediaSocialWatch[], ctx: MediaContext): Rec;
  /** Pozycja, której dotyczy wynik (gdy nie da się ustalić — undefined). */
  attribute(item: Rec, watches: MediaSocialWatch[]): MediaSocialWatch | undefined;
  mapItem(item: Rec): MediaItem | null;
  /** Wynik to wpis własny konta (filtr słów kluczowych dla kont bez dziedziny). */
  ownPosts?: boolean;
};

// --- Pomocnicze -------------------------------------------------------------------

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function sinceDay(ctx: MediaContext): string {
  return isoDay(new Date(ctx.now.getTime() - Math.min(maxAgeDays(ctx.env), 7) * 86_400_000));
}

function maxLimit(watches: MediaSocialWatch[]): number {
  return Math.max(1, ...watches.map((w) => watchLimit(w)));
}

const lc = (s: string | undefined) => (s ?? "").toLowerCase();

/** Pozycja, której wartość (lub hashtag) występuje w tekście. */
function byText(text: string | undefined, watches: MediaSocialWatch[]): MediaSocialWatch | undefined {
  const t = lc(text);
  if (!t) return undefined;
  return watches.find((w) => (w.type === "hashtag" ? t.includes(`#${lc(watchHashtag(w))}`) : t.includes(lc(w.value))));
}

/** Slug z adresu LinkedIn/Facebook: ".../company/orlen/" -> "orlen". */
export function urlSlug(url: string): string {
  return lc(url.replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop());
}

function base(platform: ApifyPlatform, id: string, url: string, text: string, rest: Partial<MediaItem>): MediaItem {
  return {
    platform,
    sourceType: "SOCIAL",
    externalId: `${platform}:${id}`,
    url: canonicalizeUrl(url),
    title: titleFromText(text),
    summary: truncate(text, 1000),
    requireRelevance: false,
    ...rest,
  };
}

/** Zapytanie X (składnia wyszukiwania zaawansowanego) dla pozycji nasłuchu. */
export function xSearchTerm(w: MediaSocialWatch): string {
  const handle = watchHandle(w, "x");
  if (w.type === "account") return handle ? `from:${handle} -filter:retweets` : "";
  if (w.type === "hashtag") return `#${watchHashtag(w)} lang:pl -filter:retweets`;
  if (w.type === "phrase") return `${watchSearchText(w)} lang:pl -filter:retweets`;
  // Osoba / instytucja: wzmianki z nazwy + (jeśli znane konto) wzmianki konta i jego wpisy.
  const parts = [watchSearchText(w), ...(handle ? [`@${handle}`, `from:${handle}`] : [])];
  return `(${parts.join(" OR ")}) -filter:retweets`;
}

// --- Mapery wyników ------------------------------------------------------------------

function mapTweet(t: Rec): MediaItem | null {
  if (t.type && t.type !== "tweet") return null;
  const id = str(t.id);
  const text = str(pick(t, ["text", "fullText"])) ?? "";
  const handle = str(pick(t, ["author.userName", "author.username"]));
  const url = str(t.url) ?? (id ? `https://x.com/${handle ?? "i"}/status/${id}` : undefined);
  if (!id || !url || !text) return null;
  const name = str(pick(t, ["author.name"]));
  return base("x", id, url.replace("://twitter.com/", "://x.com/"), text, {
    author: name && handle ? `${name} (@${handle})` : handle ? `@${handle}` : name,
    publishedAt: parseTimestamp(t.createdAt),
    lang: str(t.lang),
    metrics: cleanMetrics({
      likes: num(t.likeCount),
      shares: num(t.retweetCount),
      replies: num(t.replyCount),
      quotes: num(t.quoteCount),
      views: num(t.viewCount),
      bookmarks: num(t.bookmarkCount),
    }),
    raw: { id, via: "apify", searchTerm: str(pick(t, ["searchTerm", "searchQuery"])) },
  });
}

function mapLinkedInPost(p: Rec): MediaItem | null {
  if (str(p.type) && str(p.type) !== "post") return null;
  const id = str(p.id);
  const url = str(pick(p, ["linkedinUrl", "url", "postUrl"]));
  const text = str(pick(p, ["content", "text"])) ?? "";
  if (!id || !url || !text) return null;
  return base("linkedin", id, url, text, {
    author: str(pick(p, ["author.name", "authorName"])),
    publisher: "LinkedIn",
    publishedAt: parseTimestamp(pick(p, ["postedAt.timestamp", "postedAt.date", "postedAt", "createdAt"])),
    metrics: cleanMetrics({
      likes: num(pick(p, ["engagement.likes", "likes"])),
      comments: num(pick(p, ["engagement.comments", "comments"])),
      shares: num(pick(p, ["engagement.shares", "shares"])),
    }),
    raw: { id, via: "apify", authorUrl: str(pick(p, ["author.linkedinUrl"])), author: str(pick(p, ["author.publicIdentifier", "author.universalName"])) },
  });
}

function mapFacebookPost(p: Rec): MediaItem | null {
  const id = str(pick(p, ["postId", "post_id", "id"]));
  const text = str(pick(p, ["postText", "text", "message", "content"])) ?? "";
  const url = str(pick(p, ["url", "postUrl", "link"])) ?? (id ? `https://www.facebook.com/${id}` : undefined);
  if (!id || !url || !text) return null;
  return base("facebook", id, url, text, {
    author: str(pick(p, ["author.name", "user.name", "authorName", "pageName"])),
    publisher: "Facebook",
    publishedAt: parseTimestamp(pick(p, ["timestamp", "time", "date", "createdAt"])),
    metrics: cleanMetrics({
      reactions: num(pick(p, ["reactionsCount", "reactions_count"])),
      likes: num(pick(p, ["likes"])),
      comments: num(pick(p, ["commentsCount", "comments_count", "comments"])),
      shares: num(pick(p, ["sharesCount", "shares_count", "shares"])),
    }),
    raw: { id, via: "apify", page: str(pick(p, ["facebookUrl", "pageName"])) },
  });
}

function mapInstagramPost(p: Rec): MediaItem | null {
  const id = str(pick(p, ["id", "shortCode"]));
  const shortCode = str(p.shortCode);
  const url = str(p.url) ?? (shortCode ? `https://www.instagram.com/p/${shortCode}/` : undefined);
  const caption = str(p.caption) ?? "";
  if (!id || !url) return null;
  const username = str(p.ownerUsername);
  const name = str(p.ownerFullName);
  const likes = num(p.likesCount);
  return base("instagram", id, url, caption || `Instagram @${username ?? id}`, {
    summary: truncate(caption, 1000),
    author: name && username ? `${name} (@${username})` : username ? `@${username}` : name,
    publisher: "Instagram",
    publishedAt: parseTimestamp(p.timestamp),
    // likesCount = -1 => autor ukrył licznik polubień.
    metrics: cleanMetrics({
      likes: likes !== undefined && likes >= 0 ? likes : undefined,
      comments: num(p.commentsCount),
      views: num(pick(p, ["videoPlayCount", "igPlayCount", "videoViewCount"])),
    }),
    raw: { id, shortCode, via: "apify", owner: username, hashtags: Array.isArray(p.hashtags) ? p.hashtags.slice(0, 20) : undefined },
  });
}

function mapTikTok(v: Rec): MediaItem | null {
  if (v.errorCode || v.error) return null;
  const id = str(v.id);
  const handle = str(pick(v, ["authorMeta.name", "author.uniqueId"]));
  const url = str(pick(v, ["webVideoUrl", "url"])) ?? (id && handle ? `https://www.tiktok.com/@${handle}/video/${id}` : undefined);
  const text = str(pick(v, ["text", "desc", "caption"])) ?? "";
  if (!id || !url) return null;
  const nick = str(pick(v, ["authorMeta.nickName", "authorMeta.nickname"]));
  return base("tiktok", id, url, text || `TikTok @${handle ?? id}`, {
    summary: truncate(text, 1000),
    author: nick && handle ? `${nick} (@${handle})` : handle ? `@${handle}` : nick,
    publisher: "TikTok",
    publishedAt: parseTimestamp(pick(v, ["createTimeISO", "createTime"])),
    metrics: cleanMetrics({ views: num(v.playCount), likes: num(v.diggCount), shares: num(v.shareCount), comments: num(v.commentCount) }),
    raw: { id, via: "apify", searchQuery: str(v.searchQuery), input: str(v.input) },
  });
}

// --- Tryby (aktory) --------------------------------------------------------------------

const searchOnly = (ws: MediaSocialWatch[]) => ws.filter(isSearchWatch);
const withHandle = (platform: SocialPlatform, re?: RegExp) => (ws: MediaSocialWatch[]) =>
  ws.filter((w) => {
    const h = watchHandle(w, platform);
    return Boolean(h && (!re || re.test(h)));
  });

export const APIFY_MODES: ApifyMode[] = [
  {
    id: "x",
    platform: "x",
    label: "X (Apify)",
    defaultActor: "apidojo/twitter-scraper-lite",
    batch: true,
    pricing: { perRunUsd: 0, perQueryUsd: 0.016, includedItemsPerQuery: 40, perItemUsd: 0.0004, minChargeUsd: 0.02 },
    select: (ws) => ws.filter((w) => xSearchTerm(w) !== ""),
    buildInput: (ws, ctx) => ({
      searchTerms: ws.map(xSearchTerm),
      sort: "Latest",
      maxItems: ws.reduce((s, w) => s + watchLimit(w), 0),
      start: sinceDay(ctx),
      includeSearchTerms: true,
    }),
    attribute: (item, ws) => {
      const term = str(pick(item, ["searchTerm", "searchQuery", "query"]));
      return (term ? ws.find((w) => xSearchTerm(w) === term) : undefined) ?? (ws.length === 1 ? ws[0] : byText(str(item.text), ws));
    },
    mapItem: mapTweet,
  },
  {
    id: "linkedin_search",
    platform: "linkedin",
    label: "LinkedIn – wyszukiwanie (Apify)",
    defaultActor: "harvestapi/linkedin-post-search",
    batch: true,
    pricing: { perRunUsd: 0.00005, perItemUsd: 0.002, minChargeUsd: 0.01 },
    select: searchOnly,
    buildInput: (ws) => ({
      searchQueries: ws.map((w) => watchSearchText(w).slice(0, 300)),
      maxPosts: maxLimit(ws),
      postedLimit: "week",
      sortBy: "date",
    }),
    // Wynik nie zawiera zapytania — przypisanie po treści (hashtag / nazwa w tekście).
    attribute: (item, ws) => (ws.length === 1 ? ws[0] : byText(str(pick(item, ["content", "text"])), ws)),
    mapItem: mapLinkedInPost,
  },
  {
    id: "linkedin_profile",
    platform: "linkedin",
    label: "LinkedIn – wpisy osób (Apify)",
    defaultActor: "harvestapi/linkedin-profile-posts",
    batch: true,
    ownPosts: true,
    pricing: { perRunUsd: 0.00005, perItemUsd: 0.002, minChargeUsd: 0.002 },
    select: withHandle("linkedin", /linkedin\.com\/in\//i),
    buildInput: (ws) => ({
      targetUrls: ws.map((w) => watchHandle(w, "linkedin")!),
      maxPosts: maxLimit(ws),
      postedLimit: "week",
      includeReposts: false,
    }),
    attribute: (item, ws) => {
      const who = lc(str(pick(item, ["author.publicIdentifier", "author.universalName"])));
      return ws.find((w) => who && urlSlug(watchHandle(w, "linkedin")!) === who) ?? (ws.length === 1 ? ws[0] : undefined);
    },
    mapItem: mapLinkedInPost,
  },
  {
    id: "linkedin_company",
    platform: "linkedin",
    label: "LinkedIn – wpisy firm i instytucji (Apify)",
    defaultActor: "harvestapi/linkedin-company-posts",
    batch: true,
    ownPosts: true,
    pricing: { perRunUsd: 0.00005, perItemUsd: 0.002, minChargeUsd: 0.002 },
    select: withHandle("linkedin", /linkedin\.com\/(company|school|showcase)\//i),
    buildInput: (ws) => ({
      targetUrls: ws.map((w) => watchHandle(w, "linkedin")!),
      maxPosts: maxLimit(ws),
      postedLimit: "week",
      includeReposts: false,
    }),
    attribute: (item, ws) => {
      const who = lc(str(pick(item, ["author.universalName", "author.publicIdentifier"])));
      const url = lc(str(pick(item, ["author.linkedinUrl"])));
      return (
        ws.find((w) => {
          const slug = urlSlug(watchHandle(w, "linkedin")!);
          return (who && slug === who) || (url && url.includes(`/${slug}`));
        }) ?? (ws.length === 1 ? ws[0] : undefined)
      );
    },
    mapItem: mapLinkedInPost,
  },
  {
    id: "facebook_search",
    platform: "facebook",
    label: "Facebook – wyszukiwanie (Apify)",
    defaultActor: "scraper_one/facebook-posts-search",
    batch: false,
    pricing: { perRunUsd: 0.00005, perItemUsd: 0.004, minChargeUsd: 0.004 },
    select: searchOnly,
    buildInput: ([w], ctx) => ({
      query: watchSearchText(w, false).slice(0, 100),
      resultsCount: watchLimit(w),
      searchType: "latest",
      startDate: sinceDay(ctx),
      endDate: isoDay(ctx.now),
    }),
    attribute: (_item, ws) => ws[0],
    mapItem: mapFacebookPost,
  },
  {
    id: "facebook_pages",
    platform: "facebook",
    label: "Facebook – wpisy stron (Apify)",
    defaultActor: "apify/facebook-posts-scraper",
    batch: true,
    ownPosts: true,
    pricing: { perRunUsd: 0.001, perItemUsd: 0.004, minChargeUsd: 0.0062 },
    select: withHandle("facebook", /facebook\.com\//i),
    buildInput: (ws, ctx) => ({
      startUrls: ws.map((w) => ({ url: watchHandle(w, "facebook")! })),
      resultsLimit: maxLimit(ws),
      onlyPostsNewerThan: sinceDay(ctx),
    }),
    attribute: (item, ws) => {
      const page = urlSlug(str(pick(item, ["facebookUrl", "inputUrl"])) ?? "");
      const name = lc(str(item.pageName));
      return ws.find((w) => {
        const slug = urlSlug(watchHandle(w, "facebook")!);
        return slug === page || slug === name;
      }) ?? (ws.length === 1 ? ws[0] : undefined);
    },
    mapItem: mapFacebookPost,
  },
  {
    id: "instagram_hashtag",
    platform: "instagram",
    label: "Instagram – hashtagi (Apify)",
    defaultActor: "apify/instagram-hashtag-scraper",
    batch: true,
    pricing: { perRunUsd: 0, perItemUsd: 0.0023, minChargeUsd: 0.0026 },
    // Instagram wyszukuje po hashtagach — fraza/osoba zamieniana na hashtag ("Ministerstwo Zdrowia" -> #ministerstwozdrowia).
    select: (ws) => searchOnly(ws).filter((w) => watchHashtag(w).length >= 2),
    buildInput: (ws) => ({
      hashtags: ws.map((w) => lc(watchHashtag(w))),
      resultsType: "posts",
      resultsLimit: maxLimit(ws),
    }),
    attribute: (item, ws) => {
      const input = lc(str(item.inputUrl));
      const tags = Array.isArray(item.hashtags) ? item.hashtags.map((t) => lc(String(t))) : [];
      return (
        ws.find((w) => input.endsWith(`/tags/${lc(watchHashtag(w))}`)) ??
        ws.find((w) => tags.includes(lc(watchHashtag(w)))) ??
        (ws.length === 1 ? ws[0] : undefined)
      );
    },
    mapItem: mapInstagramPost,
  },
  {
    id: "instagram_profile",
    platform: "instagram",
    label: "Instagram – wpisy kont (Apify)",
    defaultActor: "apify/instagram-post-scraper",
    batch: true,
    ownPosts: true,
    pricing: { perRunUsd: 0, perItemUsd: 0.0015, minChargeUsd: 0.005 },
    select: withHandle("instagram"),
    buildInput: (ws, ctx) => ({
      username: ws.map((w) => watchHandle(w, "instagram")!),
      resultsLimit: maxLimit(ws),
      onlyPostsNewerThan: sinceDay(ctx),
      dataDetailLevel: "basicData",
    }),
    attribute: (item, ws) =>
      ws.find((w) => lc(watchHandle(w, "instagram")) === lc(str(item.ownerUsername))) ?? (ws.length === 1 ? ws[0] : undefined),
    mapItem: mapInstagramPost,
  },
  {
    id: "tiktok",
    platform: "tiktok",
    label: "TikTok (Apify)",
    defaultActor: "clockworks/tiktok-scraper",
    batch: true,
    pricing: { perRunUsd: 0.001, perItemUsd: 0.003, minChargeUsd: 0.5 },
    select: (ws) => ws.filter((w) => isSearchWatch(w) || watchHandle(w, "tiktok")),
    buildInput: (ws) => ({
      hashtags: ws.filter((w) => w.type === "hashtag").map((w) => watchHashtag(w)),
      searchQueries: ws.filter((w) => isSearchWatch(w) && w.type !== "hashtag").map((w) => w.value),
      profiles: ws.map((w) => watchHandle(w, "tiktok")).filter((h): h is string => Boolean(h)),
      resultsPerPage: maxLimit(ws),
      profileSorting: "latest",
      excludePinnedPosts: true,
    }),
    attribute: (item, ws) => {
      const q = lc(str(pick(item, ["searchQuery", "input"])));
      const author = lc(str(pick(item, ["authorMeta.name"])));
      return (
        ws.find((w) => q && (lc(w.value) === q || lc(watchHashtag(w)) === q || lc(watchHandle(w, "tiktok")) === q)) ??
        ws.find((w) => author && lc(watchHandle(w, "tiktok")) === author) ??
        (ws.length === 1 ? ws[0] : byText(str(item.text), ws))
      );
    },
    mapItem: mapTikTok,
  },
];

// --- Konfiguracja i plan --------------------------------------------------------------

export function enabledApifyPlatforms(env: NodeJS.ProcessEnv): ApifyPlatform[] {
  const raw = envList("APIFY_PLATFORMS", env).map((s) => s.toLowerCase());
  const ids = raw.length > 0 ? raw : APIFY_DEFAULT_PLATFORMS;
  if (ids.length === 1 && ["-", "off", "none", "0"].includes(ids[0])) return [];
  return [...new Set(ids)].filter((id): id is ApifyPlatform => (APIFY_DEFAULT_PLATFORMS as string[]).includes(id));
}

/** Id aktora w ścieżce API: "owner/name" => "owner~name". */
export function apifyActorPath(actor: string): string {
  return actor.trim().replace("/", "~");
}

const ACTOR_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*([/~][A-Za-z0-9][A-Za-z0-9_.-]*)?$/;

/** Aktor trybu: APIFY_ACTOR_<TRYB> (np. APIFY_ACTOR_LINKEDIN_PROFILE); dla pierwszego trybu platformy także APIFY_ACTOR_<PLATFORMA>. */
export function apifyActorId(mode: Pick<ApifyMode, "id" | "platform" | "defaultActor">, env: NodeJS.ProcessEnv): string {
  const primary = APIFY_MODES.find((m) => m.platform === mode.platform)?.id === mode.id;
  const keys = [`APIFY_ACTOR_${mode.id.toUpperCase()}`, ...(primary ? [`APIFY_ACTOR_${mode.platform.toUpperCase()}`] : [])];
  for (const k of keys) {
    const v = env[k]?.trim();
    if (v && ACTOR_RE.test(v)) return v;
  }
  return mode.defaultActor;
}

export type ApifyRunPlan = { mode: ApifyMode; actor: string; watches: MediaSocialWatch[]; input: Rec; maxItems: number; estimateUsd: number };

/** Szacowany koszt uruchomienia (USD) wg cennika trybu. */
export function estimateRunUsd(mode: ApifyMode, watches: MediaSocialWatch[], items: number): number {
  const p = mode.pricing;
  const queries = watches.length;
  const paidItems = p.includedItemsPerQuery ? Math.max(0, items - p.includedItemsPerQuery * queries) : items;
  return p.perRunUsd + (p.perQueryUsd ?? 0) * queries + p.perItemUsd * paidItems;
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * Plan uruchomień aktorów na przebieg: tylko pozycje nasłuchu włączone dla platformy,
 * w granicach limitów uruchomień i kosztu. Zwraca też pozycje pominięte z powodu limitu.
 */
export function planApifyRuns(ctx: MediaContext): { plans: ApifyRunPlan[]; skipped: { platform: ApifyPlatform; note: string }[] } {
  const env = ctx.env;
  const maxRuns = envInt("APIFY_MAX_RUNS_PER_RUN", 8, env);
  const maxItemsCap = Math.max(1, envInt("APIFY_MAX_ITEMS", 100, env));
  const maxCharge = Number(env.APIFY_MAX_CHARGE_USD?.trim() || "0.25");
  const maxTotal = Number(env.APIFY_MAX_USD_PER_RUN?.trim() || "1");
  const perRunQueries = Math.max(1, envInt("APIFY_MAX_QUERIES_PER_ACTOR_RUN", 10, env));
  const platforms = enabledApifyPlatforms(env);
  const plans: ApifyRunPlan[] = [];
  const skippedNotes: { platform: ApifyPlatform; note: string }[] = [];
  let budget = Number.isFinite(maxTotal) ? maxTotal : 1;

  for (const mode of APIFY_MODES) {
    if (!platforms.includes(mode.platform)) continue;
    const selected = mode.select(watchesFor(ctx, mode.platform));
    if (selected.length === 0) continue;
    const groups = mode.batch ? chunk(selected, perRunQueries) : selected.map((w) => [w]);
    for (const group of groups) {
      const label = `${mode.label}: ${group.map((w) => w.value).join(", ")}`;
      if (plans.length >= maxRuns) {
        skippedNotes.push({ platform: mode.platform, note: `${label} — limit uruchomień (APIFY_MAX_RUNS_PER_RUN=${maxRuns})` });
        continue;
      }
      if (mode.pricing.minChargeUsd > maxCharge) {
        skippedNotes.push({ platform: mode.platform, note: `${label} — minimalna opłata aktora ${mode.pricing.minChargeUsd} USD > APIFY_MAX_CHARGE_USD=${maxCharge}` });
        continue;
      }
      const wanted = group.reduce((s, w) => s + watchLimit(w), 0);
      const maxItems = Math.min(maxItemsCap, wanted);
      const estimate = Math.min(maxCharge, estimateRunUsd(mode, group, maxItems));
      if (estimate > budget + 1e-9) {
        skippedNotes.push({ platform: mode.platform, note: `${label} — limit kosztu przebiegu (APIFY_MAX_USD_PER_RUN=${maxTotal})` });
        continue;
      }
      budget -= estimate;
      plans.push({ mode, actor: apifyActorId(mode, env), watches: group, input: mode.buildInput(group, ctx), maxItems, estimateUsd: estimate });
    }
  }
  return { plans, skipped: skippedNotes };
}

/** Mapuje wyniki aktora na wzmianki, przypisuje pozycje nasłuchu i przycina do ich limitów. */
export function mapApifyItems(mode: ApifyMode, items: unknown, watches: MediaSocialWatch[]): MediaItem[] {
  if (!Array.isArray(items)) return [];
  const perWatch = new Map<string, number>();
  return items.filter(isRec).flatMap((raw): MediaItem[] => {
    const item = mode.mapItem(raw);
    if (!item) return [];
    const w = mode.attribute(raw, watches);
    if (!w) {
      // Nie wiadomo, której pozycji dotyczy wynik — zostaje tylko, jeśli pasuje do słów kluczowych.
      return [{ ...item, domainSlugs: [], matchedPhrases: [], requireRelevance: true, alert: false, region: "pl" }];
    }
    const n = (perWatch.get(w.id) ?? 0) + 1;
    perWatch.set(w.id, n);
    if (n > watchLimit(w)) return [];
    const ownPosts = Boolean(mode.ownPosts) || (w.type === "account");
    return [{ ...item, ...watchMeta(w, { ownPosts }) }];
  });
}

/** Jedno synchroniczne uruchomienie aktora (bez ponowień — wyniki są płatne). */
export async function runApifyActor(actor: string, input: Rec, env: NodeJS.ProcessEnv, maxItems?: number): Promise<unknown> {
  const token = env.APIFY_TOKEN?.trim();
  if (!token) throw new Error("Brak APIFY_TOKEN");
  const params = new URLSearchParams({
    timeout: String(envInt("APIFY_TIMEOUT_SECS", 120, env)),
    maxItems: String(maxItems ?? envInt("APIFY_MAX_ITEMS", 100, env)),
    clean: "true",
  });
  const charge = env.APIFY_MAX_CHARGE_USD?.trim() || "0.25";
  if (/^\d+(\.\d+)?$/.test(charge)) params.set("maxTotalChargeUsd", charge);
  const url = `${APIFY_API}/acts/${apifyActorPath(actor)}/run-sync-get-dataset-items?${params}`;
  try {
    const res = await fetchText(url, {
      method: "POST",
      timeoutMs: (envInt("APIFY_TIMEOUT_SECS", 120, env) + 30) * 1000,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
      maxBytes: 20_000_000,
    });
    return JSON.parse(res.text) as unknown;
  } catch (err) {
    if (err instanceof HttpError) {
      const hint =
        err.status === 401 ? " (nieprawidłowy APIFY_TOKEN)" :
        err.status === 402 ? " (brak środków lub limit planu Apify)" :
        err.status === 403 ? " (aktor wymaga płatnego planu Apify lub brak uprawnień)" :
        err.status === 404 ? " (nieznany aktor — sprawdź APIFY_ACTOR_*)" :
        err.status === 408 ? " (aktor nie zakończył się w limicie czasu)" : "";
      throw new Error(`Apify HTTP ${err.status}${hint}`);
    }
    if (err instanceof SyntaxError) throw new Error("Apify: odpowiedź nie jest JSON-em");
    throw err;
  }
}

export async function runApifyPlatform(
  platform: ApifyPlatform,
  plans: ApifyRunPlan[],
  ctx: MediaContext,
  execute: typeof runApifyActor = runApifyActor,
): Promise<{ items: MediaItem[]; errors: string[]; runs: number; estimateUsd: number }> {
  const items: MediaItem[] = [];
  const errors: string[] = [];
  let runs = 0;
  let estimateUsd = 0;
  for (const plan of plans.filter((p) => p.mode.platform === platform)) {
    runs++;
    estimateUsd += plan.estimateUsd;
    try {
      const data = await execute(plan.actor, plan.input, ctx.env, plan.maxItems);
      items.push(...mapApifyItems(plan.mode, data, plan.watches));
    } catch (err) {
      errors.push(`${plan.mode.label}: ${errorMessage(err)}`);
      if (/HTTP (401|402)/.test(errorMessage(err))) break;
    }
  }
  const maxAge = maxAgeDays(ctx.env);
  return { items: items.filter((i) => isFresh(i.publishedAt, ctx.now, maxAge)), errors, runs, estimateUsd };
}

const PLATFORM_LABEL: Record<ApifyPlatform, string> = {
  x: "X / Twitter (Apify)",
  linkedin: "LinkedIn (Apify)",
  facebook: "Facebook (Apify)",
  instagram: "Instagram (Apify)",
  tiktok: "TikTok (Apify)",
};

/** Jeden konektor na platformę (osobny IngestionLog), np. "apify:linkedin". */
export function apifyConnectors(env: NodeJS.ProcessEnv = process.env): MediaConnector[] {
  return enabledApifyPlatforms(env).map((platform) => ({
    id: `apify:${platform}`,
    label: PLATFORM_LABEL[platform],
    sourceType: "SOCIAL",
    checkConfig: (e) => (e.APIFY_TOKEN?.trim() ? null : "Brak APIFY_TOKEN"),
    async run(ctx) {
      if (!ctx.env.APIFY_TOKEN?.trim()) return skipped("Brak APIFY_TOKEN");
      const { plans, skipped: skippedNotes } = planApifyRuns(ctx);
      const mine = plans.filter((p) => p.mode.platform === platform);
      const notes = skippedNotes.filter((n) => n.platform === platform).map((n) => n.note);
      if (mine.length === 0) {
        return skipped(
          notes.length ? summarizeErrors(notes)! : `Brak pozycji nasłuchu social z platformą ${platform} (panel admina → Frazy)`,
        );
      }
      const result = await runApifyPlatform(platform, mine, ctx);
      return {
        items: result.items,
        isFallback: false,
        errorMessage: summarizeErrors([...result.errors, ...notes]),
        note: `${result.runs} uruchomień aktorów, szac. koszt ≤ ${result.estimateUsd.toFixed(3)} USD`,
      };
    },
  }));
}
