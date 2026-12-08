import * as cheerio from "cheerio";
import type { MediaItem } from "../../types";
import { canonicalizeUrl, urlExternalId } from "./canonical";
import { GOVPL_SITES, maxAgeDays, type GovPlSite } from "./config";
import { errorMessage, fetchText, mapLimit, summarizeErrors } from "./http";
import { parseFeedDate } from "./rss";
import { collapseWhitespace, truncate } from "./text";
import { isFresh, type MediaConnector } from "./types";

/**
 * Aktualności ministerstw z portalu gov.pl (https://www.gov.pl/web/<ministerstwo>/wiadomosci).
 * gov.pl nie udostępnia RSS dla stron ministerstw, więc parsujemy listę wiadomości
 * (blok `.art-prev`: data, tytuł, lead). robots.txt gov.pl nie blokuje tych stron.
 */

const BASE = "https://www.gov.pl";

export function parseGovPlNews(html: string, site: GovPlSite): MediaItem[] {
  const $ = cheerio.load(html);
  const items: MediaItem[] = [];
  $(".art-prev li").each((_, li) => {
    const a = $(li).find(".title a").first();
    const href = a.attr("href");
    const title = collapseWhitespace(a.text());
    if (!href || !title) return;
    const url = canonicalizeUrl(href.startsWith("http") ? href : `${BASE}${href}`);
    const date = parseFeedDate(collapseWhitespace($(li).find(".date").first().text()));
    const intro = collapseWhitespace($(li).find(".intro").first().text());
    items.push({
      platform: `govpl:${site.slug}`,
      sourceType: "MEDIA",
      externalId: urlExternalId(url),
      url,
      title,
      summary: truncate(intro, 600),
      publisher: site.name,
      publishedAt: date,
      domainSlugs: site.domains,
      requireRelevance: site.filter,
      raw: { site: site.slug },
    });
  });
  return items;
}

export const govPlConnector: MediaConnector = {
  id: "govpl",
  label: "Komunikaty ministerstw (gov.pl)",
  sourceType: "MEDIA",
  checkConfig: () => null,
  async run(ctx) {
    const errors: string[] = [];
    const batches = await mapLimit(GOVPL_SITES, 3, async (site) => {
      try {
        const { text } = await fetchText(`${BASE}/web/${site.slug}/wiadomosci`, {
          headers: { Accept: "text/html" },
        });
        const parsed = parseGovPlNews(text, site);
        if (parsed.length === 0) throw new Error("brak wiadomości na liście — możliwa zmiana struktury strony");
        return parsed;
      } catch (err) {
        errors.push(`${site.name}: ${errorMessage(err)}`);
        return [];
      }
    });
    const maxAge = maxAgeDays(ctx.env);
    const items = batches.flat().filter((i) => isFresh(i.publishedAt, ctx.now, maxAge));
    return { items, isFallback: false, errorMessage: summarizeErrors(errors) };
  },
};
