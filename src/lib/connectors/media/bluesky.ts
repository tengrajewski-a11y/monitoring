import type { MediaItem } from "../../types";
import { envInt, maxAgeDays, type MediaContext } from "./config";
import { watchHandle, watchLimit, watchMeta, watchSearchText, watchesFor } from "./social";
import { HttpError, errorMessage, fetchJson, mapLimit, summarizeErrors } from "./http";
import { titleFromText, truncate } from "./text";
import { isFresh, skipped, type MediaConnector } from "./types";

/**
 * Bluesky — `app.bsky.feed.searchPosts` (AT Protocol).
 *
 * Stan na 12.2026: publiczny, cache'owany AppView `public.api.bsky.app` odpowiada 403
 * na searchPosts bez uwierzytelnienia, natomiast `api.bsky.app` obsługuje zapytania
 * bez logowania (bez paginacji kursorem). Konektor próbuje kolejno api.bsky.app
 * i public.api.bsky.app. Jeśli ustawiono BLUESKY_HANDLE + BLUESKY_APP_PASSWORD
 * (hasło aplikacji, nie główne hasło konta), loguje się przez PDS (domyślnie
 * https://bsky.social) i wyszukuje jako zalogowany użytkownik — najstabilniejszy wariant.
 * Zapytania pochodzą wyłącznie z konfiguracji nasłuchu social (platforma Bluesky):
 * hashtag/fraza/osoba/instytucja → searchPosts; konto Bluesky (handles.bluesky) → getAuthorFeed
 * (wpisy własne, publiczne bez logowania). Limit wyników = limit pozycji (≤ 100).
 */

export type BskyPostView = {
  uri: string;
  cid: string;
  author: { did: string; handle: string; displayName?: string };
  record: { text?: string; createdAt?: string; langs?: string[] };
  replyCount?: number;
  repostCount?: number;
  likeCount?: number;
  quoteCount?: number;
  indexedAt?: string;
};

export type BskySearchResponse = { posts: BskyPostView[]; cursor?: string; hitsTotal?: number };

export function bskyPostUrl(post: Pick<BskyPostView, "uri" | "author">): string {
  const rkey = post.uri.split("/").pop();
  return `https://bsky.app/profile/${post.author.handle}/post/${rkey}`;
}

export function bskyPostToItem(
  post: BskyPostView,
  meta: { domainSlugs: string[]; matchedPhrases: string[] },
): MediaItem | null {
  const text = post.record?.text?.trim();
  if (!text) return null;
  const created = post.record.createdAt ?? post.indexedAt;
  const lang = post.record.langs?.[0];
  return {
    platform: "bluesky",
    sourceType: "SOCIAL",
    externalId: `bluesky:${post.uri}`,
    url: bskyPostUrl(post),
    title: titleFromText(text),
    summary: truncate(text, 1000),
    author: post.author.displayName
      ? `${post.author.displayName} (@${post.author.handle})`
      : `@${post.author.handle}`,
    publishedAt: created ? new Date(created) : undefined,
    metrics: {
      likes: post.likeCount ?? 0,
      shares: post.repostCount ?? 0,
      replies: post.replyCount ?? 0,
      quotes: post.quoteCount ?? 0,
    },
    lang,
    domainSlugs: meta.domainSlugs,
    matchedPhrases: meta.matchedPhrases,
    requireRelevance: false,
    raw: { uri: post.uri, cid: post.cid, did: post.author.did, langs: post.record.langs },
  };
}

type BskyQuery = {
  /** "search" = app.bsky.feed.searchPosts, "author" = app.bsky.feed.getAuthorFeed */
  kind: "search" | "author";
  q: string;
  lang?: string;
  limit: number;
  domainSlugs: string[];
  matchedPhrases: string[];
  requireRelevance: boolean;
  alert: boolean;
};

export function blueskyQueries(ctx: MediaContext): BskyQuery[] {
  const max = envInt("BLUESKY_MAX_QUERIES", 30, ctx.env);
  const out: BskyQuery[] = [];
  for (const w of watchesFor(ctx, "bluesky")) {
    const limit = watchLimit(w);
    if (w.type !== "account") {
      const meta = watchMeta(w);
      out.push({ kind: "search", q: watchSearchText(w), lang: w.type === "hashtag" || w.type === "phrase" ? "pl" : undefined, limit, ...meta });
    }
    const handle = watchHandle(w, "bluesky");
    if (handle) out.push({ kind: "author", q: handle, limit, ...watchMeta(w, { ownPosts: true }) });
  }
  return out.slice(0, max);
}

async function createSession(env: NodeJS.ProcessEnv): Promise<{ base: string; token: string } | null> {
  const identifier = env.BLUESKY_HANDLE?.trim();
  const password = env.BLUESKY_APP_PASSWORD?.trim();
  if (!identifier || !password) return null;
  const pds = (env.BLUESKY_PDS_URL?.trim() || "https://bsky.social").replace(/\/$/, "");
  const session = await fetchJson<{ accessJwt: string }>(`${pds}/xrpc/com.atproto.server.createSession`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, password }),
  });
  return { base: pds, token: session.accessJwt };
}

const PUBLIC_BASES = ["https://api.bsky.app", "https://public.api.bsky.app"];

export const blueskyConnector: MediaConnector = {
  id: "bluesky",
  label: "Bluesky (searchPosts)",
  sourceType: "SOCIAL",
  checkConfig: () => null,
  async run(ctx) {
    const queries = blueskyQueries(ctx);
    if (queries.length === 0) return skipped("Brak pozycji nasłuchu social z platformą Bluesky (panel admina → Frazy)");
    const errors: string[] = [];
    let auth: { base: string; token: string } | null = null;
    try {
      auth = await createSession(ctx.env);
    } catch (err) {
      errors.push(`logowanie (BLUESKY_HANDLE): ${errorMessage(err)} — próbuję bez logowania`);
    }

    const since = new Date(ctx.now.getTime() - Math.min(maxAgeDays(ctx.env), 7) * 86_400_000).toISOString();
    // Pierwsza baza, która odpowie poprawnie, jest używana dla kolejnych zapytań.
    let bases = auth ? [auth.base] : [...PUBLIC_BASES];

    const batches = await mapLimit(queries, 2, async (q) => {
      const params =
        q.kind === "search"
          ? // AppView odrzuca (400) `since` razem z hashtagiem — świeżość i tak filtrujemy lokalnie.
            new URLSearchParams({ q: q.q, sort: "latest", limit: String(q.limit), ...(q.q.startsWith("#") ? {} : { since }) })
          : new URLSearchParams({ actor: q.q, limit: String(q.limit), filter: "posts_no_replies" });
      if (q.kind === "search" && q.lang) params.set("lang", q.lang);
      const method = q.kind === "search" ? "app.bsky.feed.searchPosts" : "app.bsky.feed.getAuthorFeed";
      let lastErr: unknown;
      for (const base of bases) {
        try {
          const data = await fetchJson<BskySearchResponse & { feed?: { post: BskyPostView; reason?: unknown }[] }>(
            `${base}/xrpc/${method}?${params.toString()}`,
            { headers: auth ? { Authorization: `Bearer ${auth.token}` } : {} },
          );
          if (bases[0] !== base) bases = [base, ...bases.filter((b) => b !== base)];
          // getAuthorFeed: pomijamy podania dalej (reason = repost) — tylko wpisy konta.
          const posts = q.kind === "search" ? (data.posts ?? []) : (data.feed ?? []).filter((f) => !f.reason).map((f) => f.post);
          return posts
            .map((p) => bskyPostToItem(p, q))
            .filter((i): i is MediaItem => i !== null)
            .map((i): MediaItem => ({ ...i, requireRelevance: q.requireRelevance, alert: q.alert, region: "pl" }));
        } catch (err) {
          lastErr = err;
          if (!(err instanceof HttpError && (err.status === 403 || err.status === 401))) break;
        }
      }
      errors.push(`"${q.q}": ${errorMessage(lastErr)}`);
      return [];
    });

    const maxAge = maxAgeDays(ctx.env);
    const items = batches.flat().filter((i) => isFresh(i.publishedAt, ctx.now, maxAge));
    const allFailed = queries.length > 0 && batches.every((b) => b.length === 0) && errors.length >= queries.length;
    return {
      items,
      isFallback: false,
      errorMessage: allFailed
        ? `Bluesky niedostępny (wyszukiwanie może wymagać logowania — ustaw BLUESKY_HANDLE i BLUESKY_APP_PASSWORD): ${summarizeErrors(errors)}`
        : summarizeErrors(errors),
    };
  },
};
