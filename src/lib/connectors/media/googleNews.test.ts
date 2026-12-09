import { describe, expect, it } from "vitest";
import {
  buildGoogleNewsUrl,
  googleNewsQueries,
  parseGoogleNewsFeed,
  publisherFromTitle,
  stripPublisherSuffix,
} from "./googleNews";
import { fixture, testContext } from "./testUtils";

describe("Google News RSS", () => {
  it("buduje adres wydania polskiego i unijnego", () => {
    expect(buildGoogleNewsUrl("OZE when:7d")).toBe(
      "https://news.google.com/rss/search?q=OZE+when%3A7d&hl=pl&gl=PL&ceid=PL%3Apl",
    );
    expect(buildGoogleNewsUrl("AI Act", "eu")).toContain("hl=en-GB&gl=BE&ceid=BE%3Aen");
  });

  it("wyciąga wydawcę z <source> i usuwa go z tytułu", () => {
    const items = parseGoogleNewsFeed(fixture("google-news-search.xml"), {
      query: "q",
      region: "pl",
      domainSlugs: ["energetyka-i-klimat"],
      matchedPhrases: [],
    });
    expect(items.length).toBe(4);
    expect(items[0].publisher).toBe("CIRE.pl");
    expect(items[0].title).toBe("ETS2: Czy transformacja energetyczna nadąży za spadającą podażą?");
    expect(items[0].externalId.startsWith("gn:")).toBe(true);
    expect(items[0].url).toMatch(/^https:\/\/news\.google\.com\/rss\/articles\//);
    expect(items[0].domainSlugs).toEqual(["energetyka-i-klimat"]);
    expect(items[0].lang).toBe("pl");
  });

  it("wydawca z końcówki tytułu, gdy brak <source>", () => {
    expect(publisherFromTitle("Ceny prądu rosną - Rzeczpospolita")).toBe("Rzeczpospolita");
    expect(publisherFromTitle("Bez wydawcy")).toBeUndefined();
    expect(stripPublisherSuffix("Tytuł - PAP", "PAP")).toBe("Tytuł");
    expect(stripPublisherSuffix("Tytuł - PAP", "Inny")).toBe("Tytuł - PAP");
  });

  it("zapytania: dziedziny PL + EU + site:, frazy wg regionu", () => {
    const qs = googleNewsQueries(testContext());
    const energy = qs.filter(
      (q) => q.domainSlugs[0] === "energetyka-i-klimat" && q.matchedPhrases.length === 0 && !q.requireRelevance && !/^site:/.test(q.query),
    );
    // PL: dziedzina + 3 grupy wydawców `site:` (≤ 10 na zapytanie); UE: dziedzina + Politico/Euractiv.
    expect(energy.map((q) => q.region)).toEqual(["pl", "eu", "pl", "pl", "pl", "eu"]);
    expect(energy[2].query).toMatch(/\(site:pap\.pl OR site:onet\.pl/);
    for (const q of energy.slice(2, 5)) expect(q.query.match(/site:/g)!.length).toBeLessThanOrEqual(10);
    expect(energy[5].query).toMatch(/site:politico\.eu OR site:euractiv\.com/);
    // Wariant UE ma niski limit wyników (tylko wyraźnie unijne tematy, bez zalewu EN).
    expect(energy.filter((q) => q.region === "eu").every((q) => q.maxItems === 15)).toBe(true);

    // Instytucje bez kanału: zapytanie `site:` bez terminów; URE przypisany do energetyki.
    const ure = qs.find((q) => q.query.startsWith("site:ure.gov.pl"));
    expect(ure).toMatchObject({ region: "pl", domainSlugs: ["energetyka-i-klimat"], requireRelevance: false });
    const gus = qs.find((q) => q.query.startsWith("site:stat.gov.pl"));
    expect(gus).toMatchObject({ domainSlugs: [], requireRelevance: true });

    const health = qs.filter((q) => q.matchedPhrases.includes("Ministerstwo Zdrowia"));
    expect(health.map((q) => q.region)).toEqual(["pl"]);
    expect(health[0].query).toBe('"Ministerstwo Zdrowia" when:7d');
    const aiAct = qs.filter((q) => q.matchedPhrases.includes("AI Act"));
    expect(aiAct.map((q) => q.region)).toEqual(["pl", "eu"]);
  });

  it("GOOGLE_NEWS_EU=0 i GOOGLE_NEWS_SITES=0 ograniczają zapytania", () => {
    const qs = googleNewsQueries(
      testContext({ env: { GOOGLE_NEWS_EU: "0", GOOGLE_NEWS_SITES: "0" } as unknown as NodeJS.ProcessEnv }),
    );
    expect(qs.every((q) => q.region === "pl")).toBe(true);
    expect(qs.some((q) => q.query.includes("site:"))).toBe(false);
  });
});
