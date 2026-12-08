/**
 * Zamienia fragment HTML ze źródeł (np. porządek obrad komisji z API Sejmu)
 * na czysty tekst do wyświetlenia. Nie służy do sanitizacji HTML — wynik
 * zawsze renderujemy jako tekst (React go escapuje).
 */
const ENTITIES: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&oacute;": "ó",
  "&Oacute;": "Ó",
  "&ndash;": "–",
  "&mdash;": "—",
  "&bdquo;": "„",
  "&rdquo;": "”",
};

export function htmlToText(input: string | null | undefined): string {
  if (!input) return "";
  return input
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h\d|tr)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&[a-zA-Z]+;/g, (e) => ENTITIES[e] ?? e)
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}
