import * as cheerio from "cheerio";
import { parseFeedDate } from "./rss";
import { collapseWhitespace, htmlToText } from "./text";

/**
 * Google News Sitemap (`<urlset xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">`)
 * — publiczna mapa najnowszych artykułów (ostatnie 48 h), którą wydawcy wskazują w robots.txt
 * (`Sitemap: …/sitemap-news.xml`). Używana dla wydawców bez kanału RSS.
 * Indeks map (`<sitemapindex>`) zwraca listę podmap do pobrania (bierzemy kilka pierwszych).
 */

export type SitemapEntry = {
  url: string;
  title?: string;
  publishedAt?: Date;
  publication?: string;
  language?: string;
  keywords?: string;
};

export type ParsedSitemap =
  | { kind: "urlset"; entries: SitemapEntry[] }
  | { kind: "index"; sitemaps: string[] }
  | { kind: "unknown" };

export function looksLikeSitemap(text: string): boolean {
  return /<urlset[\s>]|<sitemapindex[\s>]/.test(text.slice(0, 3000));
}

export function parseNewsSitemap(xml: string): ParsedSitemap {
  const $ = cheerio.load(xml.replace(/^﻿/, ""), { xml: true });
  if ($("sitemapindex").length > 0) {
    return {
      kind: "index",
      sitemaps: $("sitemapindex > sitemap > loc")
        .map((_, el) => $(el).text().trim())
        .get()
        .filter(Boolean),
    };
  }
  if ($("urlset").length === 0) return { kind: "unknown" };
  const entries: SitemapEntry[] = [];
  $("urlset > url").each((_, el) => {
    const url = $(el).children("loc").first().text().trim();
    if (!url) return;
    const news = $(el).children("news\\:news").first();
    const title = collapseWhitespace(htmlToText(news.children("news\\:title").first().text()));
    const date =
      news.children("news\\:publication_date").first().text().trim() ||
      $(el).children("lastmod").first().text().trim();
    const pub = news.children("news\\:publication").first();
    entries.push({
      url,
      title: title || undefined,
      publishedAt: parseFeedDate(date),
      publication: pub.children("news\\:name").first().text().trim() || undefined,
      language: pub.children("news\\:language").first().text().trim() || undefined,
      keywords: news.children("news\\:keywords").first().text().trim() || undefined,
    });
  });
  return { kind: "urlset", entries };
}
