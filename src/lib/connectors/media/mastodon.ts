import type { MediaItem } from "../../types";
import { canonicalizeUrl } from "./canonical";
import { envInt, envList, maxAgeDays, type MediaContext } from "./config";
import { watchHandle, watchHashtag, watchLimit, watchMeta, watchesFor } from "./social";
import { errorMessage, fetchJson, mapLimit, summarizeErrors } from "./http";
import { htmlToText, titleFromText, truncate } from "./text";
import { isFresh, skipped, type MediaConnector } from "./types";

/**
 * Mastodon (fediwersum) — publiczne API instancji.
 *
 * Zapytania wyłącznie z konfiguracji nasłuchu social (platforma Mastodon):
 * - hashtag (oraz fraza/osoba/instytucja bez tokenu — jako hashtag) → oś czasu hashtagu
 *   (`/api/v1/timelines/tag/:tag`, bez klucza),
 * - konto (handles.mastodon, np. "uzytkownik@instancja") → `/api/v1/accounts/lookup` + statuses.
 * - Pełnotekstowe wyszukiwanie wpisów (`/api/v2/search?type=statuses`) wymaga
 *   tokenu użytkownika (MASTODON_ACCESS_TOKEN) i obejmuje tylko wpisy, których
 *   autorzy zgodzili się na indeksowanie — bez tokenu zwraca pustą listę.
 * Instancje: MASTODON_INSTANCES (domyślnie mastodon.social), np. "mastodon.social,pol.social".
 */

type MastodonAccount = { acct: string; display_name?: string; url?: string; bot?: boolean };
export type MastodonStatus = {
  id: string;
  uri: string;
  url?: string | null;
  created_at: string;
  content: string;
  spoiler_text?: string;
  language?: string | null;
  visibility?: string;
  replies_count?: number;
  reblogs_count?: number;
  favourites_count?: number;
  account: MastodonAccount;
  tags?: { name: string }[];
  reblog?: MastodonStatus | null;
};

export type MastodonQueryMeta = { domainSlugs: string[]; matchedPhrases: string[]; requireRelevance?: boolean; alert?: boolean };

export function mastodonStatusToItem(status: MastodonStatus, meta: MastodonQueryMeta): MediaItem | null {
  const s = status.reblog ?? status;
  if (s.visibility && s.visibility !== "public") return null;
  const text = htmlToText([s.spoiler_text, s.content].filter(Boolean).join("\n"));
  if (!text) return null;
  const author = s.account.display_name ? `${s.account.display_name} (@${s.account.acct})` : `@${s.account.acct}`;
  return {
    platform: "mastodon",
    sourceType: "SOCIAL",
    externalId: `mastodon:${s.uri}`,
    url: canonicalizeUrl(s.url || s.uri),
    title: titleFromText(text),
    summary: truncate(text, 1000),
    author,
    publishedAt: new Date(s.created_at),
    metrics: {
      likes: s.favourites_count ?? 0,
      shares: s.reblogs_count ?? 0,
      replies: s.replies_count ?? 0,
    },
    lang: s.language ?? undefined,
    domainSlugs: meta.domainSlugs,
    matchedPhrases: meta.matchedPhrases,
    // Hashtagi bywają wielojęzyczne — wpisy spoza j. polskiego muszą pasować do słów kluczowych.
    requireRelevance: Boolean(meta.requireRelevance) || Boolean(s.language && s.language !== "pl"),
    alert: meta.alert,
    region: "pl",
    raw: { id: s.id, uri: s.uri, tags: s.tags?.map((t) => t.name), bot: s.account.bot ?? false },
  };
}

/** Hashtag z frazy: "Orlen" -> "Orlen", "Ministerstwo Zdrowia" -> "MinisterstwoZdrowia". */
export function phraseToHashtag(phrase: string): string | null {
  const tag = phrase.replace(/[^\p{L}\p{N}_]/gu, "");
  return tag.length >= 2 && tag.length <= 40 ? tag : null;
}

type MastodonRequest = { instance: string; path: string; meta: MastodonQueryMeta; auth?: string; lookup?: string };

export function mastodonRequests(ctx: MediaContext): MastodonRequest[] {
  const instances = envList("MASTODON_INSTANCES", ctx.env);
  const list = instances.length ? instances : ["mastodon.social"];
  const token = ctx.env.MASTODON_ACCESS_TOKEN?.trim();
  const max = envInt("MASTODON_MAX_REQUESTS", 30, ctx.env);
  const reqs: MastodonRequest[] = [];

  for (const w of watchesFor(ctx, "mastodon")) {
    const limit = Math.min(40, watchLimit(w));
    if (w.type !== "account") {
      const meta = watchMeta(w);
      if (token && w.type !== "hashtag") {
        // Pełnotekstowe wyszukiwanie — tylko na pierwszej instancji, z tokenem.
        const params = new URLSearchParams({ q: `"${w.value}"`, type: "statuses", limit: String(limit), resolve: "false" });
        reqs.push({ instance: list[0], path: `/api/v2/search?${params.toString()}`, meta, auth: token });
      } else {
        const tag = phraseToHashtag(watchHashtag(w));
        if (tag) {
          for (const instance of list) {
            reqs.push({ instance, path: `/api/v1/timelines/tag/${encodeURIComponent(tag)}?limit=${limit}`, meta });
          }
        }
      }
    }
    const acct = watchHandle(w, "mastodon");
    if (acct) {
      const [user, host] = acct.split("@");
      reqs.push({
        instance: host || list[0],
        path: `/api/v1/accounts/lookup?acct=${encodeURIComponent(user)}`,
        lookup: `?limit=${limit}&exclude_reblogs=true&exclude_replies=true`,
        meta: watchMeta(w, { ownPosts: true }),
      });
    }
  }
  return reqs.slice(0, max);
}

export const mastodonConnector: MediaConnector = {
  id: "mastodon",
  label: "Mastodon (hashtagi, opcjonalnie wyszukiwanie z tokenem)",
  sourceType: "SOCIAL",
  checkConfig: () => null,
  async run(ctx) {
    const reqs = mastodonRequests(ctx);
    if (reqs.length === 0) return skipped("Brak pozycji nasłuchu social z platformą Mastodon (panel admina → Frazy)");
    const errors: string[] = [];
    const batches = await mapLimit(reqs, 3, async (r) => {
      try {
        let url = `https://${r.instance}${r.path}`;
        if (r.lookup) {
          const account = await fetchJson<{ id: string }>(url);
          url = `https://${r.instance}/api/v1/accounts/${encodeURIComponent(account.id)}/statuses${r.lookup}`;
        }
        const data = await fetchJson<MastodonStatus[] | { statuses: MastodonStatus[] }>(url, {
          headers: r.auth ? { Authorization: `Bearer ${r.auth}` } : {},
        });
        const statuses = Array.isArray(data) ? data : (data.statuses ?? []);
        return statuses.map((s) => mastodonStatusToItem(s, r.meta)).filter((i): i is MediaItem => i !== null);
      } catch (err) {
        errors.push(`${r.instance}${r.path.split("?")[0]}: ${errorMessage(err)}`);
        return [];
      }
    });
    const maxAge = maxAgeDays(ctx.env);
    const items = batches.flat().filter((i) => isFresh(i.publishedAt, ctx.now, maxAge));
    return {
      items,
      isFallback: false,
      errorMessage: errors.length === reqs.length && reqs.length > 0
        ? `Mastodon niedostępny: ${summarizeErrors(errors)}`
        : summarizeErrors(errors),
    };
  },
};
