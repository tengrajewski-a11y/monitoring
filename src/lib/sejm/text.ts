/**
 * Operacje na tekście stenogramów: HTML → czysty tekst, „składanie” polskich
 * znaków (wyszukiwanie bez ogonków) i wycinki (snippety) do wyników wyszukiwania.
 *
 * Moduł czysty (bez I/O) — testowany jednostkowo na prawdziwych fixture'ach.
 */
import * as cheerio from "cheerio";

const BLOCK_TAGS = new Set([
  "p", "div", "section", "article", "blockquote", "li", "ul", "ol", "table", "tr",
  "h1", "h2", "h3", "h4", "h5", "h6", "header", "footer", "dl", "dt", "dd",
]);

/** Zwija białe znaki wewnątrz akapitu (stenogramy mają twarde łamanie wierszy co ~80 znaków). */
export function collapseWhitespace(s: string): string {
  return s.replace(/[\s ]+/g, " ").trim();
}

/**
 * Zamienia fragment HTML na czysty tekst: akapity rozdzielone pustą linią,
 * `<br>` → nowa linia, encje zdekodowane, skrypty/style usunięte.
 */
export function htmlToText(html: string): string {
  if (!html) return "";
  const $ = cheerio.load(html);
  $("script, style, head, title, noscript").remove();

  const blocks: string[] = [];
  let current = "";

  const flush = () => {
    const lines = current
      .split("\n")
      .map((l) => collapseWhitespace(l))
      .filter(Boolean);
    if (lines.length) blocks.push(lines.join("\n"));
    current = "";
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const walk = (nodes: any[]) => {
    for (const node of nodes) {
      if (node.type === "text") {
        // Znaki nowej linii w źródle to twarde łamanie wierszy, nie podział akapitu.
        current += String(node.data ?? "").replace(/[\s ]+/g, " ");
      } else if (node.type === "tag" || node.type === "script" || node.type === "style") {
        const name = String(node.name).toLowerCase();
        if (name === "br") {
          current += "\n";
          continue;
        }
        const isBlock = BLOCK_TAGS.has(name);
        if (isBlock) flush();
        walk(node.children ?? []);
        if (isBlock) flush();
      }
    }
  };

  const root = $.root().get(0);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  walk((root as any)?.children ?? []);
  flush();
  return blocks.join("\n\n");
}

// --- Składanie polskich (i innych łacińskich) znaków diakrytycznych ----------

const SPECIAL_FOLD: Record<string, string> = {
  ł: "l", Ł: "l", ß: "s", ø: "o", Ø: "o", đ: "d", Đ: "d", æ: "a", Æ: "a", œ: "o", Œ: "o",
};

/**
 * Małe litery + usunięcie znaków diakrytycznych, ZNAK PO ZNAKU (długość tekstu
 * się nie zmienia — pozycje w tekście złożonym odpowiadają pozycjom w oryginale,
 * co wykorzystują wycinki). Np. "Żółć Łódź" → "zolc lodz".
 */
export function foldPolish(s: string): string {
  let out = "";
  for (const ch of s) {
    const special = SPECIAL_FOLD[ch];
    if (special) {
      out += special;
      continue;
    }
    const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    const lower = base.toLowerCase();
    // Zachowaj długość w jednostkach UTF-16 (wycinki liczą pozycje na złożonym tekście).
    out += lower.length === ch.length ? lower : ch.toLowerCase().slice(0, ch.length).padEnd(ch.length, " ");
  }
  return out;
}

// --- Zapytania wyszukiwania ----------------------------------------------------

export type ParsedQuery = {
  /** Pojedyncze słowa (złożone, bez ogonków) */
  terms: string[];
  /** Frazy w cudzysłowie (lista złożonych słów) */
  phrases: string[][];
};

const MAX_TERMS = 10;

/** Rozbija tekst na „słowa” (litery/cyfry) po złożeniu znaków. */
export function tokenize(s: string): string[] {
  return foldPolish(s)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

/** Parsuje zapytanie użytkownika: frazy w "cudzysłowie" + pojedyncze słowa. */
export function parseSearchQuery(q: string): ParsedQuery {
  const phrases: string[][] = [];
  const rest = q.replace(/"([^"]*)"|„([^”"]*)[”"]/g, (_m, a: string | undefined, b: string | undefined) => {
    const words = tokenize(a ?? b ?? "");
    if (words.length > 1) phrases.push(words.slice(0, MAX_TERMS));
    else if (words.length === 1) return ` ${words[0]} `;
    return " ";
  });
  const terms = Array.from(new Set(tokenize(rest))).slice(0, MAX_TERMS);
  return { terms, phrases: phrases.slice(0, 3) };
}

/**
 * Bardzo prosty „stemmer” dla polskiej odmiany: obcina końcówkę fleksyjną
 * (słowa ≥ 8 znaków o 2 znaki, 5–7 znaków o 1), np. „jadrowa” → „jadrow”
 * (dopasuje jądrowej/jądrowych), „energetyka” → „energety”.
 */
export function stemPolish(word: string): string {
  if (/^\d+$/.test(word)) return word;
  if (word.length >= 8) return word.slice(0, -2);
  if (word.length >= 5) return word.slice(0, -1);
  return word;
}

/** Słowo → leksem tsquery. Słowa ≥ 4 znaków dopasowujemy prefiksowo po obcięciu końcówki (odmiana). */
function lexeme(word: string): string {
  return word.length >= 4 ? `${stemPolish(word)}:*` : word;
}

/**
 * Buduje bezpieczny ciąg dla `to_tsquery('simple', …)` (tylko [a-z0-9], operatory
 * dokładane przez nas). Zwraca null, gdy zapytanie nie zawiera żadnego słowa.
 */
export function buildTsQuery(parsed: ParsedQuery): string | null {
  const parts: string[] = [];
  for (const phrase of parsed.phrases) {
    // Fraza: słowa w tej kolejności, bezpośrednio po sobie (operator <->), każde z odmianą.
    parts.push(`(${phrase.map(lexeme).join(" <-> ")})`);
  }
  for (const t of parsed.terms) parts.push(lexeme(t));
  return parts.length ? parts.join(" & ") : null;
}

/** Tekst do zaindeksowania (pole searchVector): mówca, funkcja, punkt porządku i treść — bez ogonków. */
export function buildSearchDocument(parts: Array<string | null | undefined>): string {
  return foldPolish(parts.filter(Boolean).join("\n"));
}

/**
 * Wycinek tekstu wokół pierwszego trafienia któregokolwiek słowa zapytania
 * (porównanie bez ogonków i wielkości liter, dopasowanie prefiksowe).
 */
export function makeSnippet(text: string, parsed: ParsedQuery, radius = 160): string {
  if (!text) return "";
  const folded = foldPolish(text);
  const stemmed = (w: string) => (w.length >= 4 ? stemPolish(w) : w);
  const needles = [...parsed.phrases.map((p) => p.map(stemmed).join(" ")), ...parsed.terms.map(stemmed)].filter(Boolean);
  let best = -1;
  for (const n of needles) {
    // Słowa frazy: rdzeń + dowolna końcówka, rozdzielone niealfanumerycznymi znakami.
    const re = new RegExp(`(^|[^a-z0-9])${n.replace(/[^a-z0-9 ]/g, "").replace(/ /g, "[a-z0-9]*[^a-z0-9]+")}`);
    const m = re.exec(folded);
    if (m) {
      const pos = m.index + m[1].length;
      if (best === -1 || pos < best) best = pos;
    }
  }
  if (best === -1) {
    const head = text.slice(0, radius * 2);
    return collapseWhitespace(head) + (text.length > radius * 2 ? " …" : "");
  }
  const start = Math.max(0, best - radius);
  const end = Math.min(text.length, best + radius);
  return `${start > 0 ? "… " : ""}${collapseWhitespace(text.slice(start, end))}${end < text.length ? " …" : ""}`;
}
