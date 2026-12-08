/**
 * Dzielenie długich tekstów (transkrypcje, wypowiedzi, artykuły) na fragmenty
 * z zakładką. Granice wybierane w kolejności: akapit → zdanie → spacja, żeby
 * fragment nie kończył się w pół słowa.
 *
 * Rozmiar liczony w znakach (szybko, bez tokenizera): ~1200 znaków polskiego
 * tekstu to ok. 300–400 tokenów modelu e5 (limit 512) i rozsądny kontekst dla RAG.
 */

export type ChunkOptions = {
  /** Docelowa maks. długość fragmentu w znakach. */
  size?: number;
  /** Zakładka między kolejnymi fragmentami (w znakach). */
  overlap?: number;
};

export const DEFAULT_CHUNK_SIZE = 1200;
export const DEFAULT_CHUNK_OVERLAP = 200;
/** Wersja algorytmu — zmiana wymusza ponowne zindeksowanie (wchodzi do hasha dokumentu). */
export const CHUNKER_VERSION = 1;

export function chunkText(text: string, options: ChunkOptions = {}): string[] {
  const size = Math.max(200, options.size ?? DEFAULT_CHUNK_SIZE);
  const overlap = Math.min(Math.max(0, options.overlap ?? DEFAULT_CHUNK_OVERLAP), Math.floor(size / 2));
  const clean = text.trim();
  if (clean.length === 0) return [];
  if (clean.length <= size) return [clean];

  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + size, clean.length);
    if (end < clean.length) end = findBoundary(clean, start, end, size);
    const piece = clean.slice(start, end).trim();
    if (piece) chunks.push(piece);
    if (end >= clean.length) break;

    // Następny fragment zaczyna się `overlap` znaków przed końcem — na granicy słowa.
    let next = end - overlap;
    if (next <= start) next = end;
    const space = clean.indexOf(" ", next);
    if (space !== -1 && space < end) next = space + 1;
    start = next;
  }
  return chunks;
}

/** Szuka „ładnej” granicy w drugiej połowie okna [start, end). */
function findBoundary(text: string, start: number, end: number, size: number): number {
  const minEnd = start + Math.floor(size * 0.5);
  const window = text.slice(minEnd, end);

  const para = window.lastIndexOf("\n\n");
  if (para !== -1) return minEnd + para;
  const line = window.lastIndexOf("\n");
  if (line !== -1) return minEnd + line;

  const sentence = lastMatchEnd(window, /[.!?…;:](?=\s)/g);
  if (sentence !== -1) return minEnd + sentence;

  const space = window.lastIndexOf(" ");
  if (space !== -1) return minEnd + space;
  return end;
}

function lastMatchEnd(text: string, re: RegExp): number {
  let last = -1;
  for (const m of text.matchAll(re)) last = (m.index ?? 0) + m[0].length;
  return last;
}
