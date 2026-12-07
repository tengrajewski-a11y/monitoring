import type { MediaItem } from "../../types";
import { domainQueryTerms, envInt, maxAgeDays, type MediaContext } from "./config";
import { HttpError, errorMessage, fetchJson, mapLimit, summarizeErrors } from "./http";
import { titleFromText, truncate } from "./text";
import { isFresh, type MediaConnector } from "./types";

/**
 * Bluesky — `app.bsky.feed.searchPosts` (AT Protocol).
 *
 * Stan na 12.2026: publiczny, cache'owany AppView `public.api.bsky.app` odpowiada 403
 * na searchPosts bez uwierzytelnienia, natomiast `api.bsky.app` obsługuje zapytania
 * bez logowania (bez paginacji kursorem). Konektor próbuje kolejno api.bsky.app
 * i public.api.bsky.app. Jeśli ustawiono BLUESKY_HANDLE + BLUESKY_APP_PASSWORD
 * (hasło aplikacji, nie główne hasło konta), loguje się przez PDS (domyślnie
 * https://bsky.social) i wyszukuje jako zalogowany użytkownik — najstabilniejszy wariant.
 * Operator OR w zapytaniach bywa ignorowany, więc wysyłamy osobne zapytania na termin.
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

type BskyQuery = { q: string; lang?: string; domainSlugs: string[]; matchedPhrases: string[] };

export function blueskyQueries(ctx: MediaContext): BskyQuery[] {
  const termsPerDomain = envInt("BLUESKY_TERMS_PER_DOMAIN", 2, ctx.env);
  const maxPhrases = envInt("BLUESKY_MAX_PHRASES", 20, ctx.env);
  const queries: BskyQuery[] = [];
  for (const d of ctx.domains) {
    for (const t of domainQueryTerms(d).slice(0, termsPerDomain)) {
      queries.push({ q: t, lang: "pl", domainSlugs: [d.slug], matchedPhrases: [] });
    }
  }
  for (const p of ctx.phrases.slice(0, maxPhrases)) {
    queries.push({
      q: /\s/.test(p.phrase) ? `"${p.phrase}"` : p.phrase,
      domainSlugs: p.domainSlug ? [p.domainSlug] : [],
      matchedPhrases: [p.phrase],
    });
  }
  return queries;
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
    const errors: string[] = [];
    let auth: { base: string; token: string } | null = null;
    try {
      auth = await createSession(ctx.env);
    } catch (err) {
      errors.push(`logowanie (BLUESKY_HANDLE): ${errorMessage(err)} — próbuję bez logowania`);
    }

    const since = new Date(ctx.now.getTime() - Math.min(maxAgeDays(ctx.env), 7) * 86_400_000).toISOString();
    const queries = blueskyQueries(ctx);
    // Pierwsza baza, która odpowie poprawnie, jest używana dla kolejnych zapytań.
    let bases = auth ? [auth.base] : [...PUBLIC_BASES];

    const batches = await mapLimit(queries, 2, async (q) => {
      const params = new URLSearchParams({ q: q.q, sort: "latest", limit: "50", since });
      if (q.lang) params.set("lang", q.lang);
      let lastErr: unknown;
      for (const base of bases) {
        try {
          const data = await fetchJson<BskySearchResponse>(
            `${base}/xrpc/app.bsky.feed.searchPosts?${params.toString()}`,
            { headers: auth ? { Authorization: `Bearer ${auth.token}` } : {} },
          );
          if (bases[0] !== base) bases = [base, ...bases.filter((b) => b !== base)];
          return (data.posts ?? [])
            .map((p) => bskyPostToItem(p, q))
            .filter((i): i is MediaItem => i !== null);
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
