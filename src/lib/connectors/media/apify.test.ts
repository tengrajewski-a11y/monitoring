import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APIFY_ACTORS,
  allocateApifyRuns,
  apifyActorId,
  apifyConnectors,
  enabledApifyPlatforms,
  mapApifyItems,
  planApifyRuns,
  runApifyActor,
  runApifyPlatform,
  type ApifyQuery,
} from "./apify";
import { jsonFixture, testContext } from "./testUtils";

const env = (v: Record<string, string>) => v as unknown as NodeJS.ProcessEnv;
const q: ApifyQuery = { query: "energetyka", domainSlugs: ["energetyka-i-klimat"], matchedPhrases: [] };

afterEach(() => vi.unstubAllGlobals());

describe("Apify — mapowanie wyników aktorów (fixtures wg przykładów ze stron aktorów)", () => {
  it("facebook (scraper_one/facebook-posts-search)", () => {
    const items = mapApifyItems(APIFY_ACTORS.facebook, jsonFixture("apify-facebook-posts-search.json"), [q]);
    expect(items[0]).toMatchObject({
      platform: "facebook",
      sourceType: "SOCIAL",
      externalId: "facebook:123456789012345",
      author: "Ministerstwo Zdrowia",
      metrics: { reactions: 25, comments: 3, shares: 2 },
      domainSlugs: ["energetyka-i-klimat"],
    });
    expect(items[0].publishedAt?.getTime()).toBe(1796637600000);
  });

  it("instagram (apify/instagram-hashtag-scraper) — ukryte polubienia (-1) pomijane", () => {
    const [item] = mapApifyItems(APIFY_ACTORS.instagram, jsonFixture("apify-instagram-hashtag.json"), [q]);
    expect(item).toMatchObject({
      platform: "instagram",
      url: "https://www.instagram.com/p/DXyZ123",
      author: "Zielona Energia (@zielona_energia)",
      metrics: { comments: 4 },
    });
  });

  it("tiktok (clockworks/tiktok-scraper) — błędne pozycje pomijane, przypisanie do zapytania", () => {
    const queries: ApifyQuery[] = [
      { query: "OZE", domainSlugs: [], matchedPhrases: [] },
      { query: "energetyka", domainSlugs: ["energetyka-i-klimat"], matchedPhrases: [] },
    ];
    const items = mapApifyItems(APIFY_ACTORS.tiktok, jsonFixture("apify-tiktok-search.json"), queries);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      platform: "tiktok",
      author: "Ekonomia na luzie (@ekonomia)",
      metrics: { views: 9800, likes: 410, shares: 12, comments: 30 },
      domainSlugs: ["energetyka-i-klimat"],
    });
  });

  it("linkedin (harvestapi/linkedin-post-search)", () => {
    const [item] = mapApifyItems(APIFY_ACTORS.linkedin, jsonFixture("apify-linkedin-post-search.json"), [q]);
    expect(item).toMatchObject({
      platform: "linkedin",
      externalId: "linkedin:7400000000000000009",
      author: "Jan Kowalski",
      metrics: { likes: 13, comments: 1, shares: 9 },
    });
    expect(item.publishedAt?.toISOString()).toBe("2026-12-07T08:00:00.000Z");
  });

  it("odpowiedź niebędąca tablicą => brak wyników", () => {
    expect(mapApifyItems(APIFY_ACTORS.linkedin, { error: "x" }, [q])).toEqual([]);
  });
});

describe("Apify — konfiguracja, plan uruchomień i wywołanie API", () => {
  it("platformy, aktory i podział limitu uruchomień", () => {
    expect(enabledApifyPlatforms(env({})).map((d) => d.platform)).toEqual(["facebook", "instagram", "tiktok", "linkedin"]);
    expect(enabledApifyPlatforms(env({ APIFY_PLATFORMS: "off" }))).toEqual([]);
    expect(apifyActorId(APIFY_ACTORS.facebook, env({ APIFY_ACTOR_FACEBOOK: "me/my-fb-actor" }))).toBe("me/my-fb-actor");
    expect(apifyActorId(APIFY_ACTORS.facebook, env({ APIFY_ACTOR_FACEBOOK: "../etc" }))).toBe("scraper_one/facebook-posts-search");
    const runs = allocateApifyRuns(enabledApifyPlatforms(env({})), env({ APIFY_MAX_RUNS_PER_RUN: "5" }));
    expect([...runs.values()]).toEqual([2, 1, 1, 1]);
  });

  it("aktor 'batch' obsługuje wiele zapytań w jednym uruchomieniu; facebook — jedno zapytanie na uruchomienie", () => {
    const ctx = testContext();
    const li = planApifyRuns(APIFY_ACTORS.linkedin, ctx, 1);
    expect(li).toHaveLength(1);
    expect(li[0].map((x) => x.query)).toEqual(["Ministerstwo Zdrowia", "AI Act", "energetyka", "NFZ"]);
    const fb = planApifyRuns(APIFY_ACTORS.facebook, ctx, 2);
    expect(fb.map((r) => r.length)).toEqual([1, 1]);
    const ig = planApifyRuns(APIFY_ACTORS.instagram, ctx, 1);
    expect(ig[0].map((x) => x.query)).toEqual(["ministerstwozdrowia", "aiact", "energetyka", "zdrowie"]);
    expect(APIFY_ACTORS.linkedin.buildInput(li[0], ctx, 40)).toMatchObject({ maxPosts: 10, postedLimit: "week", sortBy: "date" });
  });

  it("runApifyActor: run-sync-get-dataset-items z tokenem w nagłówku i limitami kosztów", async () => {
    const fetchMock = vi.fn(async () => new Response("[]", { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    await runApifyActor("apify/instagram-hashtag-scraper", { hashtags: ["oze"] }, env({ APIFY_TOKEN: "apify_api_x", APIFY_MAX_ITEMS: "30" }));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const u = new URL(url);
    expect(u.pathname).toBe("/v2/acts/apify~instagram-hashtag-scraper/run-sync-get-dataset-items");
    expect(u.searchParams.get("maxItems")).toBe("30");
    expect(u.searchParams.get("maxTotalChargeUsd")).toBe("0.25");
    expect(u.searchParams.has("token")).toBe(false);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer apify_api_x");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 402 })));
    await expect(runApifyActor("a/b", {}, env({ APIFY_TOKEN: "t" }))).rejects.toThrow(/402.*brak środków/);
  });

  it("runApifyPlatform zatrzymuje się po błędzie płatności", async () => {
    let calls = 0;
    const res = await runApifyPlatform(APIFY_ACTORS.facebook, testContext(), 3, async () => {
      calls++;
      throw new Error("Apify HTTP 402 (brak środków lub limit planu Apify)");
    });
    expect(calls).toBe(1);
    expect(res.errors).toHaveLength(1);
  });

  it("bez APIFY_TOKEN konektory są pomijane bez żądań sieciowych", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const c of apifyConnectors(env({}))) {
      expect(c.checkConfig(env({}))).toBe("Brak APIFY_TOKEN");
      expect((await c.run(testContext())).skipped).toBe(true);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
