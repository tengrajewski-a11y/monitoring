import type { MediaItem } from "../../types";
import { envInt, maxAgeDays, type MediaContext } from "./config";
import { watchHandle, watchLimit, watchMeta, watchSearchText, watchesFor } from "./social";
import { HttpError, errorMessage, fetchJson, mapLimit, summarizeErrors } from "./http";
import { htmlToText, truncate } from "./text";
import { isFresh, skipped, type MediaConnector } from "./types";

/**
 * YouTube Data API v3 — `search.list` (type=video, order=date, regionCode=PL,
 * relevanceLanguage=pl) + `videos.list` (part=statistics) dla liczników.
 *
 * Wymaga klucza YOUTUBE_API_KEY (Google Cloud Console, API "YouTube Data API v3").
 * Limit: domyślnie 10 000 jednostek dziennie; search.list kosztuje 100 jednostek,
 * videos.list 1 jednostkę — stąd limit zapytań na przebieg YOUTUBE_MAX_QUERIES
 * (domyślnie 4 => ~400 jednostek; przy imporcie co godzinę ~9 600/dobę).
 */

const API = "https://www.googleapis.com/youtube/v3";

export type YouTubeSearchResponse = {
  items?: {
    id: { kind: string; videoId?: string };
    snippet: {
      publishedAt: string;
      channelId: string;
      title: string;
      description: string;
      channelTitle: string;
      liveBroadcastContent?: string;
    };
  }[];
  nextPageToken?: string;
};

export type YouTubeVideosResponse = {
  items?: { id: string; statistics?: { viewCount?: string; likeCount?: string; commentCount?: string } }[];
};

export function youtubeSearchToItems(
  data: YouTubeSearchResponse,
  meta: { query: string; domainSlugs: string[]; matchedPhrases: string[]; channelId?: string },
): MediaItem[] {
  return (data.items ?? [])
    .filter((it) => it.id.videoId)
    .map((it) => {
      const id = it.id.videoId as string;
      // API zwraca tytuły z encjami HTML (&quot;, &#39;) — dekodujemy.
      const title = htmlToText(it.snippet.title);
      return {
        platform: "youtube",
        sourceType: "SOCIAL" as const,
        externalId: `youtube:${id}`,
        url: `https://www.youtube.com/watch?v=${id}`,
        title,
        summary: truncate(htmlToText(it.snippet.description), 600),
        author: it.snippet.channelTitle,
        publisher: "YouTube",
        publishedAt: new Date(it.snippet.publishedAt),
        domainSlugs: meta.domainSlugs,
        matchedPhrases: meta.matchedPhrases,
        requireRelevance: false,
        raw: { videoId: id, channelId: it.snippet.channelId, query: meta.query || meta.channelId },
      };
    });
}

export function applyYouTubeStatistics(items: MediaItem[], stats: YouTubeVideosResponse): MediaItem[] {
  const byId = new Map((stats.items ?? []).map((s) => [s.id, s.statistics ?? {}]));
  return items.map((item) => {
    const id = item.externalId.replace(/^youtube:/, "");
    const s = byId.get(id);
    if (!s) return item;
    const num = (v?: string) => (v === undefined ? undefined : Number(v));
    return {
      ...item,
      metrics: { views: num(s.viewCount), likes: num(s.likeCount), comments: num(s.commentCount) },
    };
  });
}

type YtQuery = {
  query: string;
  /** Kanał (identyfikator UC…) — wtedy tylko filmy tego kanału. */
  channelId?: string;
  maxResults: number;
  domainSlugs: string[];
  matchedPhrases: string[];
  requireRelevance?: boolean;
  alert?: boolean;
};

/** Zapytania wyłącznie z konfiguracji nasłuchu social (platforma YouTube), w limicie YOUTUBE_MAX_QUERIES. */
export function youtubeQueries(ctx: MediaContext): YtQuery[] {
  const max = envInt("YOUTUBE_MAX_QUERIES", 4, ctx.env);
  return watchesFor(ctx, "youtube")
    .flatMap((w): YtQuery[] => {
      const meta = watchMeta(w, { ownPosts: w.type === "account" });
      const channel = watchHandle(w, "youtube");
      const channelId = channel && /^UC[\w-]{20,}$/.test(channel) ? channel : undefined;
      if (w.type === "account" && !channelId) return [];
      return [{
        query: w.type === "account" ? "" : watchSearchText(w),
        channelId: w.type === "account" ? channelId : undefined,
        maxResults: watchLimit(w, 50),
        domainSlugs: meta.domainSlugs,
        matchedPhrases: meta.matchedPhrases,
        requireRelevance: meta.requireRelevance,
        alert: meta.alert,
      }];
    })
    .slice(0, max);
}

export const youtubeConnector: MediaConnector = {
  id: "youtube",
  label: "YouTube (Data API v3)",
  sourceType: "SOCIAL",
  checkConfig: (env) => (env.YOUTUBE_API_KEY?.trim() ? null : "Brak klucza YOUTUBE_API_KEY"),
  async run(ctx) {
    const key = ctx.env.YOUTUBE_API_KEY?.trim();
    if (!key) return skipped("Brak klucza YOUTUBE_API_KEY");

    const publishedAfter = new Date(ctx.now.getTime() - Math.min(maxAgeDays(ctx.env), 7) * 86_400_000).toISOString();
    const errors: string[] = [];
    const queries = youtubeQueries(ctx);
    if (queries.length === 0) return skipped("Brak pozycji nasłuchu social z platformą YouTube (panel admina → Frazy)");

    const batches = await mapLimit(queries, 2, async (q) => {
      const params = new URLSearchParams({
        part: "snippet",
        type: "video",
        order: "date",
        maxResults: String(q.maxResults),
        ...(q.query ? { q: q.query } : {}),
        ...(q.channelId ? { channelId: q.channelId } : {}),
        regionCode: "PL",
        relevanceLanguage: "pl",
        publishedAfter,
        key,
      });
      try {
        const data = await fetchJson<YouTubeSearchResponse>(`${API}/search?${params.toString()}`);
        return youtubeSearchToItems(data, q).map((i): MediaItem => ({ ...i, requireRelevance: q.requireRelevance ?? false, alert: q.alert, region: "pl" }));
      } catch (err) {
        const quota = err instanceof HttpError && err.status === 403 && /quota/i.test(err.body ?? "");
        errors.push(`${q.query}: ${quota ? "wyczerpany dzienny limit jednostek API" : errorMessage(err)}`);
        return [];
      }
    });

    let items = batches.flat();
    if (items.length > 0) {
      try {
        const ids = Array.from(new Set(items.map((i) => i.externalId.replace(/^youtube:/, "")))).slice(0, 50);
        const stats = await fetchJson<YouTubeVideosResponse>(
          `${API}/videos?${new URLSearchParams({ part: "statistics", id: ids.join(","), key }).toString()}`,
        );
        items = applyYouTubeStatistics(items, stats);
      } catch (err) {
        errors.push(`statystyki: ${errorMessage(err)}`);
      }
    }

    const maxAge = maxAgeDays(ctx.env);
    return {
      items: items.filter((i) => isFresh(i.publishedAt, ctx.now, maxAge)),
      isFallback: false,
      errorMessage: summarizeErrors(errors),
    };
  },
};
