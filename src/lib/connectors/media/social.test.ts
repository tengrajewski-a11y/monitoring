import { describe, expect, it } from "vitest";
import { blueskyConnector, blueskyQueries } from "./bluesky";
import { COMPOSIO_TOOLS } from "./composio";
import { mastodonConnector, mastodonRequests } from "./mastodon";
import { formatHandles, normalizeHandle, parseHandles, parseHandlesText, watchLabel, watchMeta, watchesFor } from "./social";
import { estimateSocialCost } from "../../media/socialCost";
import { testContext, testSocialWatches } from "./testUtils";
import { xApiQuery, xQueries } from "./x";
import { youtubeQueries } from "./youtube";

const env = (v: Record<string, string>) => v as unknown as NodeJS.ProcessEnv;
const ws = testSocialWatches();

describe("konfiguracja nasłuchu — pomocnicze", () => {
  it("normalizuje konta i odrzuca nieznane platformy", () => {
    expect(normalizeHandle("x", "@MZ_GOV_PL")).toBe("MZ_GOV_PL");
    expect(normalizeHandle("x", "https://twitter.com/MZ_GOV_PL?lang=pl")).toBe("MZ_GOV_PL");
    expect(normalizeHandle("telegram", "https://t.me/s/rmf24")).toBe("rmf24");
    expect(normalizeHandle("instagram", "https://www.instagram.com/orlen_official/")).toBe("orlen_official");
    expect(parseHandles({ x: "@a", foo: "b", linkedin: "  ", telegram: 5 })).toEqual({ x: "a" });
    expect(parseHandles(null)).toEqual({});
  });

  it("etykiety, metadane, wybór pozycji wg platformy", () => {
    expect(watchLabel({ type: "hashtag", value: "AIAct" })).toBe("#AIAct");
    expect(watchMeta(ws[2])).toMatchObject({ matchedPhrases: ["Jan Kowalski"], alert: true, requireRelevance: false });
    expect(watchMeta(ws[1], { ownPosts: true }).requireRelevance).toBe(true);
    expect(watchesFor({ socialWatches: ws }, "telegram").map((w) => w.id)).toEqual(["w5"]);
  });
});

describe("konektory social pytają WYŁĄCZNIE o skonfigurowane pozycje", () => {
  const ctx = testContext({ env: env({ X_MAX_QUERIES: "10", YOUTUBE_MAX_QUERIES: "10", MASTODON_ACCESS_TOKEN: "t" }) });

  it("X API v2", () => {
    expect(xQueries(ctx).map((q) => q.query)).toEqual([
      '("Ministerstwo Zdrowia" OR @MZ_GOV_PL OR from:MZ_GOV_PL) -is:retweet',
      "#AIAct lang:pl -is:retweet",
      '("Jan Kowalski" OR @jkowalski OR from:jkowalski) -is:retweet',
      "from:PKN_ORLEN -is:retweet",
    ]);
    expect(xQueries(ctx)[3]).toMatchObject({ maxResults: 15, requireRelevance: false, domainSlugs: ["energetyka-i-klimat"] });
    expect(xApiQuery({ ...ws[3], handles: {} })).toBe("from:Orlen -is:retweet");
  });

  it("Bluesky: wyszukiwanie + wpisy konta", () => {
    const withAccount = testContext({ socialWatches: [...ws, { ...ws[0], id: "b", type: "account", value: "MZ", handles: { bluesky: "mz.bsky.social" }, platforms: ["bluesky"] }] });
    expect(blueskyQueries(withAccount).map((q) => [q.kind, q.q, q.limit])).toEqual([
      ["search", '"Ministerstwo Zdrowia"', 20],
      ["search", "#AIAct", 30],
      ["author", "mz.bsky.social", 20],
    ]);
  });

  it("Mastodon: hashtag; fraza z tokenem — wyszukiwanie; bez pozycji — pominięty", async () => {
    const reqs = mastodonRequests(ctx);
    expect(reqs.map((r) => r.path)).toEqual(["/api/v1/timelines/tag/AIAct?limit=30"]);
    const res = await mastodonConnector.run(testContext({ socialWatches: [] }));
    expect(res.skipped).toBe(true);
  });

  it("YouTube: tylko pozycje z platformą YouTube", () => {
    expect(youtubeQueries(ctx).map((q) => q.query)).toEqual(["e-papierosy"]);
  });

  it("Composio: narzędzia social z pozycji nasłuchu, Google News (Serper) z fraz i dziedzin", () => {
    expect(COMPOSIO_TOOLS.linkedin.queries(ctx).map((q) => q.query)).toEqual(["Ministerstwo Zdrowia", "#AIAct", "Jan Kowalski"]);
    expect(COMPOSIO_TOOLS.facebook.queries(ctx).map((q) => q.query)).toEqual(["Ministerstwo Zdrowia", "e-papierosy"]);
    expect(COMPOSIO_TOOLS.instagram.queries(ctx).map((q) => q.query)).toEqual(["aiact"]);
    expect(COMPOSIO_TOOLS.x.queries(ctx)).toHaveLength(4);
    expect(COMPOSIO_TOOLS.news.queries(ctx).some((q) => q.origin === "domain")).toBe(true);
  });

  it("bez pozycji nasłuchu: brak zapytań (żadnych zapytań dziedzinowych w social)", async () => {
    const empty = testContext({ socialWatches: [] });
    expect(xQueries(empty)).toEqual([]);
    expect(blueskyQueries(empty)).toEqual([]);
    expect(youtubeQueries(empty)).toEqual([]);
    for (const id of ["x", "facebook", "linkedin", "tiktok", "instagram", "youtube"] as const) {
      expect(COMPOSIO_TOOLS[id].queries(empty)).toEqual([]);
    }
    expect((await blueskyConnector.run(empty)).skipped).toBe(true);
  });
});

describe("panel: konta w formularzu i szacunek kosztu", () => {
  it("parsuje i formatuje konta „platforma:konto”", () => {
    const r = parseHandlesText("x:@MZ_GOV_PL, linkedin:https://www.linkedin.com/company/ministerstwo-zdrowia/\ntelegram:https://t.me/rmf24");
    expect(r).toEqual({
      handles: { x: "MZ_GOV_PL", linkedin: "https://www.linkedin.com/company/ministerstwo-zdrowia/", telegram: "rmf24" },
      errors: [],
    });
    expect(formatHandles(r.handles)).toBe("x:MZ_GOV_PL, linkedin:https://www.linkedin.com/company/ministerstwo-zdrowia/, telegram:rmf24");
    expect(parseHandlesText("twitter:abc, bez-dwukropka").errors).toHaveLength(2);
  });

  it("szacunek kosztu na przebieg i dobę (plan jak w imporcie)", () => {
    const est = estimateSocialCost(ws, env({ INGEST_INTERVAL_MINUTES: "60" }), new Date("2026-12-07T12:00:00Z"));
    expect(est.paid.map((p) => p.platform)).toEqual(["x", "linkedin", "facebook", "instagram"]);
    expect(est.paid[0]).toMatchObject({ runs: 1, maxItems: 75, watches: 4 });
    expect(est.paid[0].usd).toBeCloseTo(0.064, 5);
    expect(est.totalUsd).toBeGreaterThan(0);
    expect(est.totalUsd).toBeLessThanOrEqual(1);
    expect(est.runsPerDay).toBe(24);
    expect(est.perDayUsd).toBeCloseTo(est.totalUsd * 24, 6);
    expect(est.skipped.some((n) => /TikTok/.test(n))).toBe(true);
    expect(est.free.map((f) => f.platform)).toEqual(["bluesky", "mastodon", "telegram", "youtube"]);
    expect(est.apifyConfigured).toBe(false);
    expect(estimateSocialCost([], env({})).totalUsd).toBe(0);
  });
});
