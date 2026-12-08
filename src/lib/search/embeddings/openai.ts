/**
 * Osadzenia OpenAI (`text-embedding-3-small`, 1536 wymiarów; opcjonalnie skrócone
 * przez EMBEDDINGS_DIMS — model wspiera parametr `dimensions`). Wymaga OPENAI_API_KEY.
 * Uwaga: treść dokumentów jest wysyłana do OpenAI.
 */
import type { EmbeddingProvider } from "./types";
import { modelId } from "./types";

export const DEFAULT_OPENAI_MODEL = "text-embedding-3-small";
const ENDPOINT = "https://api.openai.com/v1/embeddings";
const BATCH = 96;

type EmbeddingResponse = { data: { index: number; embedding: number[] }[] };

export function createOpenAiProvider(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch,
): EmbeddingProvider {
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error("EMBEDDINGS_PROVIDER=openai wymaga OPENAI_API_KEY.");
  const model = env.EMBEDDINGS_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
  const requestedDims = Number(env.EMBEDDINGS_DIMS) || undefined;
  const dims = requestedDims ?? (model === "text-embedding-3-large" ? 3072 : 1536);

  const embed = async (texts: string[]): Promise<number[][]> => {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH) {
      const input = texts.slice(i, i + BATCH);
      const res = await fetchImpl(ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, input, ...(requestedDims ? { dimensions: requestedDims } : {}) }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) {
        throw new Error(`OpenAI embeddings: HTTP ${res.status}`);
      }
      const json = (await res.json()) as EmbeddingResponse;
      const sorted = [...json.data].sort((a, b) => a.index - b.index);
      out.push(...sorted.map((d) => d.embedding));
    }
    return out;
  };

  return {
    id: modelId("openai", model, dims),
    dims,
    defaultMaxDistance: 0.75,
    embedDocuments: embed,
    embedQuery: async (text) => (await embed([text]))[0],
  };
}
