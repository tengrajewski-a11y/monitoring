/**
 * Wybór dostawcy osadzeń wg EMBEDDINGS_PROVIDER:
 *  - `local` (domyślnie) — transformers.js, Xenova/multilingual-e5-small, CPU, bez klucza,
 *  - `openai` — text-embedding-3-small (OPENAI_API_KEY),
 *  - `none` — tylko wyszukiwanie pełnotekstowe.
 *
 * Każdy wektor jest zapisywany z identyfikatorem modelu (provider:model:dims);
 * zmiana dostawcy powoduje, że `indexPending()` ponownie osadza dokumenty
 * (albo uruchom `npx tsx scripts/reindex.ts --full`).
 */
import type { EmbeddingProvider, EmbeddingsProviderName } from "./types";
import { createLocalProvider } from "./local";
import { createOpenAiProvider } from "./openai";

export type { EmbeddingProvider } from "./types";

export function embeddingsProviderName(env: Record<string, string | undefined> = process.env): EmbeddingsProviderName {
  const raw = env.EMBEDDINGS_PROVIDER?.trim().toLowerCase();
  if (raw === "openai" || raw === "none" || raw === "local") return raw;
  if (raw) console.warn(`[search] Nieznany EMBEDDINGS_PROVIDER="${raw}" — używam "local".`);
  return "local";
}

const globalForProvider = globalThis as unknown as {
  searchEmbeddingProvider?: { key: string; provider: EmbeddingProvider | null };
  searchEmbeddingOverride?: EmbeddingProvider | null;
};

/** Tworzy dostawcę na podstawie env (bez cache). Rzuca przy błędnej konfiguracji. */
export function createEmbeddingProvider(env: Record<string, string | undefined> = process.env): EmbeddingProvider | null {
  switch (embeddingsProviderName(env)) {
    case "none":
      return null;
    case "openai":
      return createOpenAiProvider(env);
    default:
      return createLocalProvider(env);
  }
}

/**
 * Dostawca dla bieżącego procesu (memoizowany). Przy błędnej konfiguracji
 * (np. openai bez klucza) zwraca null i loguje ostrzeżenie — wyszukiwanie
 * działa wtedy w trybie pełnotekstowym.
 */
export function getEmbeddingProvider(): EmbeddingProvider | null {
  if (globalForProvider.searchEmbeddingOverride !== undefined) return globalForProvider.searchEmbeddingOverride;
  const key = [
    process.env.EMBEDDINGS_PROVIDER,
    process.env.EMBEDDINGS_MODEL,
    process.env.EMBEDDINGS_DIMS,
    process.env.EMBEDDINGS_DTYPE,
  ].join("|");
  if (globalForProvider.searchEmbeddingProvider?.key === key) return globalForProvider.searchEmbeddingProvider.provider;
  let provider: EmbeddingProvider | null = null;
  try {
    provider = createEmbeddingProvider();
  } catch (err) {
    console.warn(`[search] Osadzenia wyłączone: ${err instanceof Error ? err.message : err}`);
  }
  globalForProvider.searchEmbeddingProvider = { key, provider };
  return provider;
}

/** Podmiana dostawcy (testy, skrypty). `undefined` przywraca konfigurację z env. */
export function setEmbeddingProviderOverride(provider: EmbeddingProvider | null | undefined): void {
  globalForProvider.searchEmbeddingOverride = provider;
}

/** Serializacja wektora do literału pgvector ('[0.1,0.2,...]'). */
export function toVectorLiteral(v: readonly number[]): string {
  return `[${v.map((x) => (Number.isFinite(x) ? x.toFixed(7).replace(/\.?0+$/, "") || "0" : "0")).join(",")}]`;
}
