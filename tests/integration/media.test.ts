import { beforeEach, describe, expect, it } from "vitest";
import type { MediaItem } from "../../src/lib/types";
import type { MediaConnector } from "../../src/lib/connectors/media/types";
import { createDomain, hasTestDb, prisma, resetDb } from "./helpers";

const { ingestMedia } = await import("../../src/lib/media/ingest");
const { importMentions } = await import("../../src/lib/media/import");
const { getMediaItems } = await import("../../src/lib/media/queries");

function fake(id: string, items: MediaItem[], extra: Partial<MediaConnector> = {}): MediaConnector {
  return {
    id,
    label: id,
    sourceType: items[0]?.sourceType ?? "MEDIA",
    checkConfig: () => null,
    run: async () => ({ items: structuredClone(items), isFallback: false }),
    ...extra,
  };
}

const now = new Date();
const article = (p: Partial<MediaItem>): MediaItem => ({
  platform: "rss:test",
  sourceType: "MEDIA",
  externalId: "url:a1",
  url: "https://media.test/a1",
  title: "Rząd przyjął projekt ustawy o odnawialnych źródłach energii",
  publishedAt: now,
  requireRelevance: true,
  ...p,
});

describe.skipIf(!hasTestDb)("ingestMedia() — zapis, deduplikacja, klasyfikacja, logi", () => {
  beforeEach(async () => {
    await resetDb();
    const energia = await createDomain("energetyka-i-klimat");
    await prisma.domainKeyword.create({ data: { domainId: energia.id, term: "energi" } });
    await createDomain("zdrowie-i-farmacja");
    await prisma.watchPhrase.create({ data: { phrase: "Orlen", domainId: energia.id } });
  });

  it("zapisuje istotne wzmianki, odrzuca nieistotne, łączy duplikaty i tworzy IngestionLog per konektor", async () => {
    const summary = await ingestMedia({
      env: {} as NodeJS.ProcessEnv,
      connectors: [
        fake("rss", [
          article({}),
          article({ externalId: "url:a2", url: "https://media.test/a2", title: "Wynik meczu ligi" }),
          article({ externalId: "url:a3", url: "https://media.test/a3", title: "Orlen podnosi ceny paliw na stacjach" }),
        ]),
        fake("google-news", [
          article({ platform: "google-news", externalId: "gn:1", url: "https://news.google.com/rss/articles/1", requireRelevance: false }),
        ]),
        fake("telegram", [
          { platform: "telegram", sourceType: "SOCIAL", externalId: "telegram:k/1", url: "https://t.me/k/1", title: "Wpis", summary: "o energii i OZE", metrics: { views: 100 }, requireRelevance: false, author: "Kanał" },
        ]),
        fake("composio:x", [], { checkConfig: () => "Brak COMPOSIO_API_KEY" }),
        fake("broken", [], { run: async () => { throw new Error("awaria"); } }),
      ],
    });

    expect(summary.unique).toBe(3);
    expect(summary.itemsNew).toBe(3);
    const items = await prisma.monitoringItem.findMany({ include: { domains: { include: { domain: true } } }, orderBy: { title: "asc" } });
    expect(items.map((i) => i.title)).toEqual([
      "Orlen podnosi ceny paliw na stacjach",
      "Rząd przyjął projekt ustawy o odnawialnych źródłach energii",
      "Wpis",
    ]);
    const orlen = items[0];
    expect(orlen.matchedPhrases).toEqual(["Orlen"]);
    expect(orlen.domains.map((d) => d.domain.slug)).toEqual(["energetyka-i-klimat"]);
    expect(orlen.kind).toBe("ARTYKUL_MEDIALNY");
    // RSS (źródło pierwotne) wygrywa z Google News
    expect(items[1].platform).toBe("rss:test");
    const post = items[2];
    expect(post.source).toBe("SOCIAL");
    expect(post.kind).toBe("WPIS_SOCIAL");
    expect(post.metrics).toEqual({ views: 100 });

    // zdarzenie (alert) tylko dla wzmianki z frazą obserwowaną
    expect(await prisma.itemEvent.count()).toBe(1);

    const logs = await prisma.ingestionLog.findMany({ orderBy: { platform: "asc" } });
    expect(logs.map((l) => [l.platform, l.status])).toEqual([
      ["broken", "error"],
      ["composio:x", "skipped"],
      ["google-news", "success"],
      ["rss", "success"],
      ["telegram", "success"],
    ]);
    expect(logs.find((l) => l.platform === "rss")?.itemsFound).toBe(2);
  });

  it("drugi przebieg aktualizuje (bez duplikatów); wzmianka z Google News nie nadpisuje artykułu z RSS", async () => {
    const connectors = [fake("rss", [article({})])];
    await ingestMedia({ env: {} as NodeJS.ProcessEnv, connectors });
    const second = await ingestMedia({
      env: {} as NodeJS.ProcessEnv,
      connectors: [
        fake("google-news", [
          article({ platform: "google-news", externalId: "gn:9", url: "https://news.google.com/rss/articles/9", requireRelevance: false, matchedPhrases: ["Orlen"] }),
        ]),
      ],
    });
    expect(second.itemsNew).toBe(0);
    expect(second.itemsUpdated).toBe(1);
    const all = await prisma.monitoringItem.findMany();
    expect(all).toHaveLength(1);
    expect(all[0].platform).toBe("rss:test");
    expect(all[0].matchedPhrases).toEqual(["Orlen"]);
  });

  it("import zewnętrzny + zakres klienta (dziedziny LUB frazy klienta)", async () => {
    const client = await prisma.client.create({ data: { name: "Klient", slug: "klient" } });
    const zdrowie = await prisma.domain.findUniqueOrThrow({ where: { slug: "zdrowie-i-farmacja" } });
    await prisma.clientDomain.create({ data: { clientId: client.id, domainId: zdrowie.id } });
    await prisma.watchPhrase.create({ data: { phrase: "Marka X", clientId: client.id } });

    const res = await importMentions(
      [
        { url: "https://www.facebook.com/p/1", text: "Marka X wprowadza nowy produkt", platform: "facebook", externalId: "1" },
        { url: "https://portal.test/nfz", title: "Szpitale i NFZ: nowe zasady", domains: ["zdrowie-i-farmacja"] },
        { url: "https://portal.test/inne", title: "Coś zupełnie innego" },
      ],
      "brand24",
    );
    expect(res).toEqual({ accepted: 3, itemsNew: 3, itemsUpdated: 0 });
    expect(await prisma.ingestionLog.count({ where: { platform: "import:brand24" } })).toBe(1);

    const viewer = { role: "CLIENT" as const, clientId: client.id };
    const seen = await getMediaItems(viewer, { page: 1 });
    expect(seen.items.map((i) => i.url).sort()).toEqual(["https://portal.test/nfz", "https://www.facebook.com/p/1"]);
    const staff = await getMediaItems({ role: "AGENCY", clientId: null }, { page: 1 });
    expect(staff.total).toBe(3);
    const other = await getMediaItems({ role: "CLIENT", clientId: null }, { page: 1 });
    expect(other.total).toBe(0);
  });

  it("nasłuch social: kontekst z SocialWatch, alerty tylko dla pozycji klienta, widoczność klienta, region", async () => {
    const { loadMediaContext } = await import("../../src/lib/media/ingest");
    const client = await prisma.client.create({ data: { name: "Klient S", slug: "klient-s" } });
    const energia = await prisma.domain.findUniqueOrThrow({ where: { slug: "energetyka-i-klimat" } });
    await prisma.socialWatch.createMany({
      data: [
        { type: "institution", value: "Ministerstwo Zdrowia", handles: { x: "@MZ_GOV_PL", foo: "x" }, platforms: ["x", "nieznana"], domainId: energia.id },
        { type: "person", value: "Jan Kowalski", platforms: ["linkedin"], clientId: client.id, maxResults: 5 },
        { type: "hashtag", value: "wstrzymany", platforms: ["x"], active: false },
      ],
    });
    const ctx = await loadMediaContext({} as NodeJS.ProcessEnv);
    expect(ctx.socialWatches?.map((w) => [w.value, w.platforms, w.handles, w.clientName])).toEqual([
      ["Ministerstwo Zdrowia", ["x"], { x: "MZ_GOV_PL" }, null],
      ["Jan Kowalski", ["linkedin"], {}, "Klient S"],
    ]);

    const post = (id: string, phrase: string, alert: boolean) => ({
      platform: "linkedin", sourceType: "SOCIAL" as const, externalId: `linkedin:${id}`, url: `https://www.linkedin.com/posts/${id}`,
      title: `Wpis ${id}`, matchedPhrases: [phrase], requireRelevance: false, alert, region: "pl" as const, publishedAt: now,
    });
    await ingestMedia({
      env: {} as NodeJS.ProcessEnv,
      connectors: [
        fake("apify:linkedin", [post("a", "Ministerstwo Zdrowia", false), post("b", "Jan Kowalski", true)]),
        fake("rss-eu", [article({ platform: "rss:eu", externalId: "url:eu1", url: "https://eu.test/1", region: "eu", lang: "en", requireRelevance: false })]),
      ],
    });
    // Alert tylko dla wpisu z pozycji klienta.
    const events = await prisma.itemEvent.findMany({ include: { item: true } });
    expect(events.map((e) => e.item.externalId)).toEqual(["linkedin:b"]);
    // Klient widzi wpis ze swojej pozycji (bez dziedzin), zespół — wszystko; region domyślnie PL.
    const seen = await getMediaItems({ role: "CLIENT", clientId: client.id }, { page: 1 });
    expect(seen.items.map((i) => i.externalId)).toEqual(["linkedin:b"]);
    const staffPl = await getMediaItems({ role: "AGENCY", clientId: null }, { page: 1, region: "pl" });
    expect(staffPl.total).toBe(2);
    const staffEu = await getMediaItems({ role: "AGENCY", clientId: null }, { page: 1, region: "eu" });
    expect(staffEu.items.map((i) => [i.region, i.lang])).toEqual([["eu", "en"]]);
  });
});
