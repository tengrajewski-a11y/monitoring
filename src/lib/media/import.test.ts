import { describe, expect, it } from "vitest";
import { IMPORT_MAX_ITEMS, mentionToMediaItem, parseImportBody } from "./import";

describe("walidacja importu (POST /api/media/import)", () => {
  it("przyjmuje tablicę lub obiekt { provider, items }; odrzuca błędne pozycje pojedynczo", () => {
    const res = parseImportBody({
      provider: "Brand24",
      items: [
        { url: "https://www.facebook.com/p/1", text: "Wpis o OZE", platform: "facebook", externalId: "1", metrics: { likes: 3, nieznane: 9 } },
        { url: "javascript:alert(1)", title: "x" },
        { url: "https://a.pl" },
        { url: "https://a.pl/2", title: "OK", publishedAt: "wczoraj" },
        { url: "https://a.pl/3", title: "OK", domains: ["Zly Slug"] },
      ],
    });
    if ("error" in res) throw new Error(res.error);
    expect(res.provider).toBe("brand24");
    expect(res.mentions).toHaveLength(1);
    expect(res.mentions[0].metrics).toEqual({ likes: 3 });
    expect(res.rejected.map((r) => r.index)).toEqual([1, 2, 3, 4]);
    expect(res.rejected[1].error).toMatch(/title albo text/);
  });

  it("odrzuca całe żądanie przy złym formacie lub zbyt wielu pozycjach", () => {
    expect(parseImportBody("tekst")).toHaveProperty("error");
    expect(parseImportBody({ items: "x" })).toHaveProperty("error");
    expect(parseImportBody(Array.from({ length: IMPORT_MAX_ITEMS + 1 }, () => ({})))).toHaveProperty("error");
    const arr = parseImportBody([{ url: "https://a.pl", title: "T" }], "apify");
    expect(arr).toMatchObject({ provider: "apify", mentions: [{ url: "https://a.pl", title: "T" }] });
  });

  it("mapuje wzmiankę: social vs artykuł, externalId, twitter => x", () => {
    const post = mentionToMediaItem(
      { url: "https://twitter.com/a/status/9?utm_source=x", text: "Pierwsza linia\nreszta", platform: "twitter", externalId: "9" },
      "zapier",
    );
    expect(post).toMatchObject({
      platform: "x",
      sourceType: "SOCIAL",
      externalId: "x:9",
      url: "https://twitter.com/a/status/9",
      title: "Pierwsza linia",
      requireRelevance: false,
    });
    const article = mentionToMediaItem({ url: "https://www.rp.pl/a", title: "Artykuł", publisher: "Rzeczpospolita" }, "brand24");
    expect(article.sourceType).toBe("MEDIA");
    expect(article.platform).toBe("brand24");
    expect(article.externalId).toMatch(/^url:/);
    const forced = mentionToMediaItem({ url: "https://blog.pl/a", title: "Wpis", platform: "blog", type: "post" }, "make");
    expect(forced.sourceType).toBe("SOCIAL");
  });
});
