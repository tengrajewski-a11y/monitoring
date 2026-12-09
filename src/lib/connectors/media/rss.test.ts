import { describe, expect, it } from "vitest";
import { looksLikeFeed, parseFeed, parseFeedDate } from "./rss";
import { parseFeedItems, configuredFeeds, extraFeedsFromEnv } from "./polishRss";
import { RSS_FEEDS } from "./config";
import { fixture } from "./testUtils";

describe("parseFeed — RSS 2.0", () => {
  it("parsuje kanał Rzeczpospolitej (tytuł, link, data)", () => {
    const feed = parseFeed(fixture("rss-rp.xml"));
    expect(feed.format).toBe("rss");
    expect(feed.entries.length).toBeGreaterThan(0);
    for (const e of feed.entries) {
      expect(e.title).not.toBe("");
      expect(e.link).toMatch(/^https:\/\//);
      expect(e.publishedAt).toBeInstanceOf(Date);
    }
  });

  it("obsługuje datę Drupala (PAP MediaRoom, czas lokalny Europe/Warsaw)", () => {
    const feed = parseFeed(fixture("rss-pap-mediaroom.xml"));
    expect(feed.entries[0].publishedAt?.toISOString()).toBe("2026-12-07T12:23:00.000Z");
  });

  it("obsługuje <a10:updated> (Rada UE)", () => {
    const feed = parseFeed(fixture("rss-consilium.xml"));
    expect(feed.entries.length).toBe(3);
    expect(feed.entries[0].publishedAt?.toISOString()).toBe("2026-12-07T17:00:00.000Z");
    expect(feed.entries[0].categories).toContain("Health");
  });
});

describe("parseFeed — Atom", () => {
  it("parsuje kanał Atom (Gazeta Prawna)", () => {
    const feed = parseFeed(fixture("atom-gazetaprawna.xml"));
    expect(feed.format).toBe("atom");
    expect(feed.entries.length).toBeGreaterThan(0);
    expect(feed.entries[0].link).toMatch(/^https:\/\/.*gazetaprawna\.pl/);
    expect(feed.entries.some((e) => e.title.includes("NFZ"))).toBe(true);
  });
});

describe("parseFeedDate", () => {
  it("RFC 822, ISO i polski format", () => {
    expect(parseFeedDate("Mon, 07 Dec 2026 18:04:28 +0100")?.toISOString()).toBe("2026-12-07T17:04:28.000Z");
    expect(parseFeedDate("2026-12-07T16:45:37.631Z")?.toISOString()).toBe("2026-12-07T16:45:37.631Z");
    expect(parseFeedDate("07.12.2026 13:23")?.toISOString()).toBe("2026-12-07T12:23:00.000Z");
    // czas letni (CEST, UTC+2)
    expect(parseFeedDate("07.07.2026 13:23")?.toISOString()).toBe("2026-07-07T11:23:00.000Z");
    expect(parseFeedDate("")).toBeUndefined();
    expect(parseFeedDate("bzdura")).toBeUndefined();
  });
});

describe("looksLikeFeed", () => {
  it("odróżnia XML od strony HTML z błędem (np. Imperva na pap.pl)", () => {
    expect(looksLikeFeed(fixture("rss-rp.xml"))).toBe(true);
    expect(looksLikeFeed(fixture("atom-gazetaprawna.xml"))).toBe(true);
    expect(looksLikeFeed("<html><body>Not found.<script src=\"/_Incapsula_Resource\"></script></body></html>")).toBe(false);
  });
});

describe("parseFeedItems / konfiguracja kanałów", () => {
  it("mapuje wpisy na MediaItem z kanonicznym URL i flagą filtrowania", () => {
    const feed = RSS_FEEDS.find((f) => f.id === "wysokienapiecie")!;
    const items = parseFeedItems(fixture("rss-wysokienapiecie.xml"), feed);
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]).toMatchObject({
      platform: "rss:wysokienapiecie",
      sourceType: "MEDIA",
      publisher: "WysokieNapiecie.pl",
      domainSlugs: ["energetyka-i-klimat"],
      requireRelevance: false,
    });
    expect(items[0].externalId).toMatch(/^url:[0-9a-f]{32}$/);
  });

  it("dzieli kanały na polskie i europejskie; MEDIA_FEEDS_DISABLED wyłącza kanał", () => {
    const pl = configuredFeeds({} as NodeJS.ProcessEnv, "pl");
    const eu = configuredFeeds({} as NodeJS.ProcessEnv, "eu");
    expect(pl.every((f) => (f.region ?? "pl") === "pl")).toBe(true);
    expect(eu.map((f) => f.id)).toContain("europarl-press");
    const without = configuredFeeds({ MEDIA_FEEDS_DISABLED: "rp, euobserver" } as unknown as NodeJS.ProcessEnv);
    expect(without.some((f) => f.id === "rp" || f.id === "euobserver")).toBe(false);
  });

  it("MEDIA_EXTRA_FEEDS — dodatkowe kanały z JSON (błędny JSON ignorowany)", () => {
    const env = {
      MEDIA_EXTRA_FEEDS: JSON.stringify([{ id: "Moj Kanal!", url: "https://example.org/feed", region: "eu" }]),
    } as unknown as NodeJS.ProcessEnv;
    expect(extraFeedsFromEnv(env)).toEqual([
      { id: "mojkanal", name: "Moj Kanal!", url: "https://example.org/feed", domains: [], filter: true, region: "eu", kind: "rss", euOnly: false },
    ]);
    expect(extraFeedsFromEnv({ MEDIA_EXTRA_FEEDS: "{nie json" } as unknown as NodeJS.ProcessEnv)).toEqual([]);
  });

  it("lista kanałów ma unikalne id i adresy https", () => {
    const ids = RSS_FEEDS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(RSS_FEEDS.every((f) => f.url.startsWith("https://"))).toBe(true);
  });
});
