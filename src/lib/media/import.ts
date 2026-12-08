/**
 * Import wzmianek z zewnętrznych narzędzi (Brand24, Apify, Make, Zapier…) —
 * logika endpointu `POST /api/media/import` (walidacja zod + zapis).
 *
 * Kontrakt (JSON): tablica wzmianek albo `{ "provider": "brand24", "items": [...] }`,
 * maks. 500 pozycji na żądanie. Pojedyncza wzmianka:
 *   url          (wymagane) adres http(s) artykułu / wpisu
 *   title        tytuł (domyślnie pierwsza linia `text`)
 *   text         treść / lead (alias: summary)
 *   platform     np. "facebook", "instagram", "tiktok", "x", "linkedin", "youtube", "news", "blog"
 *   type         "article" | "post" (domyślnie wg platformy: sieci społecznościowe => post)
 *   externalId   identyfikator w systemie źródłowym (stabilny — ułatwia deduplikację)
 *   author, publisher, publishedAt (ISO 8601), lang
 *   metrics      { likes, shares, comments, views, reactions, replies, quotes, bookmarks } (liczby ≥ 0)
 *   domains      slugi dziedzin (np. ["energetyka-i-klimat"]) — dopisywane do klasyfikacji
 *   phrases      frazy, dla których narzędzie znalazło wzmiankę
 * Niepoprawne pozycje są odrzucane pojedynczo (lista `rejected` w odpowiedzi).
 */
import { z } from "zod";
import { prisma } from "../db";
import type { MediaItem, MediaMetrics } from "../types";
import { canonicalizeUrl, dedupMediaItems, urlExternalId } from "../connectors/media/canonical";
import { titleFromText, truncate } from "../connectors/media/text";
import { classifyMediaItem } from "./classify";
import { classificationContext, loadMediaContext, upsertMediaItem } from "./ingest";

export const IMPORT_MAX_ITEMS = 500;
export const IMPORT_MAX_BYTES = 2_000_000;

/** Platformy traktowane jako social media (source SOCIAL), jeśli nie podano `type`. */
const SOCIAL_PLATFORMS = new Set([
  "facebook", "instagram", "tiktok", "x", "twitter", "linkedin", "youtube", "telegram",
  "mastodon", "bluesky", "threads", "reddit", "wykop", "forum",
]);

const metricValue = z.number().finite().min(0).max(1e12);

const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .url()
  .refine((u) => /^https?:\/\//i.test(u), { message: "Adres musi zaczynać się od http:// lub https://" });

const slug = z.string().trim().min(1).max(100).regex(/^[a-z0-9-]+$/, "Nieprawidłowy slug dziedziny");

export const importMentionSchema = z
  .object({
    url: httpUrl,
    title: z.string().trim().max(500).optional(),
    text: z.string().trim().max(20_000).optional(),
    summary: z.string().trim().max(20_000).optional(),
    platform: z
      .string()
      .trim()
      .toLowerCase()
      .max(40)
      .regex(/^[a-z0-9][a-z0-9:_.-]*$/, "Nieprawidłowa nazwa platformy")
      .optional(),
    type: z.enum(["article", "post"]).optional(),
    externalId: z.string().trim().min(1).max(200).optional(),
    author: z.string().trim().max(200).optional(),
    publisher: z.string().trim().max(200).optional(),
    publishedAt: z
      .string()
      .trim()
      .max(40)
      .refine((s) => !Number.isNaN(new Date(s).getTime()), { message: "Nieprawidłowa data publishedAt" })
      .optional(),
    lang: z.string().trim().max(10).optional(),
    metrics: z
      .object({
        likes: metricValue.optional(),
        shares: metricValue.optional(),
        comments: metricValue.optional(),
        views: metricValue.optional(),
        reactions: metricValue.optional(),
        replies: metricValue.optional(),
        quotes: metricValue.optional(),
        bookmarks: metricValue.optional(),
      })
      .strip()
      .optional(),
    domains: z.array(slug).max(20).optional(),
    phrases: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  })
  .strip()
  .refine((m) => Boolean(m.title || m.text || m.summary), {
    message: "Wymagane jest pole title albo text",
  });

export type ImportMention = z.infer<typeof importMentionSchema>;

const providerSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(40)
  .regex(/^[a-z0-9][a-z0-9_-]*$/, "Nieprawidłowa nazwa dostawcy");

export const importBodySchema = z.union([
  z.array(z.unknown()).max(IMPORT_MAX_ITEMS, `Maksymalnie ${IMPORT_MAX_ITEMS} pozycji na żądanie`),
  z.object({
    provider: providerSchema.optional(),
    items: z.array(z.unknown()).max(IMPORT_MAX_ITEMS, `Maksymalnie ${IMPORT_MAX_ITEMS} pozycji na żądanie`),
  }),
]);

export type ParsedImport = {
  provider: string;
  mentions: ImportMention[];
  rejected: { index: number; error: string }[];
};

/** Waliduje treść żądania; błąd całego żądania => `{ error }`, błędne pozycje => `rejected`. */
export function parseImportBody(body: unknown, defaultProvider = "import"): ParsedImport | { error: string } {
  const outer = importBodySchema.safeParse(body);
  if (!outer.success) {
    return { error: outer.error.issues[0]?.message ?? "Nieprawidłowy format danych" };
  }
  const raw = Array.isArray(outer.data) ? outer.data : outer.data.items;
  const provider = (!Array.isArray(outer.data) && outer.data.provider) || defaultProvider;
  const mentions: ImportMention[] = [];
  const rejected: ParsedImport["rejected"] = [];
  raw.forEach((entry, index) => {
    const parsed = importMentionSchema.safeParse(entry);
    if (parsed.success) mentions.push(parsed.data);
    else {
      const issue = parsed.error.issues[0];
      rejected.push({ index, error: `${issue?.path.join(".") || "pozycja"}: ${issue?.message ?? "błąd"}` });
    }
  });
  return { provider, mentions, rejected };
}

/** Wzmianka z importu => wspólny kształt MediaItem. */
export function mentionToMediaItem(m: ImportMention, provider: string): MediaItem {
  const platform = m.platform === "twitter" ? "x" : m.platform ?? provider;
  const isSocial = m.type ? m.type === "post" : SOCIAL_PLATFORMS.has(platform);
  const url = canonicalizeUrl(m.url);
  const text = m.text ?? m.summary ?? "";
  const metrics = m.metrics && Object.keys(m.metrics).length > 0 ? (m.metrics as MediaMetrics) : undefined;
  return {
    platform,
    sourceType: isSocial ? "SOCIAL" : "MEDIA",
    externalId: m.externalId ? `${platform}:${m.externalId}` : urlExternalId(url),
    url,
    title: m.title || titleFromText(text) || url,
    summary: truncate(text, isSocial ? 1000 : 600),
    author: m.author,
    publisher: m.publisher,
    publishedAt: m.publishedAt ? new Date(m.publishedAt) : undefined,
    metrics,
    domainSlugs: m.domains,
    matchedPhrases: m.phrases,
    // Dane z narzędzia monitoringu są już tematyczne — nie odrzucamy ich filtrem słów kluczowych.
    requireRelevance: false,
    lang: m.lang,
    raw: { provider, externalId: m.externalId },
  };
}

export type ImportResult = { accepted: number; itemsNew: number; itemsUpdated: number };

export async function importMentions(mentions: ImportMention[], provider: string): Promise<ImportResult> {
  const startedAt = new Date();
  const ctx = await loadMediaContext();
  const classification = classificationContext(ctx);
  const items = dedupMediaItems(
    mentions.map((m) => classifyMediaItem(mentionToMediaItem(m, provider), classification).item),
  );
  const domainRows = await prisma.domain.findMany({ select: { id: true, slug: true } });
  const domainIdBySlug = new Map(domainRows.map((d) => [d.slug, d.id]));

  let itemsNew = 0;
  let itemsUpdated = 0;
  for (const item of items) {
    if ((await upsertMediaItem(item, domainIdBySlug)) === "new") itemsNew++;
    else itemsUpdated++;
  }

  const hasSocial = items.some((i) => i.sourceType === "SOCIAL");
  await prisma.ingestionLog.create({
    data: {
      source: hasSocial ? "SOCIAL" : "MEDIA",
      platform: `import:${provider}`,
      startedAt,
      finishedAt: new Date(),
      status: "success",
      itemsFound: items.length,
      itemsNew,
      itemsUpdated,
    },
  });
  return { accepted: items.length, itemsNew, itemsUpdated };
}
