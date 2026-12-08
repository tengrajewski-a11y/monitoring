/**
 * Deterministyczny „model” osadzeń do testów: worek rdzeni słów haszowany do
 * wektora o stałym wymiarze i znormalizowany (L2). Teksty o wspólnych słowach
 * mają wysokie podobieństwo kosinusowe — wystarczy, by testować kNN/RRF bez sieci.
 */
import type { EmbeddingProvider } from "./types";
import { modelId } from "./types";
import { foldWord, stemPl, tokenize } from "../text";

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function fakeEmbed(text: string, dims: number): number[] {
  const v = new Array<number>(dims).fill(0);
  for (const token of tokenize(text)) {
    const stem = stemPl(foldWord(token));
    if (stem.length < 2) continue;
    const h = hash(stem);
    v[h % dims] += h & 0x100 ? 1 : -1;
  }
  const norm = Math.sqrt(v.reduce((a, x) => a + x * x, 0));
  if (norm === 0) {
    v[0] = 1;
    return v;
  }
  return v.map((x) => x / norm);
}

export function createFakeProvider(dims = 64): EmbeddingProvider & { calls: number } {
  const provider = {
    id: modelId("fake", "bag-of-stems", dims),
    dims,
    defaultMaxDistance: 0.95,
    calls: 0,
    async embedDocuments(texts: string[]) {
      provider.calls += 1;
      return texts.map((t) => fakeEmbed(t, dims));
    },
    async embedQuery(text: string) {
      provider.calls += 1;
      return fakeEmbed(text, dims);
    },
  };
  return provider;
}
