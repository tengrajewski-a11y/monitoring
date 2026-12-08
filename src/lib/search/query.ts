/**
 * Budowa zapytań pełnotekstowych (tsquery) z frazy użytkownika — czyste funkcje.
 *
 * Składnia (podzbiór „websearch”):
 *   słowo            → rdzeń z dopasowaniem prefiksowym (`energetyczn:*`)
 *   "dwa słowa"      → fraza (`prawo:* <-> energetyczn:*`)
 *   -słowo           → wykluczenie (`!slowo:*`)
 * Tokeny są normalizowane tak samo jak indeks: małe litery, bez diakrytyków.
 * Wynikowy string zawiera wyłącznie [a-z0-9] i operatory — bezpieczny dla to_tsquery.
 */
import { SHORT_STEM_ENDINGS, STOPWORDS, foldWord, isShortStem, stemPl, tokenize } from "./text";

export const MAX_QUERY_TERMS = 12;
export const MAX_QUERY_LENGTH = 500;

export type ParsedQuery = {
  /** Rdzenie pojedynczych słów. */
  terms: string[];
  /** Frazy (lista rdzeni w kolejności). */
  phrases: string[][];
  /** Rdzenie wykluczone. */
  excluded: string[];
};

function toStem(token: string): string | null {
  const folded = foldWord(token).replace(/[^a-z0-9]/g, "");
  if (!folded) return null;
  return stemPl(folded);
}

export function parseQuery(raw: string): ParsedQuery {
  const input = raw.slice(0, MAX_QUERY_LENGTH);
  const parsed: ParsedQuery = { terms: [], phrases: [], excluded: [] };
  let budget = MAX_QUERY_TERMS;

  // Frazy w cudzysłowach (proste i polskie „”).
  const rest = input.replace(/["„”]([^"„”]+)["„”]?/g, (_, phrase: string) => {
    const stems = tokenize(phrase)
      .map(toStem)
      .filter((s): s is string => Boolean(s));
    if (stems.length > 1 && budget > 0) {
      parsed.phrases.push(stems.slice(0, Math.min(stems.length, budget)));
      budget -= stems.length;
    } else if (stems.length === 1 && budget > 0 && !parsed.terms.includes(stems[0])) {
      parsed.terms.push(stems[0]);
      budget -= 1;
    }
    return " ";
  });

  for (const part of rest.split(/\s+/)) {
    if (!part || budget <= 0) continue;
    const negated = part.startsWith("-") && part.length > 1;
    for (const token of tokenize(negated ? part.slice(1) : part)) {
      const folded = foldWord(token);
      if (!negated && STOPWORDS.has(folded)) continue;
      const stem = toStem(token);
      if (!stem || budget <= 0) continue;
      const target = negated ? parsed.excluded : parsed.terms;
      if (!target.includes(stem)) {
        target.push(stem);
        budget -= 1;
      }
    }
  }
  return parsed;
}

/** Czy zapytanie ma jakąkolwiek treść pozytywną (same wykluczenia nie wystarczą). */
export function hasPositiveTerms(q: ParsedQuery): boolean {
  return q.terms.length > 0 || q.phrases.length > 0;
}

/** Wszystkie rdzenie pozytywne (do podświetlania). */
export function highlightStems(q: ParsedQuery): string[] {
  return [...new Set([...q.terms, ...q.phrases.flat()])];
}

/**
 * Zamienia sparsowane zapytanie na tekst dla `to_tsquery('simple', ...)`.
 * `and` — wszystkie słowa muszą wystąpić (precyzja), `or` — dowolne (czułość,
 * używane jako fallback dla pytań w języku naturalnym).
 */
export function toTsQuery(q: ParsedQuery, mode: "and" | "or" = "and"): string | null {
  if (!hasPositiveTerms(q)) return null;
  const positive = [...q.terms.map(termExpr), ...q.phrases.map((p) => `(${p.map(termExpr).join(" <-> ")})`)];
  const joined = positive.length > 1 ? `(${positive.join(mode === "and" ? " & " : " | ")})` : positive[0];
  if (q.excluded.length === 0) return joined;
  return [joined, ...q.excluded.map((t) => `!${termExpr(t)}`)].join(" & ");
}

/**
 * Frazy (np. marka i produkty klienta) → jedno zapytanie OR: każda fraza jako
 * sekwencja rdzeni (`a:* <-> b:*`). Wynik bezpieczny dla to_tsquery; null, gdy pusto.
 */
export function phrasesTsQuery(phrases: readonly string[], max = 20): string | null {
  const parts: string[] = [];
  for (const phrase of phrases.slice(0, max)) {
    const parsed = parseQuery(`"${phrase.replace(/["„”]/g, " ")}"`);
    const expr = toTsQuery({ terms: parsed.terms, phrases: parsed.phrases, excluded: [] }, "and");
    if (expr && !parts.includes(expr)) parts.push(expr);
  }
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0] : `(${parts.join(" | ")})`;
}

/** Rdzeń → wyrażenie tsquery: prefiks dla rdzeni ≥ 4 znaków, lista form dla krótkich. */
export function termExpr(stem: string): string {
  if (!isShortStem(stem)) return `${stem}:*`;
  return `(${SHORT_STEM_ENDINGS.map((e) => stem + e).join(" | ")})`;
}
