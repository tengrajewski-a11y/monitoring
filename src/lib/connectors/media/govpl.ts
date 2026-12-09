import * as cheerio from "cheerio";
import type { MediaItem } from "../../types";
import { canonicalizeUrl, urlExternalId } from "./canonical";
import { GOVPL_SITES, govPlSiteKey, maxAgeDays, type GovPlSite } from "./config";
import { errorMessage, fetchText, mapLimit, summarizeErrors } from "./http";
import { checkRobots } from "./robots";
import { parseFeedDate } from "./rss";
import { collapseWhitespace, truncate } from "./text";
import { isFresh, type MediaConnector } from "./types";

/**
 * Aktualności resortów z portalu gov.pl (https://www.gov.pl/web/<resort>/<ścieżka>, zwykle
 * „wiadomosci”, w części resortów „aktualnosci…” — patrz GOVPL_SITES). gov.pl nie udostępnia
 * RSS dla stron resortów, więc parsujemy listę (blok `.art-prev`: data, tytuł, lead).
 * robots.txt gov.pl nie blokuje tych stron (sprawdzane przy każdym przebiegu).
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
      platform: `govpl:${govPlSiteKey(site)}`,
      sourceType: "MEDIA",
      externalId: urlExternalId(url),
      url,
      title,
      summary: truncate(intro, 600),
      publisher: site.name,
      publishedAt: date,
      domainSlugs: site.domains,
      requireRelevance: site.filter,
      lang: "pl",
      region: "pl",
      raw: { site: govPlSiteKey(site) },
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
        const url = `${BASE}/web/${site.slug}/${site.path ?? "wiadomosci"}`;
        if (ctx.env.MEDIA_RESPECT_ROBOTS !== "0") {
          const verdict = await checkRobots(url);
          if (!verdict.allowed) throw new Error(`blokada automatów: ${verdict.reason}`);
        }
        // Nieistniejąca ścieżka przekierowuje na stronę główną gov.pl — nie podążamy za tym.
        const res = await fetchText(url, { headers: { Accept: "text/html" }, redirect: "manual" });
        if (res.status >= 300) throw new Error(`przekierowanie (${res.status}) — zmieniona ścieżka listy aktualności`);
        const text = res.text;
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
