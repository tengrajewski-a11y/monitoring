/**
 * Lokalne osadzenia przez transformers.js (ONNX Runtime na CPU, w procesie Node).
 * Bez klucza API i bez wysyłania treści na zewnątrz — model jest pobierany raz
 * z huggingface.co do katalogu cache (EMBEDDINGS_CACHE_DIR, domyślnie ./.cache/transformers).
 *
 * Domyślny model: Xenova/multilingual-e5-small (384 wymiary, ~118 MB w q8) —
 * wielojęzyczny, dobrze radzi sobie z polskim. Modele e5 wymagają prefiksów
 * „query: ” / „passage: ” — bez nich jakość wyszukiwania wyraźnie spada.
 */
import path from "node:path";
import type { EmbeddingProvider } from "./types";
import { modelId } from "./types";

type FeatureExtractor = (
  texts: string[],
  options: { pooling: "mean"; normalize: boolean },
) => Promise<{ tolist(): number[][] }>;

/** Znane modele → wymiar wektora (dla innych podaj EMBEDDINGS_DIMS). */
const KNOWN_DIMS: Record<string, number> = {
  "Xenova/multilingual-e5-small": 384,
  "Xenova/multilingual-e5-base": 768,
  "Xenova/multilingual-e5-large": 1024,
  "Xenova/paraphrase-multilingual-MiniLM-L12-v2": 384,
};

export const DEFAULT_LOCAL_MODEL = "Xenova/multilingual-e5-small";

const globalForEmbeddings = globalThis as unknown as {
  localExtractors?: Map<string, Promise<FeatureExtractor>>;
};

async function loadExtractor(model: string, dtype: string, cacheDir: string): Promise<FeatureExtractor> {
  // Import dynamiczny: pakiet (i natywny onnxruntime-node) ładowany dopiero przy pierwszym użyciu,
  // nigdy w czasie `next build` ani w procesach, które nie potrzebują osadzeń.
  const { pipeline, env } = await import("@huggingface/transformers");
  env.cacheDir = cacheDir;
  env.allowRemoteModels = process.env.EMBEDDINGS_OFFLINE !== "1";
  const extractor = await pipeline("feature-extraction", model, {
    dtype: dtype as "q8",
    device: "cpu",
  });
  return extractor as unknown as FeatureExtractor;
}

export function createLocalProvider(env: Record<string, string | undefined> = process.env): EmbeddingProvider {
  const model = env.EMBEDDINGS_MODEL?.trim() || DEFAULT_LOCAL_MODEL;
  const dims = Number(env.EMBEDDINGS_DIMS) || KNOWN_DIMS[model];
  if (!dims) {
    throw new Error(`Nieznany wymiar modelu ${model} — ustaw EMBEDDINGS_DIMS.`);
  }
  const dtype = env.EMBEDDINGS_DTYPE?.trim() || "q8";
  const cacheDir = env.EMBEDDINGS_CACHE_DIR?.trim() || path.join(process.cwd(), ".cache", "transformers");
  const isE5 = /e5/i.test(model);
  const batchSize = 16;

  const getExtractor = () => {
    globalForEmbeddings.localExtractors ??= new Map();
    const key = `${model}|${dtype}`;
    let promise = globalForEmbeddings.localExtractors.get(key);
    if (!promise) {
      promise = loadExtractor(model, dtype, cacheDir);
      // Nieudane ładowanie (np. brak sieci) nie może zostać zapamiętane na zawsze.
      promise.catch(() => globalForEmbeddings.localExtractors?.delete(key));
      globalForEmbeddings.localExtractors.set(key, promise);
    }
    return promise;
  };

  const embed = async (texts: string[]): Promise<number[][]> => {
    const extractor = await getExtractor();
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const tensor = await extractor(batch, { pooling: "mean", normalize: true });
      out.push(...tensor.tolist());
    }
    return out;
  };

  return {
    id: modelId("local", model, dims),
    dims,
    // e5: niepowiązane teksty mają podobieństwo ~0.75–0.80 → odległość > ~0.2.
    defaultMaxDistance: isE5 ? 0.2 : 0.6,
    embedDocuments: (texts) => embed(texts.map((t) => (isE5 ? `passage: ${t}` : t))),
    embedQuery: async (text) => (await embed([isE5 ? `query: ${text}` : text]))[0],
  };
}
