import * as cheerio from "cheerio";

/** Zwija białe znaki (w tym twarde spacje) do pojedynczych spacji i przycina. */
export function cleanText(value?: string | null): string | undefined {
  if (value == null) return undefined;
  const out = value.replace(/[\s   ]+/g, " ").trim();
  return out.length > 0 ? out : undefined;
}

/** Pierwsza litera wielka (opisy procesów w API Sejmu zaczynają się małą literą). */
export function capitalizeFirst(value: string): string {
  return value.charAt(0).toLocaleUpperCase("pl-PL") + value.slice(1);
}

const BLOCK_TAGS = "p, div, li, tr, h1, h2, h3, h4, h5, h6";

/**
 * Fragment HTML → czysty tekst: znaczniki blokowe i <br> stają się nowymi liniami,
 * encje są dekodowane, puste linie i nadmiarowe spacje usuwane.
 */
export function htmlToText(html?: string | null): string | undefined {
  if (!html) return undefined;
  if (!/[<&]/.test(html)) return cleanText(html);
  const $ = cheerio.load(`<body>${html}</body>`);
  $("br").replaceWith("\n");
  $(BLOCK_TAGS).each((_, el) => {
    $(el).prepend("\n").append("\n");
  });
  const text = $("body").text();
  const lines = text
    .split("\n")
    .map((line) => cleanText(line))
    .filter((line): line is string => Boolean(line));
  return lines.length > 0 ? lines.join("\n") : undefined;
}
