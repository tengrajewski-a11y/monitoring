import { describe, expect, it } from "vitest";
import {
  APIFY_MODES,
  apifyActorId,
  apifyActorPath,
  apifyConnectors,
  enabledApifyPlatforms,
  estimateRunUsd,
  mapApifyItems,
  planApifyRuns,
  runApifyPlatform,
  xSearchTerm,
} from "./apify";
import { jsonFixture, testContext, testSocialWatches } from "./testUtils";

const env = (v: Record<string, string>) => v as unknown as NodeJS.ProcessEnv;
const mode = (id: string) => APIFY_MODES.find((m) => m.id === id)!;
const watches = testSocialWatches();
const w = (id: string) => watches.find((x) => x.id === id)!;

describe("Apify — zapytania tylko z konfiguracji nasłuchu", () => {
  it("zapytanie X zależy od typu pozycji", () => {
    expect(xSearchTerm(w("w1"))).toBe('("Ministerstwo Zdrowia" OR @MZ_GOV_PL OR from:MZ_GOV_PL) -filter:retweets');
    expect(xSearchTerm(w("w2"))).toBe("#AIAct lang:pl -filter:retweets");
    expect(xSearchTerm(w("w4"))).toBe("from:PKN_ORLEN -filter:retweets");
    expect(xSearchTerm({ ...w("w4"), handles: {} , value: "Orlen konto" })).toBe(""); // konto bez uchwytu X — brak zapytania
  });

  it("plan: tylko pozycje włączone dla platformy; limity uruchomień, kosztu i minimalnej opłaty", () => {
    const { plans, skipped } = planApifyRuns(testContext({ env: env({ APIFY_TOKEN: "t" }) }));
    expect(plans.map((p) => [p.mode.id, p.watches.map((x) => x.id)])).toEqual([
      ["x", ["w1", "w2", "w3", "w4"]],
      ["linkedin_search", ["w1", "w2", "w3"]],
      ["linkedin_profile", ["w3"]],
      ["linkedin_company", ["w1"]],
      ["facebook_search", ["w1"]],
      ["facebook_search", ["w6"]],
      ["facebook_pages", ["w4"]],
      ["instagram_hashtag", ["w2"]],
    ]);
    // 9. uruchomienie (Instagram – konta) przekracza APIFY_MAX_RUNS_PER_RUN=8; TikTok ma minimalną opłatę 0,50 USD.
    expect(skipped.map((s) => s.platform)).toEqual(["instagram", "tiktok"]);
    expect(skipped[1].note).toMatch(/minimalna opłata aktora 0.5 USD/);
    const x = plans[0];
    expect(x.input).toMatchObject({ sort: "Latest", maxItems: 75, start: "2026-11-30", includeSearchTerms: true });
    expect(x.maxItems).toBe(75);
    expect(plans.reduce((s, p) => s + p.estimateUsd, 0)).toBeLessThanOrEqual(1);
  });

  it("plan respektuje APIFY_PLATFORMS, APIFY_MAX_USD_PER_RUN i brak pozycji", () => {
    const onlyX = planApifyRuns(testContext({ env: env({ APIFY_PLATFORMS: "x" }) }));
    expect(onlyX.plans.map((p) => p.mode.id)).toEqual(["x"]);
    const tight = planApifyRuns(testContext({ env: env({ APIFY_MAX_USD_PER_RUN: "0.1" }) }));
    expect(tight.plans.map((p) => p.mode.id)).toEqual(["x", "linkedin_profile"]);
    expect(planApifyRuns(testContext({ socialWatches: [] })).plans).toEqual([]);
    expect(enabledApifyPlatforms(env({ APIFY_PLATFORMS: "off" }))).toEqual([]);
  });

  it("wejścia aktorów zgodne ze schematami (8.12.2026)", () => {
    const ctx = testContext();
    expect(mode("linkedin_search").buildInput([w("w2")], ctx)).toEqual({ searchQueries: ["#AIAct"], maxPosts: 30, postedLimit: "week", sortBy: "date" });
    expect(mode("linkedin_company").buildInput([w("w1")], ctx)).toMatchObject({ targetUrls: ["https://www.linkedin.com/company/ministerstwo-zdrowia/"], maxPosts: 20 });
    expect(mode("facebook_search").buildInput([w("w6")], ctx)).toEqual({
      query: "e-papierosy", resultsCount: 20, searchType: "latest", startDate: "2026-11-30", endDate: "2026-12-07",
    });
    expect(mode("facebook_pages").buildInput([w("w4")], ctx)).toEqual({ startUrls: [{ url: "https://www.facebook.com/orlen" }], resultsLimit: 15, onlyPostsNewerThan: "2026-11-30" });
    expect(mode("instagram_hashtag").buildInput([w("w2")], ctx)).toEqual({ hashtags: ["aiact"], resultsType: "posts", resultsLimit: 30 });
    expect(mode("instagram_profile").buildInput([w("w4")], ctx)).toMatchObject({ username: ["orlen_official"], resultsLimit: 15 });
    expect(mode("tiktok").buildInput([w("w2"), w("w4")], ctx)).toMatchObject({ hashtags: ["AIAct"], searchQueries: [], profiles: ["orlen"], resultsPerPage: 30 });
  });

  it("szacunek kosztu: X — opłata za zapytanie obejmuje ~40 wyników", () => {
    expect(estimateRunUsd(mode("x"), [w("w1"), w("w2")], 50)).toBeCloseTo(0.032, 5);
    expect(estimateRunUsd(mode("x"), [w("w1")], 50)).toBeCloseTo(0.016 + 10 * 0.0004, 5);
    expect(estimateRunUsd(mode("linkedin_search"), [w("w1")], 20)).toBeCloseTo(0.04005, 5);
  });

  it("aktor: domyślny, APIFY_ACTOR_<TRYB>, APIFY_ACTOR_<PLATFORMA> (tryb podstawowy), ścieżka API", () => {
    expect(apifyActorId(mode("x"), env({}))).toBe("apidojo/twitter-scraper-lite");
    expect(apifyActorId(mode("x"), env({ APIFY_ACTOR_X: "apidojo/tweet-scraper" }))).toBe("apidojo/tweet-scraper");
    expect(apifyActorId(mode("linkedin_profile"), env({ APIFY_ACTOR_LINKEDIN: "inny/aktor" }))).toBe("harvestapi/linkedin-profile-posts");
    expect(apifyActorId(mode("linkedin_profile"), env({ APIFY_ACTOR_LINKEDIN_PROFILE: "inny/aktor" }))).toBe("inny/aktor");
    expect(apifyActorId(mode("x"), env({ APIFY_ACTOR_X: "zły aktor; rm" }))).toBe("apidojo/twitter-scraper-lite");
    expect(apifyActorPath("harvestapi/linkedin-post-search")).toBe("harvestapi~linkedin-post-search");
  });
});

describe("Apify — mapowanie wyników (fixtures z przykładów aktorów)", () => {
  it("X: wpisy, metryki, przypisanie do pozycji po searchTerm, region pl", () => {
    const items = mapApifyItems(mode("x"), jsonFixture("apify-x-tweets.json"), [w("w1"), w("w2")]);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      platform: "x",
      externalId: "x:1997000000000000001",
      url: "https://x.com/MZ_GOV_PL/status/1997000000000000001",
      author: "Ministerstwo Zdrowia (@MZ_GOV_PL)",
      matchedPhrases: ["Ministerstwo Zdrowia"],
      domainSlugs: ["zdrowie-i-farmacja"],
      region: "pl",
      alert: false,
      metrics: { likes: 87, shares: 12, replies: 4, quotes: 2, views: 15400, bookmarks: 3 },
    });
    expect(items[0].publishedAt?.toISOString()).toBe("2026-12-06T10:15:00.000Z");
    expect(items[1].matchedPhrases).toEqual(["#AIAct"]);
  });

  it("LinkedIn (wyszukiwanie): przypisanie po treści; pozycja klienta tworzy alert", () => {
    const items = mapApifyItems(mode("linkedin_search"), jsonFixture("apify-linkedin-post-search.json"), [w("w1"), w("w2"), w("w3")]);
    expect(items).toHaveLength(1);
    // Treść "AI Act —" nie zawiera "#AIAct" ani nazw — wynik nieprzypisany musi przejść filtr słów kluczowych.
    expect(items[0]).toMatchObject({ platform: "linkedin", externalId: "linkedin:7400000000000000009", matchedPhrases: [], requireRelevance: true });
    const single = mapApifyItems(mode("linkedin_search"), jsonFixture("apify-linkedin-post-search.json"), [w("w3")]);
    expect(single[0]).toMatchObject({ matchedPhrases: ["Jan Kowalski"], alert: true });
  });

  it("LinkedIn (firmy): przypisanie po universalName", () => {
    const items = mapApifyItems(mode("linkedin_company"), jsonFixture("apify-linkedin-company-posts.json"), [w("w1")]);
    expect(items[0]).toMatchObject({ author: "Ministerstwo Zdrowia", matchedPhrases: ["Ministerstwo Zdrowia"], metrics: { likes: 120, comments: 8, shares: 15 } });
    expect(items[0].publishedAt?.toISOString()).toBe("2026-12-07T10:00:00.000Z");
  });

  it("Facebook (wyszukiwanie i strony), Instagram (hashtag i konta), TikTok", () => {
    const fb = mapApifyItems(mode("facebook_search"), jsonFixture("apify-facebook-posts-search.json"), [w("w1")]);
    expect(fb[0]).toMatchObject({ platform: "facebook", externalId: "facebook:123456789012345", matchedPhrases: ["Ministerstwo Zdrowia"] });
    const pages = mapApifyItems(mode("facebook_pages"), jsonFixture("apify-facebook-pages.json"), [w("w4")]);
    // Wpisy własne konta z dziedziną — bez filtra słów kluczowych.
    expect(pages[0]).toMatchObject({ externalId: "facebook:1315686150601111", author: "ORLEN", matchedPhrases: ["Orlen"], requireRelevance: false, domainSlugs: ["energetyka-i-klimat"] });
    const ig = mapApifyItems(mode("instagram_hashtag"), jsonFixture("apify-instagram-hashtag.json"), [w("w2"), { ...w("w2"), id: "e", value: "energetyka" }]);
    expect(ig[0]).toMatchObject({ platform: "instagram", matchedPhrases: ["#energetyka"], author: "Zielona Energia (@zielona_energia)" });
    expect(ig[0].metrics?.likes).toBeUndefined();
    const igp = mapApifyItems(mode("instagram_profile"), jsonFixture("apify-instagram-profile.json"), [w("w4")]);
    expect(igp[0]).toMatchObject({ externalId: "instagram:3660778310592222546", matchedPhrases: ["Orlen"] });
    const tt = mapApifyItems(mode("tiktok"), jsonFixture("apify-tiktok-search.json"), [{ ...w("w6"), id: "t", value: "energetyka", type: "phrase" }, w("w2")]);
    expect(tt).toHaveLength(1);
    expect(tt[0]).toMatchObject({ platform: "tiktok", matchedPhrases: ["energetyka"], metrics: { views: 9800, likes: 410, shares: 12, comments: 30 } });
  });

  it("wyniki przycinane do limitu pozycji", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ type: "tweet", id: String(i), url: `https://x.com/a/status/${i}`, text: `wpis ${i}`, createdAt: "2026-12-06T10:00:00Z", author: { userName: "a" } }));
    expect(mapApifyItems(mode("x"), many, [w("w3")])).toHaveLength(10);
  });
});

describe("Apify — wykonanie (bez sieci)", () => {
  it("bez APIFY_TOKEN konektory są pomijane, bez żadnego wywołania", async () => {
    const connectors = apifyConnectors(env({}));
    expect(connectors.map((c) => c.id)).toEqual(["apify:x", "apify:linkedin", "apify:facebook", "apify:instagram", "apify:tiktok"]);
    expect(connectors[0].checkConfig(env({}))).toBe("Brak APIFY_TOKEN");
    const res = await connectors[0].run(testContext());
    expect(res.skipped).toBe(true);
  });

  it("uruchamia zaplanowane aktory platformy z limitem maxItems; 401 przerywa", async () => {
    const ctx = testContext({ env: env({ APIFY_TOKEN: "t" }) });
    const { plans } = planApifyRuns(ctx);
    const calls: { actor: string; maxItems?: number }[] = [];
    const res = await runApifyPlatform("linkedin", plans, ctx, async (actor, _input, _env, maxItems) => {
      calls.push({ actor, maxItems });
      if (actor.endsWith("linkedin-company-posts")) return jsonFixture("apify-linkedin-company-posts.json");
      return [];
    });
    expect(calls.map((c) => c.actor)).toEqual([
      "harvestapi/linkedin-post-search",
      "harvestapi/linkedin-profile-posts",
      "harvestapi/linkedin-company-posts",
    ]);
    expect(calls[0].maxItems).toBe(60);
    expect(res.items).toHaveLength(1);

    const failed = await runApifyPlatform("linkedin", plans, ctx, async () => {
      throw new Error("Apify HTTP 401 (nieprawidłowy APIFY_TOKEN)");
    });
    expect(failed.runs).toBe(1);
    expect(failed.errors[0]).toMatch(/401/);
  });
});
