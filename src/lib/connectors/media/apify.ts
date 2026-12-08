import type { MediaItem } from "../../types";
import { canonicalizeUrl } from "./canonical";
import { domainHashtags, domainQueryTerms, envInt, envList, maxAgeDays, type MediaContext } from "./config";
import { HttpError, errorMessage, fetchText, summarizeErrors } from "./http";
import { cleanMetrics, isRec, num, parseTimestamp, pick, str, toHashtag, type Rec } from "./mapping";
import { titleFromText, truncate } from "./text";
import { isFresh, skipped, type MediaConnector } from "./types";

/**
 * Apify (apify.com) — bezpośrednie uruchamianie aktorów (scraperów) z Apify Store:
 *
 *   POST https://api.apify.com/v2/acts/{actorId}/run-sync-get-dataset-items
 *        ?timeout=…&maxItems=…&maxTotalChargeUsd=…
 *   Authorization: Bearer APIFY_TOKEN, body = input aktora (JSON)
 *   201 => tablica elementów zbioru danych (dataset items); 402 => brak środków / limit planu;
 *   408 => przekroczono limit czasu (300 s).
 *   (docs.apify.com → API v2 → "Run Actor synchronously and get dataset items", odczyt 8.12.2026)
 *
 * To rekomendowana domyślna droga dla Facebooka, Instagrama, LinkedIna i TikToka
 * (płatność za wynik, jeden przebieg aktora obsługuje wiele zapytań naraz).
 * Aktory domyślne (każdy można zmienić zmienną APIFY_ACTOR_<PLATFORMA>, np.
 * APIFY_ACTOR_FACEBOOK=scraper_one/facebook-posts-search):
 *  - facebook:  scraper_one/facebook-posts-search   (input: query, resultsCount, searchType, startDate, endDate;
 *               wynik: url, postId, postText, timestamp [ms], author.name, reactionsCount, commentsCount, sharesCount)
 *  - instagram: apify/instagram-hashtag-scraper     (input: hashtags[], resultsType, resultsLimit;
 *               wynik: id, shortCode, url, caption, ownerUsername, ownerFullName, timestamp, likesCount, commentsCount)
 *  - tiktok:    clockworks/tiktok-scraper           (input: searchQueries[], resultsPerPage;
 *               wynik: id, text, webVideoUrl, createTimeISO, authorMeta.name, playCount, diggCount, shareCount, commentCount)
 *  - linkedin:  harvestapi/linkedin-post-search     (input: searchQueries[], maxPosts, postedLimit, sortBy;
 *               wynik: id, linkedinUrl, content, author.name, postedAt.timestamp|date, engagement.likes|comments|shares)
 * Schematy wejścia/wyjścia odczytano ze stron aktorów w Apify Store (8.12.2026). Mapery są
 * tolerancyjne (kilka alternatywnych nazw pól), bo po podmianie aktora nazwy pól się różnią.
 *
 * KONTROLA KOSZTÓW (żadne wywołanie bez APIFY_TOKEN):
 *  - APIFY_MAX_RUNS_PER_RUN (domyślnie 4) — limit uruchomień aktorów na przebieg importu,
 *  - APIFY_MAX_ITEMS (domyślnie 50) — `maxItems` (płatne wyniki) na uruchomienie,
 *  - APIFY_MAX_CHARGE_USD (domyślnie 0.25) — `maxTotalChargeUsd` na uruchomienie,
 *  - APIFY_PLATFORMS (domyślnie "facebook,instagram,tiktok,linkedin") — włączone platformy,
 *  - brak automatycznych ponowień.
 */

export const APIFY_API = "https://api.apify.com/v2";

export type ApifyPlatform = "facebook" | "instagram" | "tiktok" | "linkedin";
export const APIFY_DEFAULT_PLATFORMS: ApifyPlatform[] = ["facebook", "instagram", "tiktok", "linkedin"];

/** Zapytanie: tekst (lub hashtag) + metadane do oznaczenia wyników. */
export type ApifyQuery = { query: string; domainSlugs: string[]; matchedPhrases: string[] };

export type ApifyActorDef = {
  platform: ApifyPlatform;
  label: string;
  defaultActor: string;
  /** true = aktor przyjmuje wiele zapytań w jednym uruchomieniu (tablica). */
  batch: boolean;
  queries(ctx: MediaContext): ApifyQuery[];
  buildInput(queries: ApifyQuery[], ctx: MediaContext, maxItems: number): Rec;
  mapItem(item: Rec): MediaItem | null;
};

function phrasesThenDomains(ctx: MediaContext, domainTerm: (d: MediaContext["domains"][number]) => string | undefined) {
  const out: ApifyQuery[] = [];
  const seen = new Set<string>();
  const push = (q: ApifyQuery) => {
    const key = q.query.toLowerCase();
    if (!q.query || seen.has(key)) return;
    seen.add(key);
    out.push(q);
  };
  for (const p of ctx.phrases) {
    push({ query: p.phrase, domainSlugs: p.domainSlug ? [p.domainSlug] : [], matchedPhrases: [p.phrase] });
  }
  for (const d of ctx.domains) {
    const term = domainTerm(d);
    if (term) push({ query: term, domainSlugs: [d.slug], matchedPhrases: [] });
  }
  return out;
}

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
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

export const APIFY_ACTORS: Record<ApifyPlatform, ApifyActorDef> = {
  facebook: {
    platform: "facebook",
    label: "Facebook (Apify)",
    defaultActor: "scraper_one/facebook-posts-search",
    batch: false,
    queries: (ctx) => phrasesThenDomains(ctx, (d) => domainQueryTerms(d)[0]),
    buildInput: ([q], ctx, maxItems) => {
      const days = Math.min(maxAgeDays(ctx.env), 7);
      return {
        query: q.query.slice(0, 100),
        resultsCount: maxItems,
        searchType: "latest",
        startDate: isoDay(new Date(ctx.now.getTime() - days * 86_400_000)),
        endDate: isoDay(ctx.now),
      };
    },
    mapItem: (p) => {
      const id = str(pick(p, ["postId", "post_id", "id"]));
      const text = str(pick(p, ["postText", "text", "message", "content"])) ?? "";
      const url = str(pick(p, ["url", "postUrl", "link"])) ?? (id ? `https://www.facebook.com/${id}` : undefined);
      if (!id || !url || !text) return null;
      return base("facebook", id, url, text, {
        author: str(pick(p, ["author.name", "authorName", "user.name", "pageName"])),
        publisher: "Facebook",
        publishedAt: parseTimestamp(pick(p, ["timestamp", "time", "date", "createdAt"])),
        metrics: cleanMetrics({
          reactions: num(pick(p, ["reactionsCount", "reactions_count", "likes"])),
          comments: num(pick(p, ["commentsCount", "comments_count", "comments"])),
          shares: num(pick(p, ["sharesCount", "shares_count", "shares"])),
        }),
        raw: { id, via: "apify", searchQuery: str(pick(p, ["query", "searchQuery"])) },
      });
    },
  },
  instagram: {
    platform: "instagram",
    label: "Instagram (Apify)",
    defaultActor: "apify/instagram-hashtag-scraper",
    batch: true,
    queries: (ctx) =>
      phrasesThenDomains(ctx, (d) => domainHashtags(d)[0])
        .map((q) => ({ ...q, query: toHashtag(q.query) }))
        .filter((q) => q.query.length >= 2),
    buildInput: (qs, _ctx, maxItems) => ({
      hashtags: qs.map((q) => q.query),
      resultsType: "posts",
      resultsLimit: Math.max(1, Math.floor(maxItems / Math.max(1, qs.length))),
    }),
    mapItem: (p) => {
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
          views: num(pick(p, ["videoPlayCount", "igPlayCount"])),
        }),
        raw: { id, shortCode, via: "apify", hashtags: Array.isArray(p.hashtags) ? p.hashtags.slice(0, 20) : undefined },
      });
    },
  },
  tiktok: {
    platform: "tiktok",
    label: "TikTok (Apify)",
    defaultActor: "clockworks/tiktok-scraper",
    batch: true,
    queries: (ctx) => phrasesThenDomains(ctx, (d) => domainQueryTerms(d)[0]),
    buildInput: (qs, _ctx, maxItems) => ({
      searchQueries: qs.map((q) => q.query),
      resultsPerPage: Math.max(1, Math.floor(maxItems / Math.max(1, qs.length))),
    }),
    mapItem: (v) => {
      if (v.errorCode) return null;
      const id = str(v.id);
      const handle = str(pick(v, ["authorMeta.name", "author.uniqueId", "author"]));
      const url = str(pick(v, ["webVideoUrl", "url"])) ?? (id && handle ? `https://www.tiktok.com/@${handle}/video/${id}` : undefined);
      const text = str(pick(v, ["text", "desc", "caption"])) ?? "";
      if (!id || !url) return null;
      const nick = str(pick(v, ["authorMeta.nickName", "authorMeta.nickname"]));
      return base("tiktok", id, url, text || `TikTok @${handle ?? id}`, {
        summary: truncate(text, 1000),
        author: nick && handle ? `${nick} (@${handle})` : handle ? `@${handle}` : nick,
        publisher: "TikTok",
        publishedAt: parseTimestamp(pick(v, ["createTimeISO", "createTime"])),
        metrics: cleanMetrics({
          views: num(v.playCount),
          likes: num(v.diggCount),
          shares: num(v.shareCount),
          comments: num(v.commentCount),
        }),
        raw: { id, via: "apify", searchQuery: str(v.searchQuery) },
      });
    },
  },
  linkedin: {
    platform: "linkedin",
    label: "LinkedIn (Apify)",
    defaultActor: "harvestapi/linkedin-post-search",
    batch: true,
    queries: (ctx) => phrasesThenDomains(ctx, (d) => domainQueryTerms(d)[0]),
    buildInput: (qs, _ctx, maxItems) => ({
      searchQueries: qs.map((q) => q.query.slice(0, 500)),
      maxPosts: Math.max(1, Math.floor(maxItems / Math.max(1, qs.length))),
      postedLimit: "week",
      sortBy: "date",
    }),
    mapItem: (p) => {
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
        raw: { id, via: "apify", authorUrl: str(pick(p, ["author.linkedinUrl"])), searchQuery: str(p.query) },
      });
    },
  },
};

// --- Konfiguracja -----------------------------------------------------------------

export function enabledApifyPlatforms(env: NodeJS.ProcessEnv): ApifyActorDef[] {
  const raw = envList("APIFY_PLATFORMS", env).map((s) => s.toLowerCase());
  const ids = raw.length > 0 ? raw : APIFY_DEFAULT_PLATFORMS;
  if (ids.length === 1 && ["-", "off", "none", "0"].includes(ids[0])) return [];
  return [...new Set(ids)].filter((id): id is ApifyPlatform => id in APIFY_ACTORS).map((id) => APIFY_ACTORS[id]);
}

/** Id aktora w ścieżce API: "owner/name" => "owner~name". */
export function apifyActorPath(actor: string): string {
  return actor.trim().replace("/", "~");
}

export function apifyActorId(def: ApifyActorDef, env: NodeJS.ProcessEnv): string {
  const override = env[`APIFY_ACTOR_${def.platform.toUpperCase()}`]?.trim();
  return override && /^[A-Za-z0-9][A-Za-z0-9_.-]*([/~][A-Za-z0-9][A-Za-z0-9_.-]*)?$/.test(override) ? override : def.defaultActor;
}

/** Limit uruchomień aktorów na przebieg, dzielony równo między platformy (reszta dla pierwszych). */
export function allocateApifyRuns(defs: ApifyActorDef[], env: NodeJS.ProcessEnv): Map<ApifyPlatform, number> {
  const total = envInt("APIFY_MAX_RUNS_PER_RUN", 4, env);
  const out = new Map<ApifyPlatform, number>();
  defs.forEach((d, i) => {
    out.set(d.platform, defs.length ? Math.floor(total / defs.length) + (i < total % defs.length ? 1 : 0) : 0);
  });
  return out;
}

/** Dzieli zapytania na uruchomienia aktora (aktory "batch" — jedno uruchomienie na wszystkie). */
export function planApifyRuns(def: ApifyActorDef, ctx: MediaContext, runs: number): ApifyQuery[][] {
  const queries = def.queries(ctx);
  if (runs <= 0 || queries.length === 0) return [];
  if (!def.batch) return queries.slice(0, runs).map((q) => [q]);
  const perRun = Math.ceil(Math.min(queries.length, envInt("APIFY_MAX_QUERIES_PER_ACTOR_RUN", 10, ctx.env) * runs) / runs);
  const plan: ApifyQuery[][] = [];
  for (let i = 0; i < runs && i * perRun < queries.length; i++) plan.push(queries.slice(i * perRun, (i + 1) * perRun));
  return plan;
}

/** Przypisuje wynik do zapytania (pole searchQuery/query/hashtag aktora), jeśli da się je ustalić. */
export function attributeToQuery(item: Rec, queries: ApifyQuery[]): ApifyQuery | undefined {
  if (queries.length === 1) return queries[0];
  const q = str(pick(item, ["searchQuery", "query", "input", "hashtag"]))?.toLowerCase().replace(/^#/, "");
  return q ? queries.find((x) => x.query.toLowerCase() === q) : undefined;
}

export function mapApifyItems(def: ApifyActorDef, items: unknown, queries: ApifyQuery[]): MediaItem[] {
  if (!Array.isArray(items)) return [];
  return items.filter(isRec).flatMap((raw) => {
    const item = def.mapItem(raw);
    if (!item) return [];
    const q = attributeToQuery(raw, queries);
    return [{ ...item, domainSlugs: q?.domainSlugs ?? [], matchedPhrases: q?.matchedPhrases ?? [] }];
  });
}

/** Jedno synchroniczne uruchomienie aktora (bez ponowień — wyniki są płatne). */
export async function runApifyActor(actor: string, input: Rec, env: NodeJS.ProcessEnv): Promise<unknown> {
  const token = env.APIFY_TOKEN?.trim();
  if (!token) throw new Error("Brak APIFY_TOKEN");
  const params = new URLSearchParams({
    timeout: String(envInt("APIFY_TIMEOUT_SECS", 120, env)),
    maxItems: String(envInt("APIFY_MAX_ITEMS", 50, env)),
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
        err.status === 404 ? " (nieznany aktor — sprawdź APIFY_ACTOR_*)" :
        err.status === 408 ? " (aktor nie zakończył się w limicie czasu)" : "";
      throw new Error(`Apify HTTP ${err.status}${hint}`);
    }
    if (err instanceof SyntaxError) throw new Error("Apify: odpowiedź nie jest JSON-em");
    throw err;
  }
}

export async function runApifyPlatform(
  def: ApifyActorDef,
  ctx: MediaContext,
  runs: number,
  execute: typeof runApifyActor = runApifyActor,
): Promise<{ items: MediaItem[]; errors: string[]; runs: number }> {
  const actor = apifyActorId(def, ctx.env);
  const plan = planApifyRuns(def, ctx, runs);
  const maxItems = envInt("APIFY_MAX_ITEMS", 50, ctx.env);
  const items: MediaItem[] = [];
  const errors: string[] = [];
  let done = 0;
  for (const queries of plan) {
    done++;
    try {
      const data = await execute(actor, def.buildInput(queries, ctx, maxItems), ctx.env);
      items.push(...mapApifyItems(def, data, queries));
    } catch (err) {
      errors.push(`${queries.map((q) => q.query).join(", ")}: ${errorMessage(err)}`);
      if (/HTTP (401|402|404)/.test(errorMessage(err))) break;
    }
  }
  const maxAge = maxAgeDays(ctx.env);
  return { items: items.filter((i) => isFresh(i.publishedAt, ctx.now, maxAge)), errors, runs: done };
}

/** Jeden konektor na platformę (osobny IngestionLog), np. "apify:facebook". */
export function apifyConnectors(env: NodeJS.ProcessEnv = process.env): MediaConnector[] {
  return enabledApifyPlatforms(env).map((def) => ({
    id: `apify:${def.platform}`,
    label: def.label,
    sourceType: "SOCIAL",
    checkConfig: (e) => (e.APIFY_TOKEN?.trim() ? null : "Brak APIFY_TOKEN"),
    async run(ctx) {
      if (!ctx.env.APIFY_TOKEN?.trim()) return skipped("Brak APIFY_TOKEN");
      const runs = allocateApifyRuns(enabledApifyPlatforms(ctx.env), ctx.env).get(def.platform) ?? 0;
      if (runs === 0) return skipped("Limit uruchomień Apify na ten przebieg wynosi 0");
      const result = await runApifyPlatform(def, ctx, runs);
      return {
        items: result.items,
        isFallback: false,
        errorMessage: summarizeErrors(result.errors),
        note: `${result.runs} uruchomień aktora ${apifyActorId(def, ctx.env)}`,
      };
    },
  }));
}
