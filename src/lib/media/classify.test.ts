import { describe, expect, it } from "vitest";
import { classifyMediaItem, classifyMediaTitleAndLead, keywordRegex, matchPhrases, phraseRegex } from "./classify";
import type { MediaItem } from "../types";

const domains = [
  { slug: "energia", keywords: ["energi", "OZE", "ETS", "energy"] },
  { slug: "zdrowie", keywords: ["zdrowi", "lek", "szpital", "NFZ"] },
];
const phrases = [
  { phrase: "Ministerstwo Zdrowia", domainSlug: "zdrowie" },
  { phrase: "Orlen", domainSlug: "energia" },
  { phrase: "AI Act", domainSlug: null },
];

function item(p: Partial<MediaItem>): MediaItem {
  return { platform: "rss:x", sourceType: "MEDIA", externalId: "1", url: "https://a.pl", title: "", ...p };
}

describe("dopasowanie słów kluczowych", () => {
  it("rdzenie na początku słowa; akronimy dokładnie (z odmianą przez myślnik)", () => {
    expect(keywordRegex("energi").test("Ceny energii rosną")).toBe(true);
    expect(keywordRegex("energi").test("synergia")).toBe(false);
    expect(keywordRegex("ETS").test("system ETS2? nie")).toBe(false);
    expect(keywordRegex("ETS").test("reforma ETS w UE")).toBe(true);
    expect(keywordRegex("NFZ").test("dyrektor NFZ-u")).toBe(true);
    expect(keywordRegex("NFZ").test("nfz")).toBe(false);
  });

  it("fałszywi przyjaciele: 'lek' nie trafia w 'lekcja' ani 'lekki'", () => {
    expect(keywordRegex("lek").test("Nowe leki refundowane")).toBe(true);
    expect(keywordRegex("lek").test("lekcja historii")).toBe(false);
    expect(keywordRegex("lek").test("lekki spadek")).toBe(false);
  });

  it("frazy z polską odmianą", () => {
    expect(phraseRegex("Ministerstwo Zdrowia").test("Rzecznik Ministerstwa Zdrowia powiedział")).toBe(true);
    expect(matchPhrases("Wytyczne do AI Act opublikowane; Orlenu dotyczy", phrases)).toEqual(["Orlen", "AI Act"]);
    expect(matchPhrases("Rozwój aplikacji", phrases)).toEqual([]);
  });

  it("dziedzina wymaga słowa w tytule albo ≥2 różnych słów w treści", () => {
    expect(classifyMediaTitleAndLead("Nowe aukcje OZE", "", domains)).toEqual(["energia"]);
    expect(classifyMediaTitleAndLead("Autobus wpadł do rowu", "Dwie osoby trafiły do szpitala.", domains)).toEqual([]);
    expect(classifyMediaTitleAndLead("Raport", "Szpital i NFZ podpisały umowę.", domains)).toEqual(["zdrowie"]);
  });
});

describe("classifyMediaItem", () => {
  const ctx = { domains, phrases };

  it("kanał ogólny: odrzuca nieistotne, przyjmuje po słowie kluczowym lub frazie", () => {
    expect(classifyMediaItem(item({ title: "Wynik meczu", requireRelevance: true }), ctx).relevant).toBe(false);
    const hit = classifyMediaItem(item({ title: "Orlen ogłasza inwestycję", requireRelevance: true }), ctx);
    expect(hit.relevant).toBe(true);
    expect(hit.item.matchedPhrases).toEqual(["Orlen"]);
    expect(hit.item.domainSlugs).toEqual(["energia"]);
  });

  it("źródło tematyczne: zawsze istotne; zachowuje dziedziny z góry, odrzuca nieznane slugi", () => {
    const r = classifyMediaItem(
      item({ title: "Komunikat", domainSlugs: ["zdrowie", "nieistniejaca"], matchedPhrases: ["AI Act"], requireRelevance: false }),
      ctx,
    );
    expect(r.relevant).toBe(true);
    expect(r.item.domainSlugs).toEqual(["zdrowie"]);
    expect(r.item.matchedPhrases).toEqual(["AI Act"]);
  });

  it("media UE: angielskie terminy dziedzin", () => {
    const r = classifyMediaItem(item({ title: "EU energy ministers agree on gas storage", requireRelevance: true }), ctx);
    expect(r.item.domainSlugs).toEqual(["energia"]);
  });
});
