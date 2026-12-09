/**
 * Import monitoringu mediów i social media — `ingestMedia()`.
 *
 * Przebieg:
 *  1. kontekst z bazy: aktywne dziedziny (+ słowa kluczowe, + angielskie terminy z
 *     `src/lib/domains.ts`) i aktywne frazy obserwowane (WatchPhrase),
 *  2. uruchomienie włączonych konektorów (Google News, RSS PL/UE, gov.pl, Telegram,
 *     Mastodon, Bluesky, YouTube, X, Apify, Composio…) — konektor bez klucza jest pomijany,
 *  3. klasyfikacja (dziedziny + frazy) i filtr istotności dla źródeł ogólnych,
 *  4. deduplikacja w przebiegu (externalId / kanoniczny URL / odcisk tytułu) oraz
 *     względem bazy (externalId, URL, ten sam tytuł z ostatnich dni),
 *  5. zapis `MonitoringItem` (MEDIA = artykuły, SOCIAL = wpisy) + tagi dziedzin,
 *  6. `IngestionLog` dla każdego konektora (pole `platform` = id konektora).
 *
 * Zdarzenie `ItemEvent` (zasila /alerty) powstaje tylko dla NOWYCH wzmianek, które
 * trafiły we frazę obserwowaną — inaczej setki artykułów dziennie zalałyby alerty.
 */
import { prisma } from "../db";
import { DOMAINS } from "../domains";
import type { MediaConnectorResult, MediaItem } from "../types";
import type { Prisma, SourceType } from "../../generated/prisma/client";
import { apifyConnectors } from "../connectors/media/apify";
import { blueskyConnector } from "../connectors/media/bluesky";
import { dedupMediaItems, titleFingerprint, urlKey } from "../connectors/media/canonical";
import { composioConnectors } from "../connectors/media/composio";
import { disabledConnectors, type MediaContext, type MediaDomain, type MediaPhrase } from "../connectors/media/config";
import { googleNewsConnector } from "../connectors/media/googleNews";
import { govPlConnector } from "../connectors/media/govpl";
import { errorMessage, mapLimit } from "../connectors/media/http";
import { mastodonConnector } from "../connectors/media/mastodon";
import { euRssConnector, polishRssConnector } from "../connectors/media/polishRss";
import { isSocialPlatform, isSocialWatchType, parseHandles, type MediaSocialWatch } from "../connectors/media/social";
import { telegramConnector } from "../connectors/media/telegram";
import type { MediaConnector } from "../connectors/media/types";
import { xConnector } from "../connectors/media/x";
import { youtubeConnector } from "../connectors/media/youtube";
import { classifyMediaItem, type ClassificationContext } from "./classify";

/** Wszystkie konektory mediów w kolejności priorytetu (pierwotne źródła przed agregatorami). */
export function mediaConnectors(env: NodeJS.ProcessEnv = process.env): MediaConnector[] {
  return [
    polishRssConnector,
    euRssConnector,
    govPlConnector,
    googleNewsConnector,
    telegramConnector,
    mastodonConnector,
    blueskyConnector,
    youtubeConnector,
    xConnector,
    ...apifyConnectors(env),
    ...composioConnectors(env),
  ];
}

export async function loadSocialWatches(): Promise<MediaSocialWatch[]> {
  const rows = await prisma.socialWatch.findMany({
    where: { active: true, OR: [{ clientId: null }, { client: { active: true } }] },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      type: true,
      value: true,
      handles: true,
      platforms: true,
      maxResults: true,
      domain: { select: { slug: true, active: true } },
      client: { select: { name: true } },
    },
  });
  return rows.flatMap((w): MediaSocialWatch[] => {
    if (!isSocialWatchType(w.type) || !w.value.trim()) return [];
    return [
      {
        id: w.id,
        type: w.type,
        value: w.value.trim(),
        handles: parseHandles(w.handles),
        platforms: w.platforms.filter(isSocialPlatform),
        domainSlug: w.domain?.active ? w.domain.slug : null,
        clientName: w.client?.name ?? null,
        maxResults: w.maxResults,
      },
    ];
  });
}

export async function loadMediaContext(env: NodeJS.ProcessEnv = process.env, now = new Date()): Promise<MediaContext> {
  const [domains, phrases, socialWatches] = await Promise.all([
    prisma.domain.findMany({
      where: { active: true },
      orderBy: { order: "asc" },
      select: { slug: true, name: true, keywords: { select: { term: true } } },
    }),
    prisma.watchPhrase.findMany({
      where: { active: true, OR: [{ clientId: null }, { client: { active: true } }] },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        phrase: true,
        region: true,
        domain: { select: { slug: true, active: true } },
        client: { select: { name: true } },
      },
    }),
    loadSocialWatches(),
  ]);
  const euByslug = new Map(DOMAINS.map((d) => [d.slug, d.euKeywords]));
  return {
    domains: domains.map(
      (d): MediaDomain => ({
        slug: d.slug,
        name: d.name,
        keywords: d.keywords.map((k) => k.term),
        euKeywords: euByslug.get(d.slug) ?? [],
      }),
    ),
    phrases: phrases.map(
      (p): MediaPhrase => ({
        id: p.id,
        phrase: p.phrase.trim(),
        domainSlug: p.domain?.active ? p.domain.slug : null,
        clientName: p.client?.name ?? null,
        region: p.region,
      }),
    ),
    socialWatches,
    now,
    env,
  };
}

/** Reguły klasyfikacji: polskie słowa kluczowe dziedzin + angielskie terminy (media UE). */
export function classificationContext(ctx: MediaContext): ClassificationContext {
  return {
    domains: ctx.domains.map((d) => ({ slug: d.slug, keywords: [...d.keywords, ...(d.euKeywords ?? [])] })),
    phrases: ctx.phrases.map((p) => ({ phrase: p.phrase, domainSlug: p.domainSlug })),
  };
}

export type ConnectorRunSummary = {
  connector: string;
  label: string;
  source: SourceType;
  status: "success" | "error" | "skipped";
  /** Wzmianki zwrócone przez konektor. */
  fetched: number;
  /** Po filtrze istotności. */
  relevant: number;
  itemsNew: number;
  itemsUpdated: number;
  errorMessage?: string;
  note?: string;
};

export type MediaIngestSummary = {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  /** Unikalne wzmianki po deduplikacji w przebiegu. */
  unique: number;
  itemsNew: number;
  itemsUpdated: number;
  connectors: ConnectorRunSummary[];
};

type Tagged = { item: MediaItem; connector: string };

const RAW_MAX = 4000;

function rawJson(item: MediaItem): string | undefined {
  if (item.raw === undefined) return undefined;
  try {
    const s = JSON.stringify(item.raw);
    return s.length > RAW_MAX ? s.slice(0, RAW_MAX) : s;
  } catch {
    return undefined;
  }
}

function itemKind(item: MediaItem) {
  return item.sourceType === "SOCIAL" ? ("WPIS_SOCIAL" as const) : ("ARTYKUL_MEDIALNY" as const);
}

/** Pola zapisu wspólne dla create/update. */
function itemData(item: MediaItem) {
  return {
    kind: itemKind(item),
    status: "OPUBLIKOWANY" as const,
    title: item.title.slice(0, 500),
    summary: item.summary,
    institution: item.publisher?.slice(0, 200),
    url: item.url,
    documentDate: item.publishedAt,
    publishedAt: item.publishedAt,
    platform: item.platform,
    author: item.author?.slice(0, 200),
    metrics: item.metrics && Object.keys(item.metrics).length > 0 ? (item.metrics as Prisma.InputJsonValue) : undefined,
    lang: item.lang?.slice(0, 10),
    region: item.region ?? "pl",
    raw: rawJson(item),
    isFallback: false,
  };
}

/** Szuka w bazie już zapisanej wzmianki o tym samym artykule/wpisie. */
async function findExisting(item: MediaItem) {
  const source = item.sourceType;
  const byId = await prisma.monitoringItem.findUnique({
    where: { source_externalId: { source, externalId: item.externalId } },
    select: { id: true, matchedPhrases: true, platform: true },
  });
  if (byId) return byId;

  const byUrl = await prisma.monitoringItem.findFirst({
    where: { source, url: item.url },
    select: { id: true, matchedPhrases: true, platform: true },
  });
  if (byUrl) return byUrl;

  // Ten sam artykuł z innego źródła (np. Google News vs RSS wydawcy) — identyczny tytuł z ostatnich 7 dni.
  if (source === "MEDIA" && titleFingerprint(item.title)) {
    return prisma.monitoringItem.findFirst({
      where: {
        source,
        title: { equals: item.title, mode: "insensitive" },
        createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
      },
      select: { id: true, matchedPhrases: true, platform: true },
    });
  }
  return null;
}

/** Zapisuje jedną wzmiankę. Zwraca "new" | "updated". */
export async function upsertMediaItem(
  item: MediaItem,
  domainIdBySlug: Map<string, string>,
): Promise<"new" | "updated"> {
  const domainIds = (item.domainSlugs ?? []).map((s) => domainIdBySlug.get(s)).filter((x): x is string => !!x);
  const phrases = item.matchedPhrases ?? [];
  const existing = await findExisting(item);

  if (!existing) {
    const created = await prisma.monitoringItem.create({
      data: {
        source: item.sourceType,
        externalId: item.externalId,
        ...itemData(item),
        matchedPhrases: phrases,
        domains: { create: domainIds.map((domainId) => ({ domainId })) },
      },
      select: { id: true },
    });
    if (phrases.length > 0 && item.alert !== false) {
      await prisma.itemEvent.create({
        data: { itemId: created.id, type: "new", label: `Nowa wzmianka: ${phrases.join(", ")}`.slice(0, 300), date: new Date() },
      });
    }
    return "new";
  }

  // Istniejąca pozycja: odświeżamy liczniki/treść, frazy i dziedziny tylko DOPISUJEMY.
  // Wzmianka zapisana z pierwotnego źródła (RSS) nie jest nadpisywana przez agregator (Google News).
  const keepOriginal =
    existing.platform !== null && existing.platform !== item.platform && item.platform === "google-news";
  await prisma.monitoringItem.update({
    where: { id: existing.id },
    data: {
      ...(keepOriginal ? {} : itemData(item)),
      matchedPhrases: Array.from(new Set([...existing.matchedPhrases, ...phrases])),
    },
  });
  if (domainIds.length > 0) {
    await prisma.itemDomain.createMany({
      data: domainIds.map((domainId) => ({ itemId: existing.id, domainId })),
      skipDuplicates: true,
    });
  }
  return "updated";
}

async function runConnector(
  connector: MediaConnector,
  ctx: MediaContext,
): Promise<{ result: MediaConnectorResult; startedAt: Date }> {
  const startedAt = new Date();
  const reason = connector.checkConfig(ctx.env);
  if (reason) return { result: { items: [], isFallback: false, skipped: true, skipReason: reason }, startedAt };
  try {
    return { result: await connector.run(ctx), startedAt };
  } catch (err) {
    return { result: { items: [], isFallback: false, errorMessage: errorMessage(err) }, startedAt };
  }
}

export type IngestMediaOptions = {
  env?: NodeJS.ProcessEnv;
  now?: Date;
  /** Podmiana listy konektorów (testy / uruchomienie wybranych). */
  connectors?: MediaConnector[];
  /** Tylko wybrane konektory (id lub prefiks, np. "composio"). */
  only?: string[];
};

export async function ingestMedia(options: IngestMediaOptions = {}): Promise<MediaIngestSummary> {
  const env = options.env ?? process.env;
  const started = Date.now();
  const ctx = await loadMediaContext(env, options.now ?? new Date());
  const classification = classificationContext(ctx);
  const disabled = disabledConnectors(env);

  let connectors = (options.connectors ?? mediaConnectors(env)).filter(
    (c) => !disabled.has(c.id.toLowerCase()) && !disabled.has(c.id.split(":")[0].toLowerCase()),
  );
  if (options.only?.length) {
    connectors = connectors.filter((c) => options.only!.some((o) => c.id === o || c.id.startsWith(`${o}:`)));
  }

  const runs = await mapLimit(connectors, 4, (c) => runConnector(c, ctx));

  const summaries: ConnectorRunSummary[] = [];
  const tagged: Tagged[] = [];
  connectors.forEach((connector, i) => {
    const { result } = runs[i];
    let relevant = 0;
    for (const raw of result.items) {
      const { item, relevant: ok } = classifyMediaItem(raw, classification);
      if (!ok) continue;
      relevant++;
      tagged.push({ item, connector: connector.id });
    }
    summaries.push({
      connector: connector.id,
      label: connector.label,
      source: connector.sourceType,
      status: result.skipped ? "skipped" : result.errorMessage && result.items.length === 0 ? "error" : "success",
      fetched: result.items.length,
      relevant,
      itemsNew: 0,
      itemsUpdated: 0,
      errorMessage: result.skipped ? result.skipReason : result.errorMessage,
      note: result.note,
    });
  });

  // Deduplikacja w obrębie przebiegu; zapamiętujemy, który konektor "wygrał" daną wzmiankę.
  const ownerByKey = new Map<string, string>();
  for (const t of tagged) {
    const k = `${t.item.sourceType}|${urlKey(t.item.url)}`;
    if (!ownerByKey.has(k)) ownerByKey.set(k, t.connector);
  }
  const unique = dedupMediaItems(tagged.map((t) => t.item));

  const domainRows = await prisma.domain.findMany({ select: { id: true, slug: true } });
  const domainIdBySlug = new Map(domainRows.map((d) => [d.slug, d.id]));
  const bySummary = new Map(summaries.map((s) => [s.connector, s]));

  let itemsNew = 0;
  let itemsUpdated = 0;
  for (const item of unique) {
    const owner = ownerByKey.get(`${item.sourceType}|${urlKey(item.url)}`);
    const summary = owner ? bySummary.get(owner) : undefined;
    try {
      const outcome = await upsertMediaItem(item, domainIdBySlug);
      if (outcome === "new") {
        itemsNew++;
        if (summary) summary.itemsNew++;
      } else {
        itemsUpdated++;
        if (summary) summary.itemsUpdated++;
      }
    } catch (err) {
      console.error(`[media] Nie udało się zapisać ${item.url}:`, errorMessage(err));
    }
  }

  await prisma.ingestionLog.createMany({
    data: connectors.map((c, i) => {
      const s = bySummary.get(c.id)!;
      const message = [s.errorMessage, s.note].filter(Boolean).join(" · ");
      return {
        source: c.sourceType,
        platform: c.id,
        startedAt: runs[i].startedAt,
        finishedAt: new Date(),
        status: s.status,
        itemsFound: s.relevant,
        itemsNew: s.itemsNew,
        itemsUpdated: s.itemsUpdated,
        errorMessage: message ? message.slice(0, 2000) : undefined,
      };
    }),
  });

  const finished = Date.now();
  return {
    startedAt: new Date(started).toISOString(),
    finishedAt: new Date(finished).toISOString(),
    durationMs: finished - started,
    unique: unique.length,
    itemsNew,
    itemsUpdated,
    connectors: summaries,
  };
}
