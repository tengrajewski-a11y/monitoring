import * as cheerio from "cheerio";

/** Zamienia fragment HTML na zwykły tekst (bez tagów, z zachowaniem odstępów między blokami). */
export function htmlToText(html: string | undefined | null): string {
  if (!html) return "";
  if (!/[<&]/.test(html)) return collapseWhitespace(html);
  const withBreaks = html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d)>/gi, "\n");
  const $ = cheerio.load(`<div id="__root">${withBreaks}</div>`);
  $("script, style").remove();
  return collapseWhitespace($("#__root").text());
}

export function collapseWhitespace(s: string): string {
  return s.replace(/ /g, " ").replace(/[ \t\r\f\v]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}

export function truncate(s: string | undefined, max: number): string | undefined {
  if (!s) return undefined;
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Tytuł wpisu social media: pierwsza linia tekstu, przycięta. */
export function titleFromText(text: string, max = 140): string {
  const firstLine = text.split("\n").find((l) => l.trim().length > 0) ?? text;
  return truncate(collapseWhitespace(firstLine), max) ?? "";
}

/** Parsuje skróty liczb typu "1.16M", "10.9K", "2,5 tys." na liczby. */
export function parseCompactNumber(s: string | undefined | null): number | undefined {
  if (!s) return undefined;
  const m = s.trim().replace(",", ".").match(/^([\d.]+)\s*(k|m|b|tys\.?|mln)?/i);
  if (!m) return undefined;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return undefined;
  const unit = (m[2] ?? "").toLowerCase();
  const mult = unit.startsWith("k") || unit.startsWith("tys") ? 1e3 : unit === "m" || unit === "mln" ? 1e6 : unit === "b" ? 1e9 : 1;
  return Math.round(base * mult);
}
