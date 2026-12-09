/**
 * Wyszukiwanie hybrydowe: pełnotekstowe (tsvector 'simple' + unaccent, prefiksy
 * polskich rdzeni) + semantyczne (kNN na wektorach pgvector), połączone
 * Reciprocal Rank Fusion. Zakres klienta (CLIENT) jest stosowany w SQL obu
 * gałęzi oraz ponownie po pobraniu wyników (`chunkVisible`).
 */
import { Prisma, type PrismaClient } from "../../generated/prisma/client";
import { prisma as defaultDb } from "../db";
import { getEmbeddingProvider, toVectorLiteral, type EmbeddingProvider } from "./embeddings";
import { highlightSegments, makeSnippet } from "./highlight";
import { hasPositiveTerms, highlightStems, parseQuery, phrasesTsQuery, toTsQuery, type ParsedQuery } from "./query";
import { reciprocalRankFusion } from "./rrf";
import { ensureSearchSchema } from "./schema-sql";
import { chunkVisible, scopeSql, type AccessScope } from "./scope";
import { foldWord, stemPl, tokenize, STOPWORDS } from "./text";
import type { DocType, SnippetSegment } from "./types";

export type SearchFilters = {
  docTypes?: string[];
  sources?: string[];
  domainIds?: string[];
  kinds?: string[];
  from?: Date;
  to?: Date;
  /**
   * Zawężenie „do klienta” (karta klienta): dokument musi dotyczyć którejś z dziedzin,
   * być udostępniony któremuś z klientów ALBO zawierać którąś z fraz (OR w obrębie,
   * AND z pozostałymi filtrami). Nie poszerza zakresu widoczności.
   */
  related?: { domainIds?: string[]; clientIds?: string[]; phrases?: string[] };
};

export type SearchHit = {
  kind: string;
  refId: string;
  docType: DocType;
  source: string | null;
  title: string;
  url: string;
  date: Date | null;
  domainIds: string[];
  meta: Record<string, unknown>;
  chunkIndex: number;
  /** Tekst najlepszego fragmentu. */
  text: string;
  snippet: SnippetSegment[];
  /** Tytuł podzielony na segmenty z podświetleniem trafień. */
  titleSegments: SnippetSegment[];
  score: number;
  /** Pozycja w gałęzi FTS / wektorowej (1-based) najlepszego fragmentu; null = brak. */
  ftsRank: number | null;
  vectorRank: number | null;
  vectorDistance: number | null;
  /** Ile fragmentów dokumentu trafiło do wyników. */
  matchedChunks: number;
};

export type SearchMode = "hybrid" | "fts" | "vector" | "browse";

export type SearchResult = {
  hits: SearchHit[];
  /** Liczba dokumentów wg typu wśród wszystkich kandydatów (przed `limit`). */
  typeCounts: Record<string, number>;
  total: number;
  mode: SearchMode;
  stems: string[];
  tookMs: number;
  /** Błąd gałęzi wektorowej (np. model nie załadowany) — wyniki są wtedy tylko z FTS. */
  vectorError?: string;
};

export type SearchOptions = {
  q: string;
  scope: AccessScope;
  filters?: SearchFilters;
  limit?: number;
  db?: PrismaClient;
  /** `undefined` → dostawca z env; `null` → tylko FTS. */
  provider?: EmbeddingProvider | null;
  /** Próg odległości kosinusowej dla gałęzi wektorowej (domyślnie wg dostawcy lub SEARCH_VECTOR_MAX_DISTANCE). */
  maxDistance?: number;
  /** Frazy podbijające ranking (np. marka klienta) — dokumenty z frazą dostają dodatkową listę w RRF. */
  boostPhrases?: string[];
};

/** Ilu kandydatów pobiera każda gałąź przed fuzją. */
const CANDIDATES = 80;
/** Poniżej tylu trafień zapytania AND dokładamy zapytanie OR (pytania w języku naturalnym). */
const MIN_AND_HITS = 5;
/**
 * Wagi list w RRF: [FTS „wszystkie słowa”, FTS „dowolne słowo” (fallback), kNN].
 * Trafienia OR są słabym sygnałem (np. samo „morze” z pytania o „wiatraki na morzu”),
 * więc nie mogą przeważyć mocnych wyników semantycznych.
 */
export const FUSION_WEIGHTS = [1, 0.35, 1] as const;

export type ChunkRow = {
  id: string;
  kind: string;
  refId: string;
  chunkIndex: number;
  docType: string;
  source: string | null;
  title: string;
  text: string;
  url: string;
  date: Date | null;
  domainIds: string[];
  visibility: string;
  clientIds: string[] | null;
  meta: Record<string, unknown> | null;
};

/** Warunki filtrów użytkownika (AND) dla aliasu `c`. Nie mogą poszerzyć zakresu — łączone z scopeSql. */
export function filtersSql(f: SearchFilters = {}): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  if (f.docTypes?.length) parts.push(Prisma.sql`c."docType" = ANY(${f.docTypes}::text[])`);
  if (f.sources?.length) parts.push(Prisma.sql`c.source = ANY(${f.sources}::text[])`);
  if (f.kinds?.length) parts.push(Prisma.sql`c.kind = ANY(${f.kinds}::text[])`);
  if (f.domainIds?.length) parts.push(Prisma.sql`c."domainIds" && ${f.domainIds}::text[]`);
  if (f.from) parts.push(Prisma.sql`c.date >= ${f.from}`);
  if (f.to) parts.push(Prisma.sql`c.date <= ${f.to}`);
  if (f.related) {
    const any: Prisma.Sql[] = [];
    if (f.related.domainIds?.length) any.push(Prisma.sql`c."domainIds" && ${f.related.domainIds}::text[]`);
    if (f.related.clientIds?.length) any.push(Prisma.sql`c."clientIds" && ${f.related.clientIds}::text[]`);
    const tsq = phrasesTsQuery(f.related.phrases ?? []);
    if (tsq) any.push(Prisma.sql`c.tsv @@ to_tsquery('simple', ${tsq})`);
    parts.push(any.length ? Prisma.sql`(${Prisma.join(any, " OR ")})` : Prisma.sql`FALSE`);
  }
  return parts.length ? Prisma.join(parts, " AND ") : Prisma.sql`TRUE`;
}

function maxDistanceFor(provider: EmbeddingProvider, override?: number): number {
  if (override !== undefined) return override;
  const env = Number(process.env.SEARCH_VECTOR_MAX_DISTANCE);
  return Number.isFinite(env) && env > 0 ? env : provider.defaultMaxDistance;
}

function dimsSql(dims: number): Prisma.Sql {
  if (!Number.isInteger(dims) || dims <= 0 || dims > 16000) throw new Error(`Nieprawidłowy wymiar: ${dims}`);
  return Prisma.raw(String(dims));
}

async function ftsCandidates(db: PrismaClient, tsq: string, where: Prisma.Sql, limit: number) {
  return db.$queryRaw<{ id: string; rank: number }[]>`
    SELECT c.id, ts_rank_cd(c.tsv, q, 1) AS rank
      FROM "SearchChunk" c, to_tsquery('simple', ${tsq}) q
     WHERE c.tsv @@ q AND ${where}
     ORDER BY rank DESC, c.date DESC NULLS LAST, c.id
     LIMIT ${limit}`;
}

async function vectorCandidates(
  db: PrismaClient,
  provider: EmbeddingProvider,
  vector: number[],
  where: Prisma.Sql,
  limit: number,
) {
  const n = dimsSql(provider.dims);
  const literal = toVectorLiteral(vector);
  // Filtry (zakres klienta, typ, data) działają jako post-filtr HNSW — zwiększamy ef_search,
  // żeby przy restrykcyjnych filtrach nadal zebrać wystarczająco kandydatów.
  return db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL hnsw.ef_search = 200");
    return tx.$queryRaw<{ id: string; distance: number }[]>`
      SELECT c.id, (c.embedding::vector(${n}) <=> ${literal}::vector(${n})) AS distance
        FROM "SearchChunk" c
       WHERE c."embeddingDims" = ${provider.dims} AND c."embeddingModel" = ${provider.id} AND ${where}
       ORDER BY c.embedding::vector(${n}) <=> ${literal}::vector(${n})
       LIMIT ${limit}`;
  });
}

async function loadChunks(db: PrismaClient, ids: string[]): Promise<Map<string, ChunkRow>> {
  if (ids.length === 0) return new Map();
  const rows = await db.$queryRaw<ChunkRow[]>`
    SELECT id, kind, "refId", "chunkIndex", "docType", source, title, text, url, date, "domainIds", visibility,
           "clientIds", meta
      FROM "SearchChunk" WHERE id = ANY(${ids}::text[])`;
  return new Map(rows.map((r) => [r.id, r]));
}

type RankedChunk = {
  id: string;
  score: number;
  ftsRank: number | null;
  vectorRank: number | null;
  vectorDistance: number | null;
};

/** Grupuje fragmenty w dokumenty (najlepszy fragment reprezentuje dokument). */
export function groupByDocument<T extends { score: number }>(
  ranked: (T & { row: ChunkRow })[],
): { best: T & { row: ChunkRow }; count: number }[] {
  const byDoc = new Map<string, { best: T & { row: ChunkRow }; count: number }>();
  for (const r of ranked) {
    const key = `${r.row.kind}\u0000${r.row.refId}`;
    const entry = byDoc.get(key);
    if (!entry) byDoc.set(key, { best: r, count: 1 });
    else {
      entry.count += 1;
      if (r.score > entry.best.score) entry.best = r;
    }
  }
  return [...byDoc.values()];
}

function toHit(r: RankedChunk & { row: ChunkRow }, count: number, stems: string[]): SearchHit {
  const row = r.row;
  return {
    kind: row.kind,
    refId: row.refId,
    docType: row.docType as DocType,
    source: row.source,
    title: row.title,
    url: row.url,
    date: row.date,
    domainIds: row.domainIds,
    meta: row.meta ?? {},
    chunkIndex: row.chunkIndex,
    text: row.text,
    snippet: makeSnippet(row.text || row.title, stems),
    titleSegments: highlightSegments(row.title, stems),
    score: r.score,
    ftsRank: r.ftsRank,
    vectorRank: r.vectorRank,
    vectorDistance: r.vectorDistance,
    matchedChunks: count,
  };
}

function countTypes(hits: { docType: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const h of hits) out[h.docType] = (out[h.docType] ?? 0) + 1;
  return out;
}

async function browse(db: PrismaClient, where: Prisma.Sql, limit: number, started: number): Promise<SearchResult> {
  const rows = await db.$queryRaw<ChunkRow[]>`
    SELECT id, kind, "refId", "chunkIndex", "docType", source, title, text, url, date, "domainIds", visibility,
           "clientIds", meta
      FROM "SearchChunk" c
     WHERE c."chunkIndex" = 0 AND ${where}
     ORDER BY c.date DESC NULLS LAST, c.id
     LIMIT ${limit}`;
  const counts = await db.$queryRaw<{ docType: string; n: bigint }[]>`
    SELECT c."docType", COUNT(*) AS n FROM "SearchChunk" c WHERE c."chunkIndex" = 0 AND ${where} GROUP BY 1`;
  const hits = rows.map((row) =>
    toHit({ id: row.id, score: 0, ftsRank: null, vectorRank: null, vectorDistance: null, row }, 1, []),
  );
  const typeCounts = Object.fromEntries(counts.map((c) => [c.docType, Number(c.n)]));
  return {
    hits,
    typeCounts,
    total: Object.values(typeCounts).reduce((a, b) => a + b, 0),
    mode: "browse",
    stems: [],
    tookMs: Date.now() - started,
  };
}

/** Główne wyszukiwanie: FTS + kNN → RRF → grupowanie po dokumencie. */
export async function hybridSearch(options: SearchOptions): Promise<SearchResult> {
  const started = Date.now();
  const db = options.db ?? defaultDb;
  const provider = options.provider === undefined ? getEmbeddingProvider() : options.provider;
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 100);
  await ensureSearchSchema(db, provider?.dims);

  const where = Prisma.sql`${scopeSql(options.scope)} AND ${filtersSql(options.filters)}`;
  const q = options.q.trim();
  const parsed = parseQuery(q);
  if (!hasPositiveTerms(parsed) && !q.replace(/[-"„”\s]/g, "")) return browse(db, where, limit, started);

  const stems = highlightStems(parsed);
  const fts = await runFts(db, parsed, where);

  let vectorIds: string[] = [];
  const distances = new Map<string, number>();
  let vectorError: string | undefined;
  if (provider) {
    try {
      const vector = await provider.embedQuery(q);
      const maxDistance = maxDistanceFor(provider, options.maxDistance);
      const rows = await vectorCandidates(db, provider, vector, where, CANDIDATES);
      for (const r of rows) {
        if (r.distance <= maxDistance) {
          vectorIds.push(r.id);
          distances.set(r.id, r.distance);
        }
      }
      // Wykluczenia (-słowo) obowiązują też dla wyników semantycznych.
      if (parsed.excluded.length > 0 && vectorIds.length > 0) vectorIds = await dropExcluded(db, parsed, vectorIds);
    } catch (err) {
      vectorError = err instanceof Error ? err.message : String(err);
      console.warn(`[search] Gałąź wektorowa niedostępna: ${vectorError}`);
    }
  }

  const boostIds = await boostCandidates(db, options.boostPhrases, [...fts.and, ...fts.or, ...vectorIds]);
  const fused = reciprocalRankFusion([fts.and, fts.or, vectorIds, boostIds], {
    weights: [...FUSION_WEIGHTS, BOOST_WEIGHT],
  });
  const rows = await loadChunks(
    db,
    fused.map((f) => f.id),
  );
  const ranked = fused
    .map((f) => ({
      id: f.id,
      score: f.score,
      ftsRank: f.ranks[0] ?? (f.ranks[1] === null ? null : fts.and.length + f.ranks[1]),
      vectorRank: f.ranks[2],
      vectorDistance: distances.get(f.id) ?? null,
      row: rows.get(f.id)!,
    }))
    .filter((r) => r.row && chunkVisible(r.row, options.scope));

  const docs = groupByDocument(ranked).sort((a, b) => b.best.score - a.best.score);
  const hits = docs.slice(0, limit).map((d) => toHit(d.best, d.count, stems));

  return {
    hits,
    typeCounts: countTypes(docs.map((d) => ({ docType: d.best.row.docType }))),
    total: docs.length,
    mode: provider && !vectorError ? (fts.and.length + fts.or.length > 0 ? "hybrid" : "vector") : "fts",
    stems,
    tookMs: Date.now() - started,
    vectorError,
  };
}

/** Waga listy „frazy klienta” w RRF — podbija, ale nie wprowadza dokumentów spoza kandydatów. */
export const BOOST_WEIGHT = 0.5;

/** Kandydaci (w kolejności wejściowej), którzy zawierają którąś z fraz podbijających. */
async function boostCandidates(db: PrismaClient, phrases: string[] | undefined, candidates: string[]): Promise<string[]> {
  const tsq = phrasesTsQuery(phrases ?? []);
  if (!tsq || candidates.length === 0) return [];
  const unique = [...new Set(candidates)];
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT c.id FROM "SearchChunk" c WHERE c.id = ANY(${unique}::text[]) AND c.tsv @@ to_tsquery('simple', ${tsq})`;
  const hit = new Set(rows.map((r) => r.id));
  return unique.filter((id) => hit.has(id));
}

async function runFts(db: PrismaClient, parsed: ParsedQuery, where: Prisma.Sql) {
  const andQuery = toTsQuery(parsed, "and");
  const out = { and: [] as string[], or: [] as string[] };
  if (!andQuery) return out;
  out.and = (await ftsCandidates(db, andQuery, where, CANDIDATES)).map((r) => r.id);
  const positiveCount = parsed.terms.length + parsed.phrases.length;
  if (out.and.length < MIN_AND_HITS && positiveCount > 1) {
    const orQuery = toTsQuery(parsed, "or");
    if (orQuery) {
      const seen = new Set(out.and);
      out.or = (await ftsCandidates(db, orQuery, where, CANDIDATES)).map((r) => r.id).filter((id) => !seen.has(id));
    }
  }
  return out;
}

async function dropExcluded(db: PrismaClient, parsed: ParsedQuery, ids: string[]): Promise<string[]> {
  const exclusion = parsed.excluded.map((t) => `${t}:*`).join(" | ");
  const blocked = await db.$queryRaw<{ id: string }[]>`
    SELECT c.id FROM "SearchChunk" c WHERE c.id = ANY(${ids}::text[]) AND c.tsv @@ to_tsquery('simple', ${exclusion})`;
  const set = new Set(blocked.map((b) => b.id));
  return ids.filter((id) => !set.has(id));
}

// ─── „Podobne” (more like this) ──────────────────────────────────────────────

export type MoreLikeThisResult = {
  source: { kind: string; refId: string; title: string; url: string; docType: DocType } | null;
  hits: SearchHit[];
  mode: "vector" | "fts" | "none";
};

/** Najważniejsze słowa tekstu (do zapytania OR, gdy brak osadzeń). */
export function keyStems(text: string, max = 12): string[] {
  const counts = new Map<string, number>();
  for (const token of tokenize(text)) {
    const folded = foldWord(token);
    if (folded.length < 4 || STOPWORDS.has(folded) || /^\d+$/.test(folded)) continue;
    const stem = stemPl(folded);
    counts.set(stem, (counts.get(stem) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, max)
    .map(([s]) => s);
}

export async function moreLikeThis(options: {
  kind: string;
  refId: string;
  scope: AccessScope;
  filters?: SearchFilters;
  limit?: number;
  db?: PrismaClient;
  provider?: EmbeddingProvider | null;
}): Promise<MoreLikeThisResult> {
  const db = options.db ?? defaultDb;
  const provider = options.provider === undefined ? getEmbeddingProvider() : options.provider;
  const limit = Math.min(Math.max(options.limit ?? 10, 1), 50);
  await ensureSearchSchema(db, provider?.dims);

  const sourceRows = await db.$queryRaw<(ChunkRow & { embeddingModel: string | null })[]>`
    SELECT id, kind, "refId", "chunkIndex", "docType", source, title, text, url, date, "domainIds", visibility,
           "clientIds", meta, "embeddingModel"
      FROM "SearchChunk" WHERE kind = ${options.kind} AND "refId" = ${options.refId} ORDER BY "chunkIndex"`;
  // Dokument spoza zakresu traktujemy jak nieistniejący (bez ujawniania, że jest w indeksie).
  if (sourceRows.length === 0 || !chunkVisible(sourceRows[0], options.scope)) {
    return { source: null, hits: [], mode: "none" };
  }
  const first = sourceRows[0];
  const source = {
    kind: first.kind,
    refId: first.refId,
    title: first.title,
    url: first.url,
    docType: first.docType as DocType,
  };
  const where = Prisma.sql`${scopeSql(options.scope)} AND ${filtersSql(options.filters)}
    AND NOT (c.kind = ${options.kind} AND c."refId" = ${options.refId})`;

  let ranked: (RankedChunk & { row: ChunkRow })[] = [];
  let mode: MoreLikeThisResult["mode"] = "fts";

  if (provider && sourceRows.some((r) => r.embeddingModel === provider.id)) {
    const n = dimsSql(provider.dims);
    const avg = await db.$queryRaw<{ v: string | null }[]>`
      SELECT avg(embedding::vector(${n}))::text AS v FROM "SearchChunk"
       WHERE kind = ${options.kind} AND "refId" = ${options.refId} AND "embeddingModel" = ${provider.id}`;
    const literal = avg[0]?.v;
    if (literal) {
      const rows = await db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL hnsw.ef_search = 200");
        return tx.$queryRaw<{ id: string; distance: number }[]>`
          SELECT c.id, (c.embedding::vector(${n}) <=> ${literal}::vector(${n})) AS distance
            FROM "SearchChunk" c
           WHERE c."embeddingDims" = ${provider.dims} AND c."embeddingModel" = ${provider.id} AND ${where}
           ORDER BY c.embedding::vector(${n}) <=> ${literal}::vector(${n})
           LIMIT ${limit * 5}`;
      });
      const chunkRows = await loadChunks(
        db,
        rows.map((r) => r.id),
      );
      ranked = rows.map((r, i) => ({
        id: r.id,
        score: 1 - r.distance,
        ftsRank: null,
        vectorRank: i + 1,
        vectorDistance: r.distance,
        row: chunkRows.get(r.id)!,
      }));
      mode = "vector";
    }
  }

  if (mode === "fts") {
    const stems = keyStems(`${first.title}\n${first.title}\n${sourceRows.map((r) => r.text).join("\n")}`);
    if (stems.length === 0) return { source, hits: [], mode: "none" };
    const tsq = toTsQuery({ terms: stems, phrases: [], excluded: [] }, "or")!;
    const rows = await ftsCandidates(db, tsq, where, limit * 5);
    const chunkRows = await loadChunks(
      db,
      rows.map((r) => r.id),
    );
    ranked = rows.map((r, i) => ({
      id: r.id,
      score: r.rank,
      ftsRank: i + 1,
      vectorRank: null,
      vectorDistance: null,
      row: chunkRows.get(r.id)!,
    }));
  }

  const visible = ranked.filter((r) => r.row && chunkVisible(r.row, options.scope));
  const docs = groupByDocument(visible).sort((a, b) => b.best.score - a.best.score);
  return { source, hits: docs.slice(0, limit).map((d) => toHit(d.best, d.count, [])), mode };
}
