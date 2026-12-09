import { beforeEach, describe, expect, it } from "vitest";
import { BLOCKED_SOURCES, GOVPL_SITES, RSS_FEEDS, govPlSiteKey, type FeedConfig } from "./sources";
import { HttpError, type fetchText } from "./http";
import { checkRobots, clearRobotsCache, isBotChallenge, isPathAllowed, parseRobots, userAgentToken } from "./robots";
import { parseNewsSitemap } from "./sitemap";
import { fetchFeed, parseFeedItems, parseSitemapItems, passesEuOnly } from "./polishRss";
import { fixture } from "./testUtils";

describe("robots.txt", () => {
  const robots = parseRobots(`
# komentarz
User-agent: GPTBot
User-agent: CCBot
Disallow: /

User-agent: *
Disallow: /szukaj
Disallow: /*.pdf$
Allow: /szukaj/rss
Sitemap: https://example.pl/sitemap-news.xml
`);

  it("grupuje agentów, czyta Sitemap i stosuje najdłuższe dopasowanie", () => {
    expect(robots.sitemaps).toEqual(["https://example.pl/sitemap-news.xml"]);
    expect(isPathAllowed(robots, "/feed", "trinitytrustmonitor")).toBe(true);
    expect(isPathAllowed(robots, "/szukaj?q=x", "trinitytrustmonitor")).toBe(false);
    expect(isPathAllowed(robots, "/szukaj/rss", "trinitytrustmonitor")).toBe(true);
    expect(isPathAllowed(robots, "/raport.pdf", "trinitytrustmonitor")).toBe(false);
    expect(isPathAllowed(robots, "/raport.pdf?x=1", "trinitytrustmonitor")).toBe(true);
    // Reguły dla innych botów nas nie dotyczą.
    expect(isPathAllowed(robots, "/", "trinitytrustmonitor")).toBe(true);
    expect(isPathAllowed(robots, "/feed", "gptbot")).toBe(false);
  });

  it("grupa dla naszego tokenu ma pierwszeństwo przed *", () => {
    const r = parseRobots("User-agent: *\nAllow: /\n\nUser-agent: TrinityTrustMonitor\nDisallow: /rss");
    expect(isPathAllowed(r, "/rss", userAgentToken("TrinityTrustMonitor/1.0 (x)"))).toBe(false);
    expect(isPathAllowed(r, "/inne", userAgentToken("TrinityTrustMonitor/1.0 (x)"))).toBe(true);
  });

  it("rozpoznaje strony-wyzwania systemów anty-botowych", () => {
    expect(isBotChallenge('<html><script src="/_Incapsula_Resource?SWJIYLWA=1"></script></html>')).toBe(true);
    expect(isBotChallenge("<!DOCTYPE html><title>Just a moment...</title>")).toBe(true);
    expect(isBotChallenge("<html><body>Zwykła strona</body></html>")).toBe(false);
  });

  describe("checkRobots", () => {
    beforeEach(() => clearRobotsCache());
    const fake = (handler: (url: string) => { status: number; text: string }) =>
      (async (url: string) => {
        const r = handler(url);
        if (r.status >= 400) throw new HttpError(r.status, url, r.text);
        return { status: r.status, text: r.text, url, headers: new Headers() };
      }) as unknown as typeof fetchText;

    it("403 na robots.txt = odmowa (blocked)", async () => {
      const v = await checkRobots("https://a.example/feed", fake(() => ({ status: 403, text: "" })));
      expect(v.allowed).toBe(false);
    });
    it("404 na robots.txt = brak ograniczeń", async () => {
      expect((await checkRobots("https://b.example/feed", fake(() => ({ status: 404, text: "" })))).allowed).toBe(true);
    });
    it("wyzwanie anty-botowe zamiast robots.txt = odmowa", async () => {
      const v = await checkRobots("https://c.example/feed", fake(() => ({ status: 200, text: "<html><title>Just a moment...</title></html>" })));
      expect(v.allowed).toBe(false);
    });
    it("Disallow dla ścieżki kanału = odmowa", async () => {
      const v = await checkRobots("https://d.example/rss", fake(() => ({ status: 200, text: "User-agent: *\nDisallow: /rss" })));
      expect(v).toEqual({ allowed: false, reason: "zablokowane przez robots.txt" });
    });
  });
});

describe("Google News sitemap", () => {
  const feed: FeedConfig = { id: "termedia", name: "Termedia", url: "https://www.termedia.pl/news-sitemap.xml", kind: "sitemap", domains: ["zdrowie-i-farmacja"], filter: false };

  it("parsuje <news:news>: tytuł, datę, język", () => {
    const parsed = parseNewsSitemap(fixture("news-sitemap-termedia.xml"));
    expect(parsed.kind).toBe("urlset");
    if (parsed.kind !== "urlset") return;
    expect(parsed.entries).toHaveLength(3);
    expect(parsed.entries[0]).toMatchObject({ title: "Kriobiopsja w diagnostyce obwodowych zmian ogniskowych płuc", language: "pl", publication: "Termedia" });
    expect(parsed.entries[0].publishedAt?.toISOString().slice(0, 10)).toBe("2026-12-09");
  });

  it("mapuje na wzmianki z platformą rss:<id>, regionem pl i dziedziną kanału", () => {
    const items = parseSitemapItems(fixture("news-sitemap-termedia.xml"), feed);
    expect(items).toHaveLength(3);
    expect(items[2]).toMatchObject({ platform: "rss:termedia", title: "Co ma żelazo do nerek?", region: "pl", lang: "pl", domainSlugs: ["zdrowie-i-farmacja"] });
  });

  it("indeks map: zwraca listę podmap", () => {
    const idx = parseNewsSitemap('<?xml version="1.0"?><sitemapindex><sitemap><loc>https://x.pl/news-1.xml</loc></sitemap></sitemapindex>');
    expect(idx).toEqual({ kind: "index", sitemaps: ["https://x.pl/news-1.xml"] });
  });
});

describe("filtr euOnly (anglojęzyczna prasa branżowa)", () => {
  const feed: FeedConfig = { id: "t", name: "T", url: "https://t.example/feed", domains: ["tyton"], filter: false, region: "eu", euOnly: true };
  it("przepuszcza tylko wpisy z kontekstem UE/Polski", () => {
    expect(passesEuOnly(feed, { title: "FDA authorizes new e-cigarette in the US" })).toBe(false);
    expect(passesEuOnly(feed, { title: "EU tobacco excise directive talks stall", summary: "" })).toBe(true);
    expect(passesEuOnly(feed, { title: "Market update", summary: "Poland raises excise on heated tobacco" })).toBe(true);
    const xml = `<?xml version="1.0"?><rss><channel><item><title>US vape ban</title><link>https://t.example/1</link></item>
      <item><title>European Commission TPD review</title><link>https://t.example/2</link></item></channel></rss>`;
    expect(parseFeedItems(xml, feed).map((i) => i.title)).toEqual(["European Commission TPD review"]);
    expect(parseFeedItems(xml, feed)[0]).toMatchObject({ region: "eu", lang: "en" });
  });
});

describe("fetchFeed — zasady dostępu", () => {
  beforeEach(() => clearRobotsCache());
  const feed: FeedConfig = { id: "x", name: "X", url: "https://e.example/rss", domains: [], filter: true };
  const fakeFetcher = (robots: string, body: string) =>
    (async (url: string) => ({ status: 200, text: url.endsWith("/robots.txt") ? robots : body, url, headers: new Headers() })) as unknown as typeof fetchText;

  it("nie pobiera kanału zablokowanego przez robots.txt", async () => {
    await expect(fetchFeed(feed, {} as NodeJS.ProcessEnv, fakeFetcher("User-agent: *\nDisallow: /rss", "<rss/>"))).rejects.toThrow(/blokada automatów/);
  });
  it("strona-wyzwanie zamiast kanału = blokada (bez obchodzenia)", async () => {
    await expect(
      fetchFeed(feed, {} as NodeJS.ProcessEnv, fakeFetcher("", '<html><script src="/_Incapsula_Resource?x"></script></html>')),
    ).rejects.toThrow(/blokada automatów/);
  });
  it("mapa news-sitemap pod adresem kanału jest parsowana", async () => {
    const items = await fetchFeed(feed, {} as NodeJS.ProcessEnv, fakeFetcher("", fixture("news-sitemap-termedia.xml")));
    expect(items).toHaveLength(3);
  });
});

describe("katalog źródeł", () => {
  it("unikalne id, adresy https, kategorie", () => {
    const ids = RSS_FEEDS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(RSS_FEEDS.every((f) => f.url.startsWith("https://") && f.category)).toBe(true);
    const pl = RSS_FEEDS.filter((f) => (f.region ?? "pl") === "pl");
    expect(pl.length).toBeGreaterThanOrEqual(75);
    for (const cat of ["agencja", "portal", "radio-tv", "prasa", "branzowe", "instytucje"]) {
      expect(pl.some((f) => f.category === cat)).toBe(true);
    }
    // Media branżowe dla nowych dziedzin.
    expect(RSS_FEEDS.some((f) => f.domains.includes("technologie"))).toBe(true);
    expect(RSS_FEEDS.some((f) => f.domains.includes("tyton"))).toBe(true);
  });

  it("wydawca zablokowany nie występuje jednocześnie jako kanał RSS (ten sam host)", () => {
    // Subdomeny to osobne serwisy (np. biznes.pap.pl działa, www.pap.pl blokuje automaty).
    const feedHosts = new Set(RSS_FEEDS.map((f) => new URL(f.url).hostname.replace(/^www\./, "")));
    for (const b of BLOCKED_SOURCES) expect(feedHosts.has(b.site)).toBe(false);
  });

  it("gov.pl: unikalne klucze resortów", () => {
    const keys = GOVPL_SITES.map(govPlSiteKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain("premier-wydarzenia");
    expect(keys).toContain("zdrowie");
  });
});
