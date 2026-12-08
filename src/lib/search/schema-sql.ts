/**
 * Elementy bazy, których Prisma nie wyraża (idempotentne, wywoływane leniwie):
 *  - rozszerzenia `vector` i `unaccent`,
 *  - funkcja IMMUTABLE `search_unaccent(text)` (sam `unaccent()` jest STABLE, więc nie
 *    nadaje się do indeksów/wyrażeń generowanych); bez rozszerzenia unaccent → identyczność,
 *  - indeks HNSW na wektorach danego wymiaru — indeks wyrażeniowy częściowy
 *    `(embedding::vector(N)) WHERE "embeddingDims" = N`, dzięki czemu kolumna może
 *    przechowywać wektory różnych dostawców, a `prisma db push` go nie usuwa
 *    (Prisma pomija indeksy wyrażeniowe; GIN-y na tsv/domainIds są w schema.prisma).
 */
import { Prisma, type PrismaClient } from "../../generated/prisma/client";

type Db = Pick<PrismaClient, "$executeRawUnsafe" | "$queryRawUnsafe">;

const globalForSchema = globalThis as unknown as { searchSchemaReady?: Set<string> };

function memo(): Set<string> {
  globalForSchema.searchSchemaReady ??= new Set();
  return globalForSchema.searchSchemaReady;
}

async function tryExec(db: Db, sql: string): Promise<boolean> {
  try {
    await db.$executeRawUnsafe(sql);
    return true;
  } catch {
    return false;
  }
}

async function functionExists(db: Db): Promise<boolean> {
  const rows = await db.$queryRawUnsafe<{ ok: boolean }[]>(
    "SELECT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'search_unaccent') AS ok",
  );
  return Boolean(rows[0]?.ok);
}

/** Rozszerzenia + funkcja search_unaccent. */
export async function ensureSearchFunctions(db: Db): Promise<void> {
  const key = "functions";
  if (memo().has(key)) return;
  await tryExec(db, "CREATE EXTENSION IF NOT EXISTS vector");
  const hasUnaccent = await tryExec(db, "CREATE EXTENSION IF NOT EXISTS unaccent");
  if (!(await functionExists(db))) {
    const body = hasUnaccent ? "SELECT public.unaccent('public.unaccent'::regdictionary, $1)" : "SELECT $1";
    const ok = await tryExec(
      db,
      `CREATE OR REPLACE FUNCTION search_unaccent(text) RETURNS text
         LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT AS $fn$ ${body} $fn$`,
    );
    // Równoległe utworzenie przez inny proces też jest OK — sprawdzamy jeszcze raz.
    if (!ok && !(await functionExists(db))) {
      throw new Error("Nie udało się utworzyć funkcji search_unaccent — sprawdź uprawnienia do bazy.");
    }
    if (!hasUnaccent) {
      console.warn("[search] Brak rozszerzenia unaccent — wyszukiwanie będzie czułe na polskie znaki.");
    }
  }
  memo().add(key);
}

/** Indeks HNSW (cosine) dla wektorów o wymiarze `dims`. */
export async function ensureVectorIndex(db: Db, dims: number): Promise<void> {
  if (!Number.isInteger(dims) || dims <= 0 || dims > 16000) throw new Error(`Nieprawidłowy wymiar wektora: ${dims}`);
  const key = `hnsw:${dims}`;
  if (memo().has(key)) return;
  // pgvector 0.6: HNSW obsługuje do 2000 wymiarów; większe wektory → wyszukiwanie dokładne (bez indeksu).
  if (dims <= 2000) {
    await db.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "SearchChunk_embedding_hnsw_${dims}" ON "SearchChunk"
         USING hnsw ((embedding::vector(${dims})) vector_cosine_ops) WHERE "embeddingDims" = ${dims}`,
    );
  }
  memo().add(key);
}

export async function ensureSearchSchema(db: Db, dims?: number | null): Promise<void> {
  await ensureSearchFunctions(db);
  if (dims) await ensureVectorIndex(db, dims);
}

/** Wyrażenie SQL budujące tsvector: tytuł z wagą A, treść z wagą B, słowa dodatkowe z wagą C. */
export function tsvectorSql(title: string, text: string, keywords = ""): Prisma.Sql {
  return Prisma.sql`setweight(to_tsvector('simple', search_unaccent(${title})), 'A') || setweight(to_tsvector('simple', search_unaccent(${text})), 'B') || setweight(to_tsvector('simple', search_unaccent(${keywords})), 'C')`;
}

/** Tylko dla testów — pozwala ponownie wykonać ensure* (np. po resecie bazy). */
export function resetSearchSchemaMemo(): void {
  globalForSchema.searchSchemaReady = new Set();
}
