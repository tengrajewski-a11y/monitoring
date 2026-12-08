import { describe, expect, it } from "vitest";
import { itemDocType, itemToDocument } from "./adapters/items";
import { classifyDomains, sittingToDocument, transcriptToDocument } from "./adapters/sittings";
import { createFakeProvider, fakeEmbed } from "./embeddings/fake";
import { toVectorLiteral } from "./embeddings";
import { documentHash } from "./indexer";

describe("adaptery indeksu", () => {
  it("mapuje rodzaj pozycji i źródło na typ dokumentu (w tym media/social)", () => {
    expect(itemDocType("USTAWA", "SEJM")).toBe("ustawa");
    expect(itemDocType("DYREKTYWA_UE", "EUR_LEX")).toBe("ue");
    expect(itemDocType("ARTYKUL_MEDIALNY", "MEDIA")).toBe("artykul");
    expect(itemDocType("ARTYKUL_MEDIALNY", "SOCIAL")).toBe("post");
    expect(itemDocType("INNE", "SOCIAL")).toBe("post");
    expect(itemDocType("INNE", "RCL")).toBe("inne");
  });

  it("pozycja → dokument z linkiem w aplikacji, dziedzinami i przebiegiem", () => {
    const doc = itemToDocument({
      id: "it1",
      source: "SEJM",
      kind: "PROJEKT",
      status: "W_TOKU",
      title: "Projekt ustawy o OZE",
      summary: "<p>Opis</p>",
      stage: "I czytanie",
      institution: "Sejm",
      url: "https://sejm.gov.pl/x",
      documentDate: new Date("2026-11-01"),
      publishedAt: null,
      createdAt: new Date("2026-11-02"),
      domains: [{ domainId: "d2" }, { domainId: "d1" }],
      events: [{ label: "Skierowano do komisji", date: new Date("2026-11-03") }],
    });
    expect(doc).toMatchObject({
      kind: "item",
      refId: "it1",
      docType: "projekt",
      url: "/monitoring/it1",
      domainIds: ["d1", "d2"],
      visibility: "domain",
      meta: { externalUrl: "https://sejm.gov.pl/x" },
    });
    expect(doc.text).toContain("Opis");
    expect(doc.text).toContain("Etap: I czytanie");
    expect(doc.text).not.toContain("Status:");
    expect(doc.keywords).toBe("Projekt W toku Sejm RP Sejm");
    expect(doc.text).toContain("- 2026-11-03: Skierowano do komisji");
  });

  it("posiedzenia: porządek publiczny, transkrypcja tylko dla zespołu, dziedziny ze słów kluczowych", () => {
    const keywords = [
      { domainId: "energia", terms: ["energi", "oze"] },
      { domainId: "zdrowie", terms: ["lek"] },
    ];
    expect(classifyDomains("Rozpatrzenie projektu o ENERGII", keywords)).toEqual(["energia"]);
    const row = {
      id: "s1",
      number: 7,
      date: new Date("2026-10-10"),
      agenda: "<div>Informacja o rynku energii</div>",
      transcript: "Poufna dyskusja o lekach",
      remoteUrl: null,
      committee: { code: "ESK", name: "Komisja Energii" },
    };
    const agenda = sittingToDocument(row, keywords);
    expect(agenda).toMatchObject({ visibility: "public", docType: "posiedzenie", url: "/komisje/ESK#posiedzenie-7" });
    expect(agenda.text).not.toContain("Poufna");
    const transcript = transcriptToDocument(row, keywords);
    expect(transcript).toMatchObject({ kind: "sitting-transcript", visibility: "staff", docType: "transkrypcja" });
    expect(transcript.domainIds).toEqual(["energia", "zdrowie"]);
  });

  it("hash dokumentu zmienia się przy zmianie treści/dziedzin, nie przy kolejności dziedzin", () => {
    const base = {
      kind: "x",
      refId: "1",
      docType: "inne" as const,
      title: "T",
      text: "abc",
      url: "/x",
      domainIds: ["a", "b"],
    };
    expect(documentHash(base)).toBe(documentHash({ ...base, domainIds: ["b", "a"] }));
    expect(documentHash(base)).not.toBe(documentHash({ ...base, text: "abd" }));
    expect(documentHash(base)).not.toBe(documentHash({ ...base, domainIds: ["a"] }));
    expect(documentHash(base)).not.toBe(documentHash({ ...base, visibility: "staff" }));
  });
});

describe("osadzenia testowe i serializacja wektorów", () => {
  it("fake provider jest deterministyczny i semantycznie „sensowny”", async () => {
    const p = createFakeProvider(64);
    const [a, b, c] = await p.embedDocuments(["morskie farmy wiatrowe", "farm wiatrowych na morzu", "refundacja leków"]);
    const dot = (x: number[], y: number[]) => x.reduce((s, v, i) => s + v * y[i], 0);
    expect(a).toHaveLength(64);
    expect(dot(a, a)).toBeCloseTo(1);
    expect(dot(a, b)).toBeGreaterThan(dot(a, c));
    expect(fakeEmbed("x y", 64)).toEqual(fakeEmbed("x y", 64));
  });

  it("literał pgvector", () => {
    expect(toVectorLiteral([0.5, -0.25, 0, 1e-9, NaN])).toBe("[0.5,-0.25,0,0,0]");
  });
});
