/**
 * Diagnostyka źródeł mediów na żywo (bez zapisu do bazy):
 *
 *   npx tsx scripts/check-media-sources.ts          # wszystkie kanały RSS/news-sitemap + gov.pl
 *   npx tsx scripts/check-media-sources.ts rp wnp   # wybrane kanały (id)
 *
 * Dla każdego źródła: robots.txt (nasz User-Agent), status, liczba wpisów, wiek najnowszego.
 * Kod wyjścia 1, gdy któreś źródło nie działa albo jest nieaktualne (> 14 dni).
 */
import "dotenv/config";
import { GOVPL_SITES, RSS_FEEDS, govPlSiteKey } from "../src/lib/connectors/media/config";
import { parseGovPlNews } from "../src/lib/connectors/media/govpl";
import { errorMessage, fetchText, mapLimit } from "../src/lib/connectors/media/http";
import { fetchFeed } from "../src/lib/connectors/media/polishRss";
import { checkRobots } from "../src/lib/connectors/media/robots";

type Row = { id: string; category: string; status: string; items: number; newestH: number | null; note: string };

function newestHours(dates: (Date | undefined)[]): number | null {
  const t = dates.map((d) => d?.getTime()).filter((x): x is number => typeof x === "number" && x <= Date.now() + 2 * 86_400_000);
  return t.length ? Math.round((Date.now() - Math.max(...t)) / 3_600_000) : null;
}

async function main() {
  const wanted = process.argv.slice(2).map((a) => a.toLowerCase());
  const feeds = RSS_FEEDS.filter((f) => wanted.length === 0 || wanted.includes(f.id));
  const gov = wanted.length === 0 ? GOVPL_SITES : GOVPL_SITES.filter((g) => wanted.includes(govPlSiteKey(g)));

  const rows: Row[] = await mapLimit(feeds, 6, async (f): Promise<Row> => {
    try {
      const items = await fetchFeed(f);
      const h = newestHours(items.map((i) => i.publishedAt));
      return { id: f.id, category: `${f.region ?? "pl"}:${f.category}`, status: h !== null && h > 14 * 24 ? "stale" : "ok", items: items.length, newestH: h, note: f.kind ?? "rss" };
    } catch (err) {
      return { id: f.id, category: `${f.region ?? "pl"}:${f.category}`, status: "error", items: 0, newestH: null, note: errorMessage(err).slice(0, 90) };
    }
  });
  rows.push(
    ...(await mapLimit(gov, 3, async (g): Promise<Row> => {
      const url = `https://www.gov.pl/web/${g.slug}/${g.path ?? "wiadomosci"}`;
      try {
        const v = await checkRobots(url);
        if (!v.allowed) throw new Error(v.reason);
        const res = await fetchText(url, { redirect: "manual", headers: { Accept: "text/html" } });
        if (res.status >= 300) throw new Error(`przekierowanie ${res.status}`);
        const items = parseGovPlNews(res.text, g);
        const h = newestHours(items.map((i) => i.publishedAt));
        return { id: `govpl:${govPlSiteKey(g)}`, category: "pl:instytucje", status: items.length ? "ok" : "error", items: items.length, newestH: h, note: "gov.pl" };
      } catch (err) {
        return { id: `govpl:${govPlSiteKey(g)}`, category: "pl:instytucje", status: "error", items: 0, newestH: null, note: errorMessage(err).slice(0, 90) };
      }
    })),
  );

  console.table(rows);
  const bad = rows.filter((r) => r.status !== "ok");
  console.log(`OK: ${rows.length - bad.length}/${rows.length}; problemy: ${bad.map((r) => `${r.id} (${r.status})`).join(", ") || "brak"}`);
  if (bad.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
