import type { MediaItem } from "../../types";
import { envInt, type MediaContext } from "./config";
import { watchHandle, watchHashtag, watchLimit, watchMeta, watchSearchText, watchesFor, type MediaSocialWatch } from "./social";
import { HttpError, errorMessage, fetchJson, mapLimit, summarizeErrors } from "./http";
import { titleFromText, truncate } from "./text";
import { skipped, type MediaConnector } from "./types";

/**
 * X (Twitter) API v2 — `GET /2/tweets/search/recent` (ostatnie 7 dni).
 * Płatne: wymaga tokenu X_BEARER_TOKEN z planu z dostępem do wyszukiwania
 * (model rozliczeń X zmienia się — patrz docs/media-sources.md). Bez tokenu
 * konektor jest pomijany. Liczba zapytań na przebieg: X_MAX_QUERIES (domyślnie 3),
 * wyników na zapytanie: X_MAX_RESULTS (10–100, domyślnie 25) — każdy pobrany wpis kosztuje.
 */

const API = "https://api.x.com/2/tweets/search/recent";

export type XRecentSearchResponse = {
  data?: {
    id: string;
    text: string;
    created_at?: string;
    author_id?: string;
    lang?: string;
    public_metrics?: {
      retweet_count?: number;
      reply_count?: number;
      like_count?: number;
      quote_count?: number;
      bookmark_count?: number;
      impression_count?: number;
    };
  }[];
  includes?: { users?: { id: string; name: string; username: string }[] };
  meta?: { result_count?: number; next_token?: string; newest_id?: string; oldest_id?: string };
  errors?: { title?: string; detail?: string }[];
};

export function xSearchToItems(
  data: XRecentSearchResponse,
  meta: { query: string; domainSlugs: string[]; matchedPhrases: string[] },
): MediaItem[] {
  const users = new Map((data.includes?.users ?? []).map((u) => [u.id, u]));
  return (data.data ?? []).map((t) => {
    const user = t.author_id ? users.get(t.author_id) : undefined;
    const handle = user?.username ?? "i";
    const m = t.public_metrics ?? {};
    return {
      platform: "x",
      sourceType: "SOCIAL" as const,
      externalId: `x:${t.id}`,
      url: `https://x.com/${handle}/status/${t.id}`,
      title: titleFromText(t.text),
      summary: truncate(t.text, 1000),
      author: user ? `${user.name} (@${user.username})` : undefined,
      publishedAt: t.created_at ? new Date(t.created_at) : undefined,
      metrics: {
        likes: m.like_count,
        shares: m.retweet_count,
        replies: m.reply_count,
        quotes: m.quote_count,
        bookmarks: m.bookmark_count,
        views: m.impression_count,
      },
      lang: t.lang,
      domainSlugs: meta.domainSlugs,
      matchedPhrases: meta.matchedPhrases,
      requireRelevance: false,
      raw: { id: t.id, author_id: t.author_id, query: meta.query },
    };
  });
}

type XQuery = { query: string; maxResults: number; domainSlugs: string[]; matchedPhrases: string[]; requireRelevance: boolean; alert: boolean };

/** Zapytanie X API v2 dla pozycji nasłuchu (składnia v2: -is:retweet, lang:, from:, @). */
export function xApiQuery(w: MediaSocialWatch): string {
  const handle = watchHandle(w, "x");
  if (w.type === "account") return handle ? `from:${handle} -is:retweet` : "";
  if (w.type === "hashtag") return `#${watchHashtag(w)} lang:pl -is:retweet`;
  if (w.type === "phrase") return `${watchSearchText(w)} lang:pl -is:retweet`;
  const parts = [watchSearchText(w), ...(handle ? [`@${handle}`, `from:${handle}`] : [])];
  return `(${parts.join(" OR ")}) -is:retweet`;
}

/** Zapytania wyłącznie z konfiguracji nasłuchu social (platforma X), w limicie X_MAX_QUERIES. */
export function xQueries(ctx: MediaContext): XQuery[] {
  const max = envInt("X_MAX_QUERIES", 3, ctx.env);
  return watchesFor(ctx, "x")
    .flatMap((w): XQuery[] => {
      const query = xApiQuery(w);
      if (!query) return [];
      const meta = watchMeta(w, { ownPosts: w.type === "account" });
      return [{ query, maxResults: Math.max(10, watchLimit(w)), ...meta }];
    })
    .slice(0, max);
}

export const xConnector: MediaConnector = {
  id: "x",
  label: "X / Twitter (API v2, płatne)",
  sourceType: "SOCIAL",
  checkConfig: (env) => (env.X_BEARER_TOKEN?.trim() ? null : "Brak tokenu X_BEARER_TOKEN (płatny dostęp do API)"),
  async run(ctx) {
    const token = ctx.env.X_BEARER_TOKEN?.trim();
    if (!token) return skipped("Brak tokenu X_BEARER_TOKEN (płatny dostęp do API)");
    const cap = Math.min(100, Math.max(10, envInt("X_MAX_RESULTS", 25, ctx.env)));
    const errors: string[] = [];
    const queries = xQueries(ctx);
    if (queries.length === 0) return skipped("Brak pozycji nasłuchu social z platformą X (panel admina → Frazy)");
    const batches = await mapLimit(queries, 1, async (q) => {
      const params = new URLSearchParams({
        query: q.query,
        max_results: String(Math.min(cap, q.maxResults)),
        "tweet.fields": "created_at,public_metrics,lang,author_id",
        expansions: "author_id",
        "user.fields": "username,name",
      });
      try {
        const data = await fetchJson<XRecentSearchResponse>(`${API}?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        return xSearchToItems(data, q).map((i) => ({ ...i, requireRelevance: q.requireRelevance, alert: q.alert, region: "pl" as const }));
      } catch (err) {
        const hint =
          err instanceof HttpError && (err.status === 402 || err.status === 403)
            ? " (plan nie obejmuje wyszukiwania lub brak środków)"
            : err instanceof HttpError && err.status === 429
              ? " (limit zapytań)"
              : "";
        errors.push(`${q.query}: ${errorMessage(err)}${hint}`);
        return [];
      }
    });
    return { items: batches.flat(), isFallback: false, errorMessage: summarizeErrors(errors) };
  },
};
