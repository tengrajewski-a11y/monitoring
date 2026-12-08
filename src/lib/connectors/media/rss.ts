import * as cheerio from "cheerio";
import type { Element } from "domhandler";
import { htmlToText, collapseWhitespace } from "./text";

/**
 * Minimalny, tolerancyjny parser kanałów RSS 2.0, RSS 1.0 (RDF) i Atom.
 * Zwraca znormalizowane wpisy; nie rzuca wyjątku na nietypowe pola
 * (polskie serwisy mają sporo niestandardowych rozszerzeń).
 */

export type FeedEntry = {
  title: string;
  link: string;
  guid?: string;
  publishedAt?: Date;
  /** Lead / opis jako czysty tekst. */
  summary?: string;
  author?: string;
  categories: string[];
  /** Element <source> (Google News): nazwa i adres wydawcy. */
  sourceName?: string;
  sourceUrl?: string;
};

export type ParsedFeed = {
  title?: string;
  format: "rss" | "atom" | "rdf";
  entries: FeedEntry[];
};

function warsawOffsetMinutes(utcGuess: Date): number {
  const part = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Warsaw",
    timeZoneName: "shortOffset",
  })
    .formatToParts(utcGuess)
    .find((p) => p.type === "timeZoneName")?.value;
  const m = part?.match(/GMT([+-]\d{1,2})(?::(\d{2}))?/);
  if (!m) return 60;
  const h = Number(m[1]);
  return h * 60 + Math.sign(h) * Number(m[2] ?? 0);
}

/** Czas lokalny w Polsce (Europe/Warsaw) -> Date (UTC), z uwzględnieniem czasu letniego. */
export function warsawLocalTime(y: number, mo: number, d: number, h = 12, mi = 0): Date {
  const guess = new Date(Date.UTC(y, mo - 1, d, h, mi));
  const offset = warsawOffsetMinutes(guess);
  return new Date(guess.getTime() - offset * 60_000);
}

/**
 * Parsuje daty spotykane w kanałach: RFC 822 (RSS), ISO 8601 (Atom) oraz
 * niestandardowe formaty polskich CMS-ów, np. Drupal "pon., 12/07/2026 - 13:23"
 * (MM/DD/RRRR, czas lokalny) albo "07.12.2026 13:23".
 */
export function parseFeedDate(input: string | undefined | null): Date | undefined {
  const s = input?.trim();
  if (!s) return undefined;

  const drupal = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s*-\s*(\d{1,2}):(\d{2})/);
  if (drupal) {
    const [, mo, d, y, h, mi] = drupal.map(Number);
    return warsawLocalTime(y, mo, d, h, mi);
  }
  const pl = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ ,T]+(\d{1,2}):(\d{2}))?$/);
  if (pl) {
    const [, d, mo, y, h, mi] = pl.map((v) => (v === undefined ? undefined : Number(v)));
    return warsawLocalTime(y!, mo!, d!, h ?? 12, mi ?? 0);
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return parsed;
  return undefined;
}

function firstText($: cheerio.CheerioAPI, el: Element, selectors: string[]): string | undefined {
  for (const sel of selectors) {
    const found = $(el).children(sel).first();
    if (found.length) {
      const t = found.text().trim();
      if (t) return t;
    }
  }
  return undefined;
}

export function parseFeed(xml: string): ParsedFeed {
  const $ = cheerio.load(xml.replace(/^﻿/, ""), { xml: true });

  const isAtom = $("feed").length > 0 && $("feed > entry").length > 0;
  const isRdf = !isAtom && $("rdf\\:RDF").length > 0;
  const format: ParsedFeed["format"] = isAtom ? "atom" : isRdf ? "rdf" : "rss";

  const entries: FeedEntry[] = [];

  if (isAtom) {
    $("feed > entry").each((_, el) => {
      const links = $(el).children("link");
      const alt =
        links.filter((__, l) => ($(l).attr("rel") ?? "alternate") === "alternate").first().attr("href") ??
        links.first().attr("href") ??
        "";
      const summaryHtml = firstText($, el, ["summary", "content"]);
      entries.push({
        title: collapseWhitespace(htmlToText(firstText($, el, ["title"]) ?? "")),
        link: alt.trim(),
        guid: firstText($, el, ["id"]),
        publishedAt: parseFeedDate(firstText($, el, ["published", "updated", "dc\\:date"])),
        summary: htmlToText(summaryHtml) || undefined,
        author: $(el).children("author").children("name").first().text().trim() || undefined,
        categories: $(el)
          .children("category")
          .map((__, c) => $(c).attr("term") ?? $(c).text())
          .get()
          .filter(Boolean),
      });
    });
  } else {
    $("item").each((_, el) => {
      const source = $(el).children("source").first();
      const link =
        firstText($, el, ["link"]) ??
        $(el).children("link").first().attr("href") ??
        (($(el).children("guid").attr("isPermaLink") ?? "true") !== "false" ? firstText($, el, ["guid"]) : undefined) ??
        $(el).attr("rdf:about") ??
        "";
      entries.push({
        title: collapseWhitespace(htmlToText(firstText($, el, ["title"]) ?? "")),
        link: link.trim(),
        guid: firstText($, el, ["guid"]),
        publishedAt: parseFeedDate(firstText($, el, ["pubDate", "dc\\:date", "published", "updated", "a10\\:updated", "atom\\:updated"])),
        summary: htmlToText(firstText($, el, ["description", "content\\:encoded", "summary"])) || undefined,
        author:
          firstText($, el, ["dc\\:creator", "author"])?.replace(/^\S+@\S+\s*\((.+)\)$/, "$1") || undefined,
        categories: $(el)
          .children("category")
          .map((__, c) => $(c).text().trim())
          .get()
          .filter(Boolean),
        sourceName: source.text().trim() || undefined,
        sourceUrl: source.attr("url") || undefined,
      });
    });
  }

  const title = (isAtom ? $("feed > title").first().text() : $("channel > title").first().text()).trim();
  return {
    title: title || undefined,
    format,
    entries: entries.filter((e) => e.title && e.link),
  };
}

/** Szybka kontrola, czy odpowiedź wygląda na kanał XML (a nie np. stronę HTML z błędem). */
export function looksLikeFeed(text: string): boolean {
  const head = text.slice(0, 600).replace(/^﻿/, "").trimStart();
  return /^<\?xml|^<rss[\s>]|^<feed[\s>]|^<rdf:RDF/i.test(head);
}
