import type { MediaItem } from "../types";

/**
 * Klasyfikacja wzmianek medialnych do dziedzin i dopasowanie fraz obserwowanych.
 *
 * W odróżnieniu od `classifyTextToDomainSlugs` (zwykłe `includes`, wystarczające dla
 * tytułów aktów prawnych) teksty medialne są krótkie i różnorodne, więc dopasowujemy
 * na granicy słowa — inaczej np. "lek" trafia w "elektrownia", a "ETS" w "budżets".
 *
 * - słowo kluczowe w całości WIELKIMI literami (OZE, NFZ, ETS, RODO, NIS2) — dokładnie,
 *   z rozróżnieniem wielkości liter, jako osobne słowo (dopuszczalne "NFZ-u");
 * - pozostałe — jako początek słowa (rdzeń), bez rozróżniania wielkości liter
 *   ("energetyczn" -> "energetycznej", "energetycznych").
 */

export type DomainRule = { slug: string; keywords: string[] };
export type PhraseRule = { phrase: string; domainSlug?: string | null };

const LETTER_OR_DIGIT = "[\\p{L}\\p{N}]";
const START = `(?<!${LETTER_OR_DIGIT})`;
const END = `(?!${LETTER_OR_DIGIT})`;

/** Znane "fałszywe przyjaźnie" krótkich rdzeni: rdzeń -> zakazane kontynuacje. */
const FALSE_FRIENDS: Record<string, string[]> = {
  lek: ["cj", "k", "ceważ", "syk", "tor", "tur"],
};

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isAcronym(word: string): boolean {
  return /^[A-ZĄĆĘŁŃÓŚŹŻ0-9][A-ZĄĆĘŁŃÓŚŹŻ0-9]{1,7}$/.test(word) && /[A-ZĄĆĘŁŃÓŚŹŻ]/.test(word);
}

const keywordCache = new Map<string, RegExp>();

export function keywordRegex(keyword: string): RegExp {
  const cached = keywordCache.get(keyword);
  if (cached) return cached;
  const kw = keyword.trim();
  let re: RegExp;
  if (isAcronym(kw)) {
    re = new RegExp(`${START}${escapeRegex(kw)}${END}`, "u");
  } else {
    const words = kw.split(/\s+/).map(escapeRegex).join("[\\s\\-–]+");
    const banned = FALSE_FRIENDS[kw.toLowerCase()];
    const lookahead = banned?.length ? `(?!${banned.join("|")})` : "";
    re = new RegExp(`${START}${words}${lookahead}`, "iu");
  }
  keywordCache.set(keyword, re);
  return re;
}

const phraseCache = new Map<string, RegExp>();

/**
 * Fraza obserwowana: każde słowo dopasowywane z tolerancją na polską odmianę
 * (dla słów od 6 liter ucinamy ostatnią literę i dopuszczamy dowolną końcówkę:
 * "Ministerstwo Zdrowia" trafia też w "Ministerstwa Zdrowia").
 */
export function phraseRegex(phrase: string): RegExp {
  const cached = phraseCache.get(phrase);
  if (cached) return cached;
  const words = phrase.trim().split(/\s+/).filter(Boolean);
  const singleAcronym = words.length === 1 && isAcronym(words[0]);
  const parts = words.map((w) => {
    if (isAcronym(w) || /[^\p{L}\p{N}]/u.test(w.slice(-1))) return escapeRegex(w);
    if (w.length >= 6) return `${escapeRegex(w.slice(0, -1))}\\p{L}*`;
    if (w.length >= 4) return `${escapeRegex(w)}\\p{L}*`;
    return escapeRegex(w);
  });
  const re = new RegExp(`${START}${parts.join("[\\s\\-–]+")}${END}`, singleAcronym ? "u" : "iu");
  phraseCache.set(phrase, re);
  return re;
}

export function classifyMediaText(text: string, domains: DomainRule[]): string[] {
  const out: string[] = [];
  for (const d of domains) {
    if (d.keywords.some((kw) => kw.trim() && keywordRegex(kw).test(text))) out.push(d.slug);
  }
  return out;
}

/** Liczba RÓŻNYCH słów kluczowych dziedziny występujących w tekście. */
export function countKeywordHits(text: string, keywords: string[]): number {
  let n = 0;
  for (const kw of keywords) if (kw.trim() && keywordRegex(kw).test(text)) n++;
  return n;
}

/**
 * Dziedziny wzmianki o "mocnym" dopasowaniu: słowo kluczowe w tytule ALBO co najmniej
 * dwa różne słowa kluczowe w tytule + leadzie. Pojedyncze słowo w leadzie (np. "szpital"
 * w relacji z wypadku) to zbyt słaby sygnał dla mediów ogólnych.
 */
export function classifyMediaTitleAndLead(title: string, lead: string, domains: DomainRule[]): string[] {
  const full = `${title}\n${lead}`;
  return domains
    .filter((d) => countKeywordHits(title, d.keywords) > 0 || countKeywordHits(full, d.keywords) >= 2)
    .map((d) => d.slug);
}

export function matchPhrases(text: string, phrases: PhraseRule[]): string[] {
  const out = new Set<string>();
  for (const p of phrases) {
    if (p.phrase.trim().length >= 2 && phraseRegex(p.phrase).test(text)) out.add(p.phrase);
  }
  return [...out];
}

export type ClassificationContext = { domains: DomainRule[]; phrases: PhraseRule[] };

/**
 * Uzupełnia dziedziny i frazy pozycji oraz decyduje, czy pozycja jest istotna.
 * Pozycje z `requireRelevance` (np. ogólne kanały RSS) przechodzą tylko, jeśli
 * pasują do słów kluczowych którejś dziedziny albo do frazy obserwowanej.
 */
export function classifyMediaItem(
  item: MediaItem,
  ctx: ClassificationContext,
): { item: MediaItem; relevant: boolean } {
  const text = `${item.title}\n${item.summary ?? ""}`;
  const keywordDomains = classifyMediaTitleAndLead(item.title, item.summary ?? "", ctx.domains);
  const textPhrases = matchPhrases(text, ctx.phrases);
  const matched = Array.from(new Set([...(item.matchedPhrases ?? []), ...textPhrases]));

  const phraseDomains = ctx.phrases
    .filter((p) => p.domainSlug && matched.includes(p.phrase))
    .map((p) => p.domainSlug as string);

  const known = new Set(ctx.domains.map((d) => d.slug));
  const domainSlugs = Array.from(
    new Set([...(item.domainSlugs ?? []), ...keywordDomains, ...phraseDomains]),
  ).filter((s) => known.has(s));

  // Frazy przypisane z góry przez konektor (np. etykieta pozycji nasłuchu social przy wpisach
  // własnych konta) nie przesądzają o istotności — liczy się trafienie w treści.
  const relevant = !item.requireRelevance || keywordDomains.length > 0 || textPhrases.length > 0;
  return { item: { ...item, domainSlugs, matchedPhrases: matched }, relevant };
}
