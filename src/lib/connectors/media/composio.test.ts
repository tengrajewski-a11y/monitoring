import { afterEach, describe, expect, it, vi } from "vitest";
import {
  COMPOSIO_TOOLS,
  allocateComposioBudget,
  composioAccount,
  composioConnectors,
  composioSlug,
  enabledComposioTools,
  executeComposioTool,
  idempotencyKey,
  runComposioTool,
  type ComposioQuery,
} from "./composio";
import { parseRelativeDate, parseTimestamp } from "./mapping";
import { jsonFixture, testContext } from "./testUtils";

type Envelope = { data: unknown };
const q: ComposioQuery = { query: "OZE", domainSlugs: ["energetyka-i-klimat"], matchedPhrases: [], origin: "domain" };
const now = new Date("2026-12-07T12:00:00Z");
const env = (v: Record<string, string>) => v as unknown as NodeJS.ProcessEnv;

afterEach(() => vi.unstubAllGlobals());

describe("Composio — mapowanie odpowiedzi (fixtures wg schematów wyjścia z katalogu)", () => {
  it("TWITTER_RECENT_SEARCH -> wpisy X z autorem i metrykami (ten sam externalId co konektor x.ts)", () => {
    const { data } = jsonFixture<Envelope>("composio-twitter-recent-search.json");
    const items = COMPOSIO_TOOLS.x.map(data, q, now);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      platform: "x",
      sourceType: "SOCIAL",
      externalId: "x:1866000000000000001",
      url: "https://x.com/jkowalski/status/1866000000000000001",
      author: "Jan Kowalski (@jkowalski)",
      metrics: { likes: 31, shares: 4, replies: 2, quotes: 1, bookmarks: 3, views: 1520 },
    });
  });

  it("GETANYAPI_LINKEDIN_SEARCH_POSTS -> posty (pomija puste), createdUtc w sekundach", () => {
    const { data } = jsonFixture<Envelope>("composio-linkedin-search-posts.json");
    const items = COMPOSIO_TOOLS.linkedin.map(data, q, now);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      platform: "linkedin",
      externalId: "linkedin:7400000000000000001",
      author: "Anna Nowak",
      metrics: { reactions: 57, comments: 4 },
    });
    expect(items[0].publishedAt?.toISOString()).toBe(new Date(1796630400 * 1000).toISOString());
  });

  it("JUST_ONE_API_FACEBOOK_SEARCH_POST -> posty (założony kształt data.results)", () => {
    const { data } = jsonFixture<Envelope>("composio-facebook-search-post.json");
    const items = COMPOSIO_TOOLS.facebook.map(data, q, now);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      platform: "facebook",
      externalId: "facebook:pfbid0abc",
      author: "Ministerstwo Zdrowia",
      metrics: { reactions: 120, comments: 33, shares: 12 },
    });
    // kod błędu JustOneAPI => brak wyników
    expect(COMPOSIO_TOOLS.facebook.map({ code: 500, data: null, message: "error" }, q, now)).toEqual([]);
    // inne warianty kształtu: tablica wprost
    expect(COMPOSIO_TOOLS.facebook.map({ code: 0, data: [{ id: "1", text: "abc", link: "https://fb.com/1" }] }, q, now)).toHaveLength(1);
  });

  it("SERPER_SEARCH_NEWS -> artykuły MEDIA z URL wydawcy (bez utm) i datą względną", () => {
    const { data } = jsonFixture<Envelope>("composio-serper-news.json");
    const items = COMPOSIO_TOOLS.news.map(data, q, now);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      platform: "serper-news",
      sourceType: "MEDIA",
      url: "https://www.wnp.pl/energetyka/rekordowa-produkcja-oze,1000.html",
      publisher: "wnp.pl",
    });
    expect(items[0].externalId).toMatch(/^url:/);
    expect(items[0].publishedAt?.toISOString()).toBe("2026-12-07T09:00:00.000Z");
  });

  it("TikTok i Instagram (GETANYAPI) — pomija konta prywatne", () => {
    const tt = COMPOSIO_TOOLS.tiktok.map(jsonFixture<Envelope>("composio-tiktok-search.json").data, q, now);
    expect(tt[0]).toMatchObject({ platform: "tiktok", author: "Energia PL (@energiapl)", metrics: { views: 15400, likes: 820 } });
    const ig = COMPOSIO_TOOLS.instagram.map(jsonFixture<Envelope>("composio-instagram-hashtag.json").data, q, now);
    expect(ig).toHaveLength(1);
    expect(ig[0]).toMatchObject({ platform: "instagram", externalId: "instagram:3500000000000000001", author: "Bałtyk Wind (@baltyk_wind)" });
    expect(ig[0].metrics).toEqual({ likes: 0, comments: 0 });
  });
});

describe("Composio — konfiguracja i budżet", () => {
  it("domyślne narzędzia i nadpisania slugów", () => {
    expect(enabledComposioTools(env({})).map((t) => t.id)).toEqual(["x", "facebook", "linkedin", "news"]);
    expect(enabledComposioTools(env({ COMPOSIO_TOOLS: "tiktok, nieznane, tiktok" })).map((t) => t.id)).toEqual(["tiktok"]);
    expect(enabledComposioTools(env({ COMPOSIO_TOOLS: "off" }))).toEqual([]);
    expect(composioSlug(COMPOSIO_TOOLS.facebook, env({ COMPOSIO_SLUG_FACEBOOK: "MY_FB_TOOL" }))).toBe("MY_FB_TOOL");
    expect(composioSlug(COMPOSIO_TOOLS.facebook, env({ COMPOSIO_SLUG_FACEBOOK: "zły slug!" }))).toBe(
      "JUST_ONE_API_FACEBOOK_SEARCH_POST",
    );
  });

  it("budżet wywołań dzielony między narzędzia, nigdy ponad limit", () => {
    const tools = enabledComposioTools(env({}));
    const b = allocateComposioBudget(tools, env({ COMPOSIO_MAX_REQUESTS_PER_RUN: "6" }));
    expect([...b.values()].reduce((a, c) => a + c, 0)).toBe(6);
    expect(b.get("x")).toBe(2);
    expect(b.get("news")).toBe(1);
    const explicit = allocateComposioBudget(tools, env({ COMPOSIO_MAX_REQUESTS_PER_RUN: "4", COMPOSIO_MAX_REQUESTS_NEWS: "10" }));
    expect(explicit.get("news")).toBe(4);
    expect(explicit.get("x")).toBe(0);
    expect(allocateComposioBudget(tools, env({})).get("x")).toBe(2); // domyślnie 8 / 4
  });

  it("konto: X wymaga user_id, dostawcy danych domyślnie instant_account", () => {
    expect(composioAccount(COMPOSIO_TOOLS.x, env({ COMPOSIO_USER_ID: "agencja" }))).toEqual({ user_id: "agencja" });
    expect(composioAccount(COMPOSIO_TOOLS.linkedin, env({}))).toEqual({ connected_account_id: "instant_account" });
    expect(composioAccount(COMPOSIO_TOOLS.linkedin, env({ COMPOSIO_ACCOUNT_LINKEDIN: "ca_123" }))).toEqual({
      connected_account_id: "ca_123",
    });
    expect(composioAccount(COMPOSIO_TOOLS.news, env({ COMPOSIO_ACCOUNT_NEWS: "user", COMPOSIO_USER_ID: "u" }))).toEqual({
      user_id: "u",
    });
  });

  it("klucz idempotencji stabilny w obrębie godziny", () => {
    const a = idempotencyKey("S", { query: "x" }, new Date("2026-12-07T12:01:00Z"));
    const b = idempotencyKey("S", { query: "x" }, new Date("2026-12-07T12:59:00Z"));
    const c = idempotencyKey("S", { query: "x" }, new Date("2026-12-07T13:00:00Z"));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a.length).toBeLessThanOrEqual(255);
  });

  it("runComposioTool: limit zapytań, idempotency_key + max_cost_usd dla GETANYAPI, przerwanie po 401", async () => {
    const ctx = testContext({ env: env({ COMPOSIO_MAX_COST_USD: "0.02" }) });
    const calls: { slug: string; body: Record<string, unknown> }[] = [];
    const fake = async (slug: string, body: Record<string, unknown>) => {
      calls.push({ slug, body });
      return { data: jsonFixture<Envelope>("composio-linkedin-search-posts.json").data };
    };
    const res = await runComposioTool(COMPOSIO_TOOLS.linkedin, ctx, 2, fake);
    expect(calls).toHaveLength(2);
    const args = calls[0].body.arguments as Record<string, unknown>;
    expect(calls[0].slug).toBe("GETANYAPI_LINKEDIN_SEARCH_POSTS");
    expect(args).toMatchObject({ query: "Ministerstwo Zdrowia", max_cost_usd: "0.02", date_posted: "last-week" });
    expect(String(args.idempotency_key)).toMatch(/^omnitoring-/);
    expect(calls[0].body.connected_account_id).toBe("instant_account");
    expect(res.stats).toEqual({ requests: 2, costUsd: 0.008 });
    // pierwsze zapytanie to fraza — wyniki oznaczone frazą
    expect(res.items[0].matchedPhrases).toEqual(["Ministerstwo Zdrowia"]);

    let n = 0;
    const failing = async () => {
      n++;
      throw new Error("Composio HTTP 401 (nieprawidłowy klucz lub brak uprawnień): x");
    };
    const r2 = await runComposioTool(COMPOSIO_TOOLS.news, ctx, 5, failing);
    expect(n).toBe(1);
    expect(r2.errors).toHaveLength(1);
  });

  it("executeComposioTool: POST /tools/execute/{slug} z x-api-key; błąd narzędzia => wyjątek", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { articles: [] }, error: null, successful: true, log_id: "l" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await executeComposioTool("SERPER_SEARCH_NEWS", { arguments: { query: "OZE" } }, env({ COMPOSIO_API_KEY: "ck_test" }));
    expect(res.logId).toBe("l");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://backend.composio.dev/api/v3.1/tools/execute/SERPER_SEARCH_NEWS");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("ck_test");
    expect(JSON.parse(String(init.body))).toEqual({ arguments: { query: "OZE" } });

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: {}, error: "No connected account", successful: false }), { status: 200 })));
    await expect(executeComposioTool("X", {}, env({ COMPOSIO_API_KEY: "k" }))).rejects.toThrow(/No connected account/);

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "Insufficient credits", slug: "PAYMENT" } }), { status: 402 })));
    await expect(executeComposioTool("X", {}, env({ COMPOSIO_API_KEY: "k" }))).rejects.toThrow(/402.*brak środków.*Insufficient credits/);
  });

  it("bez COMPOSIO_API_KEY konektory są pomijane i nie wysyłają żądań", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const connectors = composioConnectors(env({}));
    expect(connectors.map((c) => c.id)).toEqual(["composio:x", "composio:facebook", "composio:linkedin", "composio:news"]);
    for (const c of connectors) {
      expect(c.checkConfig(env({}))).toMatch(/COMPOSIO_API_KEY/);
      const r = await c.run(testContext());
      expect(r.skipped).toBe(true);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(connectors[0].checkConfig(env({ COMPOSIO_API_KEY: "k" }))).toMatch(/COMPOSIO_USER_ID/);
  });
});

describe("mapping — daty", () => {
  it("parseTimestamp: sekundy, milisekundy, ISO", () => {
    expect(parseTimestamp(1796630400)?.getTime()).toBe(1796630400000);
    expect(parseTimestamp(1796630400000)?.getTime()).toBe(1796630400000);
    expect(parseTimestamp("2026-12-07T08:00:00Z")?.toISOString()).toBe("2026-12-07T08:00:00.000Z");
    expect(parseTimestamp("nie data")).toBeUndefined();
  });
  it("parseRelativeDate: 'X hours ago', 'yesterday', data absolutna", () => {
    expect(parseRelativeDate("2 days ago", now)?.toISOString()).toBe("2026-12-05T12:00:00.000Z");
    expect(parseRelativeDate("1 week ago", now)?.toISOString()).toBe("2026-11-30T12:00:00.000Z");
    expect(parseRelativeDate("yesterday", now)?.toISOString()).toBe("2026-12-06T12:00:00.000Z");
    expect(parseRelativeDate("Dec 5, 2026", now)?.getUTCDate()).toBeGreaterThanOrEqual(4);
  });
});
