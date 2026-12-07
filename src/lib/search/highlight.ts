/**
 * Snippety z podświetleniem trafień — zwracają segmenty tekstu (nie HTML),
 * więc renderowanie w React jest odporne na XSS z treści źródeł.
 */
import type { SnippetSegment } from "./types";
import { foldWord } from "./text";

export const DEFAULT_SNIPPET_LENGTH = 280;

function isHit(word: string, stems: readonly string[]): boolean {
  if (stems.length === 0) return false;
  const folded = foldWord(word);
  return stems.some((s) => s.length > 0 && folded.startsWith(s));
}

/** Dzieli tekst na segmenty: słowa pasujące do rdzeni oznaczone `hit: true`. */
export function highlightSegments(text: string, stems: readonly string[]): SnippetSegment[] {
  const segments: SnippetSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const index = m.index ?? 0;
    if (!isHit(m[0], stems)) continue;
    if (index > last) segments.push({ text: text.slice(last, index), hit: false });
    segments.push({ text: m[0], hit: true });
    last = index + m[0].length;
  }
  if (last < text.length) segments.push({ text: text.slice(last), hit: false });
  return mergeSegments(segments);
}

function mergeSegments(segments: SnippetSegment[]): SnippetSegment[] {
  const out: SnippetSegment[] = [];
  for (const s of segments) {
    const prev = out[out.length - 1];
    if (prev && prev.hit === s.hit && !s.hit) prev.text += s.text;
    else out.push({ ...s });
  }
  return out;
}

/**
 * Wycina fragment tekstu wokół okna z największą liczbą trafień (albo początek
 * tekstu, gdy brak trafień — np. wynik czysto semantyczny) i podświetla trafienia.
 */
export function makeSnippet(
  text: string,
  stems: readonly string[],
  maxLength = DEFAULT_SNIPPET_LENGTH,
): SnippetSegment[] {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= maxLength) return highlightSegments(flat, stems);

  const hitPositions: number[] = [];
  for (const m of flat.matchAll(/[\p{L}\p{N}]+/gu)) {
    if (isHit(m[0], stems)) hitPositions.push(m.index ?? 0);
  }

  let start = 0;
  if (hitPositions.length > 0) {
    // Okno [p, p + maxLength) zawierające najwięcej trafień; start nieco przed pierwszym.
    let bestCount = 0;
    let bestPos = hitPositions[0];
    for (let i = 0, j = 0; i < hitPositions.length; i++) {
      while (j < hitPositions.length && hitPositions[j] < hitPositions[i] + maxLength * 0.8) j++;
      if (j - i > bestCount) {
        bestCount = j - i;
        bestPos = hitPositions[i];
      }
    }
    start = Math.max(0, bestPos - Math.floor(maxLength * 0.2));
    if (start > 0) {
      const space = flat.indexOf(" ", start);
      if (space !== -1 && space < bestPos) start = space + 1;
    }
  }

  let end = Math.min(flat.length, start + maxLength);
  if (end < flat.length) {
    const space = flat.lastIndexOf(" ", end);
    if (space > start) end = space;
  }

  const segments = highlightSegments(flat.slice(start, end), stems);
  if (start > 0) segments.unshift({ text: "… ", hit: false });
  if (end < flat.length) segments.push({ text: " …", hit: false });
  return mergeSegments(segments);
}
