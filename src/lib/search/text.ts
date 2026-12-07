/**
 * Normalizacja tekstu na potrzeby wyszukiwania (czyste funkcje).
 *
 * PostgreSQL nie ma wbudowanego słownika dla polskiego, więc indeks FTS używa
 * konfiguracji 'simple' + unaccent, a zapytania są „stemowane” prostą
 * heurystyką (obcięcie typowych końcówek fleksyjnych) i dopasowywane prefiksowo
 * (`stem:*`). Te same funkcje służą do podświetlania trafień w snippetach.
 */

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  bdquo: "„",
  rdquo: "”",
  oacute: "ó",
};

/** Usuwa znaczniki HTML (np. porządek obrad z API Sejmu), zachowując podziały linii. */
export function stripHtml(input: string): string {
  return input
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, " ")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*\/\s*(div|p|li|tr|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, d: string) => safeFromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => safeFromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m);
}

function safeFromCodePoint(n: number): string {
  return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ";
}

/** Zbija białe znaki: spacje w liniach, maks. jedna pusta linia między akapitami. */
export function normalizeWhitespace(input: string): string {
  return input
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Tekst gotowy do indeksowania: bez HTML, z uporządkowanymi białymi znakami. */
export function cleanText(input: string | null | undefined): string {
  if (!input) return "";
  return normalizeWhitespace(stripHtml(input));
}

/**
 * Usuwa polskie (i inne) znaki diakrytyczne — odpowiednik `unaccent()` w PostgreSQL
 * dla liter używanych w polskim (ł nie rozkłada się w NFD, więc osobno).
 */
export function unaccent(input: string): string {
  return input
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L");
}

/** Forma porównawcza słowa: małe litery, bez diakrytyków. */
export function foldWord(word: string): string {
  return unaccent(word.toLowerCase());
}

/** Popularne słowa funkcyjne — pomijane w zapytaniach FTS (konfiguracja 'simple' ich nie usuwa). */
export const STOPWORDS = new Set(
  [
    "a", "aby", "albo", "ale", "bo", "by", "byc", "byl", "byla", "co", "czy", "dla", "do", "gdy", "i", "ich",
    "im", "jak", "jaka", "jaki", "jakie", "jakich", "jako", "je", "jest", "jego", "jej", "juz", "ktora", "ktore",
    "ktorych", "ktory", "ma", "maja", "mi", "na", "nad", "nie", "o", "od", "oraz", "po", "pod", "przez", "przy",
    "sa", "se", "sie", "ta", "tak", "te", "tego", "ten", "to", "tu", "tym", "w", "we", "wiec", "z", "za", "ze",
    "zas", "the", "of", "and", "on", "in", "for", "to", "is", "are", "jakie", "co", "czym", "kto", "gdzie", "kiedy",
    "jaka", "ile", "mozna", "temat", "sprawie",
  ],
);

/**
 * Końcówki fleksyjne (w formie bez diakrytyków) obcinane przez `stemPl`,
 * od najdłuższej. To celowo prosta heurystyka (nie pełny stemmer) — w połączeniu
 * z dopasowaniem prefiksowym daje dobrą czułość dla odmiany rzeczowników
 * i przymiotników ("energetycznej" → "energetyczn:*" → energetyczny, energetycznych...).
 */
const SUFFIXES = [
  "osciami", "osciach", "owania", "owanie", "owaniu", "aniami", "eniami", "osci", "ania", "anie", "aniu",
  "enia", "enie", "eniu", "ami", "ach", "owie", "owi", "ego", "emu", "ych", "ymi", "ich", "imi", "iej",
  "ej", "om", "ow", "ii", "ia", "io", "iu", "ie", "a", "e", "i", "y", "o", "u",
];

/** Minimalna długość rdzenia po obcięciu końcówki. */
const MIN_STEM = 3;

/** Prosty „stemmer” dla polskiego: słowo już złożone `foldWord`. */
export function stemPl(folded: string): string {
  if (folded.length < 4 || /\d/.test(folded)) return folded;
  for (const suffix of SUFFIXES) {
    if (folded.endsWith(suffix) && folded.length - suffix.length >= MIN_STEM) {
      return folded.slice(0, -suffix.length);
    }
  }
  return folded;
}

/**
 * Rdzenie krótsze niż 4 znaki („lek”, „gaz”, „oze”) dopasowane prefiksowo łapałyby
 * zbyt wiele („lek” → „lekarz”), więc dla nich dopuszczamy tylko formy
 * rdzeń + typowa końcówka fleksyjna.
 */
export const SHORT_STEM_MAX = 3;
export const SHORT_STEM_ENDINGS = [
  "", "a", "u", "i", "y", "e", "o", "ow", "om", "ami", "ach", "em", "iem", "owi", "ie", "ii", "ia", "io", "iu",
];

export function isShortStem(stem: string): boolean {
  return stem.length <= SHORT_STEM_MAX;
}

/** Czy słowo (po `foldWord`) pasuje do rdzenia — ta sama reguła co zapytanie tsquery. */
export function matchesStem(foldedWord: string, stem: string): boolean {
  if (!stem) return false;
  if (isShortStem(stem)) return SHORT_STEM_ENDINGS.some((e) => foldedWord === stem + e);
  return foldedWord.startsWith(stem);
}

/** Dzieli tekst na słowa (litery/cyfry Unicode). */
export function tokenize(input: string): string[] {
  return input.match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Tokeny zapytania → rdzenie do dopasowania prefiksowego (bez stopwords, bez duplikatów). */
export function queryStems(input: string): string[] {
  const out: string[] = [];
  for (const token of tokenize(input)) {
    const folded = foldWord(token);
    if (!folded || STOPWORDS.has(folded)) continue;
    const stem = stemPl(folded);
    if (!out.includes(stem)) out.push(stem);
  }
  return out;
}
