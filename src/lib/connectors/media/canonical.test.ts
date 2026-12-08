import { describe, expect, it } from "vitest";
import { canonicalizeUrl, dedupMediaItems, titleFingerprint, urlExternalId, urlKey } from "./canonical";
import type { MediaItem } from "../../types";

function item(p: Partial<MediaItem>): MediaItem {
  return { platform: "rss:x", sourceType: "MEDIA", externalId: "id", url: "https://a.pl/1", title: "t", ...p };
}

describe("kanonizacja URL", () => {
  it("usuwa parametry śledzące, fragment, port, końcowy ukośnik; sortuje parametry", () => {
    expect(canonicalizeUrl("http://WWW.Example.PL:80/a/b/?utm_source=x&b=2&fbclid=1&a=1#sekcja")).toBe(
      "https://www.example.pl/a/b?a=1&b=2",
    );
    expect(canonicalizeUrl("nie-url")).toBe("nie-url");
    expect(canonicalizeUrl("mailto:a@b.pl")).toBe("mailto:a@b.pl");
  });

  it("Google News: usuwa hl/gl/ceid/oc", () => {
    expect(canonicalizeUrl("https://news.google.com/rss/articles/ABC?oc=5&hl=pl&gl=PL&ceid=PL:pl")).toBe(
      "https://news.google.com/rss/articles/ABC",
    );
  });

  it("urlKey ignoruje schemat i www./m.", () => {
    expect(urlKey("https://www.rp.pl/a")).toBe(urlKey("http://m.rp.pl/a/?utm_medium=rss"));
    expect(urlExternalId("https://www.rp.pl/a")).toBe(urlExternalId("https://rp.pl/a#x"));
  });

  it("odcisk tytułu: bez polskich znaków i interpunkcji; null dla krótkich", () => {
    expect(titleFingerprint("Łódź: Nowa ustawa o OZE — co się zmieni?")).toBe("lodz nowa ustawa o oze co sie zmieni");
    expect(titleFingerprint("Krótki")).toBeNull();
  });
});

describe("deduplikacja w przebiegu", () => {
  it("łączy duplikaty po URL i po tytule; preferuje źródło pierwotne, sumuje frazy/dziedziny, max metryk", () => {
    const title = "Rząd przyjął projekt ustawy o rynku mocy energii";
    const out = dedupMediaItems([
      item({ platform: "google-news", externalId: "gn:1", url: "https://news.google.com/rss/articles/1", title, matchedPhrases: ["OZE"], requireRelevance: false }),
      item({ platform: "rss:rp", externalId: "url:1", url: "https://www.rp.pl/art?utm_source=rss", title, domainSlugs: ["energetyka-i-klimat"], requireRelevance: true }),
      item({ platform: "rss:dgp", externalId: "url:2", url: "https://rp.pl/art", title: "Inny tytuł zupełnie innego artykułu prasowego" }),
      item({ platform: "x", sourceType: "SOCIAL", externalId: "x:1", url: "https://x.com/a/status/1", title: "a", metrics: { likes: 1 } }),
      item({ platform: "x", sourceType: "SOCIAL", externalId: "x:1", url: "https://x.com/a/status/1", title: "a", metrics: { likes: 5 } }),
    ]);
    expect(out).toHaveLength(2);
    const article = out[0];
    expect(article.platform).toBe("rss:rp");
    expect(article.matchedPhrases).toEqual(["OZE"]);
    expect(article.domainSlugs).toEqual(["energetyka-i-klimat"]);
    expect(article.requireRelevance).toBe(false);
    expect(out[1].metrics).toEqual({ likes: 5 });
  });

  it("wpisy social nie są łączone po tytule", () => {
    const t = "Ten sam tekst wpisu w mediach społecznościowych dzisiaj";
    const out = dedupMediaItems([
      item({ sourceType: "SOCIAL", externalId: "a", url: "https://x.com/1", title: t }),
      item({ sourceType: "SOCIAL", externalId: "b", url: "https://x.com/2", title: t }),
    ]);
    expect(out).toHaveLength(2);
  });
});
