/**
 * Indekser wyszukiwania — generyczny dla wszystkich rodzajów danych.
 *
 *  - `indexDocument(doc)` / `indexDocuments(docs)` — tnie tekst na fragmenty,
 *    liczy osadzenia (jeśli dostawca jest skonfigurowany) i zapisuje SearchChunk
 *    wraz z tsvector; stan zapisuje w SearchDocument (hash treści + model osadzeń).
 *  - `indexPending()` — przyrostowo: przechodzi przez adaptery, indeksuje tylko
 *    rekordy nowe/zmienione (inny hash) lub osadzone innym modelem, usuwa z indeksu
 *    rekordy, które zniknęły ze źródła. Chroniony blokadą doradczą (jeden przebieg naraz).
 *  - `reindexAll()` — czyści indeks i buduje od zera (np. po zmianie dostawcy).
 */
import { createHash, randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "../../generated/prisma/client";
import { prisma as defaultDb } from "../db";
import { withAdvisoryLock } from "../ingest-lock";
import { SEARCH_ADAPTERS, type SearchAdapter } from "./adapters";
import { CHUNKER_VERSION, chunkText } from "./chunking";
import { getEmbeddingProvider, toVectorLiteral, type EmbeddingProvider } from "./embeddings";
import { ensureSearchSchema, tsvectorSql } from "./schema-sql";
import type { IndexableDocument } from "./types";

/** Klucz blokady doradczej indeksowania (inny niż blokada importu). */
export const SEARCH_INDEX_LOCK_KEY = 727_274_002;

/** Maks. długość tekstu wejściowego modelu osadzeń (tytuł + fragment). */
const EMBED_INPUT_MAX = 1600;
/** Ile fragmentów osadzać w jednym wywołaniu dostawcy. */
const EMBED_BATCH = 32;
/** Bezpiecznik: maks. liczba fragmentów jednego dokumentu (bardzo długie transkrypcje). */
const MAX_CHUNKS_PER_DOC = 200;

export type IndexOptions = {
  db?: PrismaClient;
  /** `undefined` → dostawca z env; `null` → bez osadzeń (tylko FTS). */
  provider?: EmbeddingProvider | null;
};

function resolveProvider(provider: EmbeddingProvider | null | undefined): EmbeddingProvider | null {
  return provider === undefined ? getEmbeddingProvider() : provider;
}

/** Hash treści dokumentu — zmiana dowolnego pola (lub algorytmu chunkowania) → ponowne indeksowanie. */
export function documentHash(doc: IndexableDocument): string {
  const payload = JSON.stringify([
    CHUNKER_VERSION,
    doc.docType,
    doc.source ?? null,
    doc.title,
    doc.text,
    doc.keywords ?? "",
    doc.url,
    doc.date ? new Date(doc.date).toISOString() : null,
    [...doc.domainIds].sort(),
    doc.visibility ?? "domain",
    doc.meta ?? null,
    // Dopisywane tylko gdy niepuste — nie zmienia hashy dokumentów zindeksowanych wcześniej.
    ...(doc.clientIds?.length ? [[...doc.clientIds].sort()] : []),
  ]);
  return createHash("sha256").update(payload).digest("hex");
}

type PreparedDoc = {
  doc: IndexableDocument;
  hash: string;
  chunks: string[];
  vectors: (number[] | null)[];
};

function prepareChunks(doc: IndexableDocument): string[] {
  const chunks = chunkText(doc.text).slice(0, MAX_CHUNKS_PER_DOC);
  // Dokument bez treści (np. sam tytuł) też jest wyszukiwalny — jeden pusty fragment.
  return chunks.length > 0 ? chunks : [""];
}

/** Osadza fragmenty wielu dokumentów w paczkach; błąd dostawcy → dokumenty bez wektorów (FTS działa dalej). */
async function embedAll(
  prepared: PreparedDoc[],
  provider: EmbeddingProvider | null,
): Promise<{ ok: boolean; error?: string }> {
  if (!provider) return { ok: true };
  const inputs: { p: PreparedDoc; i: number; text: string }[] = [];
  for (const p of prepared) {
    p.chunks.forEach((chunk, i) => {
      inputs.push({ p, i, text: `${p.doc.title}\n${chunk}`.slice(0, EMBED_INPUT_MAX) });
    });
  }
  try {
    for (let start = 0; start < inputs.length; start += EMBED_BATCH) {
      const batch = inputs.slice(start, start + EMBED_BATCH);
      const vectors = await provider.embedDocuments(batch.map((b) => b.text));
      if (vectors.length !== batch.length) throw new Error("Dostawca zwrócił niepoprawną liczbę wektorów.");
      batch.forEach((b, k) => {
        const v = vectors[k];
        if (v.length !== provider.dims) throw new Error(`Wektor ma wymiar ${v.length}, oczekiwano ${provider.dims}.`);
        b.p.vectors[b.i] = v;
      });
    }
    return { ok: true };
  } catch (err) {
    for (const p of prepared) p.vectors = p.chunks.map(() => null);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function writeDocument(db: PrismaClient, p: PreparedDoc, provider: EmbeddingProvider | null): Promise<void> {
  const { doc } = p;
  const embedded = provider !== null && p.vectors.every((v) => v !== null);
  const model = embedded ? provider.id : null;
  const dims = embedded ? provider.dims : null;
  const meta = JSON.stringify(doc.meta ?? {});
  const date = doc.date ? new Date(doc.date) : null;

  const rows = p.chunks.map((chunk, i) => {
    const vector = embedded ? toVectorLiteral(p.vectors[i]!) : null;
    return Prisma.sql`(
      ${randomUUID()}, ${doc.kind}, ${doc.refId}, ${i}, ${doc.docType}, ${doc.source ?? null},
      ${doc.title}, ${chunk}, ${doc.url}, ${date}, ${doc.domainIds}::text[], ${doc.visibility ?? "domain"},
      ${doc.clientIds ?? []}::text[], ${meta}::jsonb, ${tsvectorSql(doc.title, chunk, doc.keywords ?? "")}, ${vector}::vector, ${dims}, ${model}, now()
    )`;
  });

  await db.$transaction([
    db.$executeRaw`DELETE FROM "SearchChunk" WHERE kind = ${doc.kind} AND "refId" = ${doc.refId}`,
    db.$executeRaw`INSERT INTO "SearchChunk" (
        id, kind, "refId", "chunkIndex", "docType", source, title, text, url, date, "domainIds", visibility,
        "clientIds", meta, tsv, embedding, "embeddingDims", "embeddingModel", "createdAt")
      VALUES ${Prisma.join(rows)}`,
    db.searchDocument.upsert({
      where: { kind_refId: { kind: doc.kind, refId: doc.refId } },
      create: { kind: doc.kind, refId: doc.refId, hash: p.hash, chunkCount: p.chunks.length, embeddingModel: model },
      update: { hash: p.hash, chunkCount: p.chunks.length, embeddingModel: model, indexedAt: new Date() },
    }),
  ]);
}

export type IndexDocumentsResult = { documents: number; chunks: number; embeddingError?: string };

/** Indeksuje (lub nadpisuje) podane dokumenty. Publiczne API dla innych modułów. */
export async function indexDocuments(
  docs: IndexableDocument[],
  options: IndexOptions = {},
): Promise<IndexDocumentsResult> {
  if (docs.length === 0) return { documents: 0, chunks: 0 };
  const db = options.db ?? defaultDb;
  const provider = resolveProvider(options.provider);
  await ensureSearchSchema(db, provider?.dims);

  const prepared: PreparedDoc[] = docs.map((doc) => {
    validateDocument(doc);
    const chunks = prepareChunks(doc);
    return { doc, hash: documentHash(doc), chunks, vectors: chunks.map(() => null) };
  });
  const embedding = await embedAll(prepared, provider);
  if (!embedding.ok) console.warn(`[search] Osadzenia nie powiodły się (${embedding.error}) — zapisuję tylko FTS.`);

  let chunks = 0;
  for (const p of prepared) {
    await writeDocument(db, p, embedding.ok ? provider : null);
    chunks += p.chunks.length;
  }
  return { documents: prepared.length, chunks, embeddingError: embedding.error };
}

/** Indeksuje pojedynczy dokument: `indexDocument({ kind, refId, title, text, url, date, domainIds, meta, ... })`. */
export async function indexDocument(doc: IndexableDocument, options: IndexOptions = {}): Promise<IndexDocumentsResult> {
  return indexDocuments([doc], options);
}

/** Usuwa dokument z indeksu (np. po usunięciu rekordu źródłowego). */
export async function removeDocument(kind: string, refId: string, options: { db?: PrismaClient } = {}): Promise<void> {
  const db = options.db ?? defaultDb;
  await db.$transaction([
    db.$executeRaw`DELETE FROM "SearchChunk" WHERE kind = ${kind} AND "refId" = ${refId}`,
    db.searchDocument.deleteMany({ where: { kind, refId } }),
  ]);
}

function validateDocument(doc: IndexableDocument): void {
  if (!doc.kind || !doc.refId) throw new Error("indexDocument: wymagane pola kind i refId.");
  if (typeof doc.title !== "string" || typeof doc.text !== "string") {
    throw new Error(`indexDocument(${doc.kind}/${doc.refId}): title i text muszą być tekstem.`);
  }
}

// ─── Indeksowanie przyrostowe ────────────────────────────────────────────────

export type KindStats = {
  kind: string;
  scanned: number;
  indexed: number;
  unchanged: number;
  removed: number;
  chunks: number;
  ms: number;
  embeddingError?: string;
};

export type IndexRunSummary = {
  provider: string | null;
  kinds: KindStats[];
  durationMs: number;
};

export type IndexPendingOptions = IndexOptions & {
  /** Ogranicz do wybranych rodzajów (SearchChunk.kind). */
  kinds?: string[];
  adapters?: SearchAdapter[];
  /** Rekordów źródłowych na stronę. */
  pageSize?: number;
  /** Dokumentów na jedną paczkę osadzeń/zapisu. */
  batchSize?: number;
  onProgress?: (stats: KindStats) => void;
};

async function indexKind(
  db: PrismaClient,
  adapter: SearchAdapter,
  provider: EmbeddingProvider | null,
  options: IndexPendingOptions,
): Promise<KindStats> {
  const started = Date.now();
  const stats: KindStats = { kind: adapter.kind, scanned: 0, indexed: 0, unchanged: 0, removed: 0, chunks: 0, ms: 0 };
  const pageSize = options.pageSize ?? 500;
  const batchSize = options.batchSize ?? 25;

  const existing = new Map(
    (
      await db.searchDocument.findMany({
        where: { kind: adapter.kind },
        select: { refId: true, hash: true, embeddingModel: true },
      })
    ).map((d) => [d.refId, d]),
  );
  const wantedModel = provider?.id ?? null;
  const seen = new Set<string>();
  let pending: IndexableDocument[] = [];

  const flush = async () => {
    if (pending.length === 0) return;
    const result = await indexDocuments(pending, { db, provider });
    stats.indexed += result.documents;
    stats.chunks += result.chunks;
    if (result.embeddingError) stats.embeddingError = result.embeddingError;
    pending = [];
    options.onProgress?.({ ...stats, ms: Date.now() - started });
  };

  let afterId: string | undefined;
  for (;;) {
    const page = await adapter.loadPage({ db, afterId, take: pageSize });
    for (const doc of page.docs) {
      if (doc.kind !== adapter.kind) throw new Error(`Adapter ${adapter.kind} zwrócił dokument rodzaju ${doc.kind}.`);
      stats.scanned += 1;
      seen.add(doc.refId);
      const state = existing.get(doc.refId);
      // Bez wektorów (provider=null) dokument z wektorami też jest „aktualny” — nie kasujemy osadzeń.
      const modelOk = wantedModel === null || state?.embeddingModel === wantedModel;
      if (state && state.hash === documentHash(doc) && modelOk) {
        stats.unchanged += 1;
        continue;
      }
      pending.push(doc);
      if (pending.length >= batchSize) await flush();
    }
    if (!page.lastId || page.lastId === afterId) break;
    afterId = page.lastId;
  }
  await flush();

  // Rekordy usunięte ze źródła → usuń z indeksu.
  for (const refId of existing.keys()) {
    if (!seen.has(refId)) {
      await removeDocument(adapter.kind, refId, { db });
      stats.removed += 1;
    }
  }
  stats.ms = Date.now() - started;
  return stats;
}

/**
 * Przyrostowe indeksowanie wszystkich (lub wybranych) rodzajów danych.
 * Zwraca `{ status: "busy" }`, gdy inny przebieg indeksowania właśnie trwa.
 */
export async function indexPending(
  options: IndexPendingOptions = {},
): Promise<{ status: "ran"; summary: IndexRunSummary } | { status: "busy" }> {
  const run = await withAdvisoryLock(SEARCH_INDEX_LOCK_KEY, () => runIndex(options));
  return run.status === "ran" ? { status: "ran", summary: run.result } : { status: "busy" };
}

async function runIndex(options: IndexPendingOptions): Promise<IndexRunSummary> {
  const started = Date.now();
  const db = options.db ?? defaultDb;
  const provider = resolveProvider(options.provider);
  await ensureSearchSchema(db, provider?.dims);
  const adapters = (options.adapters ?? SEARCH_ADAPTERS).filter(
    (a) => !options.kinds || options.kinds.includes(a.kind),
  );
  const kinds: KindStats[] = [];
  for (const adapter of adapters) kinds.push(await indexKind(db, adapter, provider, options));
  return { provider: provider?.id ?? null, kinds, durationMs: Date.now() - started };
}

/** Czyści indeks (całość lub wybrane rodzaje) i buduje go od nowa. */
export async function reindexAll(
  options: IndexPendingOptions = {},
): Promise<{ status: "ran"; summary: IndexRunSummary } | { status: "busy" }> {
  const run = await withAdvisoryLock(SEARCH_INDEX_LOCK_KEY, async () => {
    const db = options.db ?? defaultDb;
    if (options.kinds) {
      await db.$executeRaw`DELETE FROM "SearchChunk" WHERE kind = ANY(${options.kinds}::text[])`;
      await db.searchDocument.deleteMany({ where: { kind: { in: options.kinds } } });
    } else {
      await db.$executeRaw`DELETE FROM "SearchChunk"`;
      await db.searchDocument.deleteMany({});
    }
    return runIndex(options);
  });
  return run.status === "ran" ? { status: "ran", summary: run.result } : { status: "busy" };
}

/** Statystyki indeksu (strona /szukaj, skrypt reindex). */
export async function getIndexStats(db: PrismaClient = defaultDb) {
  const rows = await db.$queryRaw<
    { kind: string; documents: bigint; chunks: bigint; embedded: bigint; model: string | null }[]
  >`SELECT kind, COUNT(DISTINCT "refId") AS documents, COUNT(*) AS chunks,
           COUNT(embedding) AS embedded, MAX("embeddingModel") AS model
      FROM "SearchChunk" GROUP BY kind ORDER BY kind`;
  return rows.map((r) => ({
    kind: r.kind,
    documents: Number(r.documents),
    chunks: Number(r.chunks),
    embedded: Number(r.embedded),
    model: r.model,
  }));
}
