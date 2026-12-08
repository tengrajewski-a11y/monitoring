import { describe, expect, it } from "vitest";
import { parseSearchParams } from "./params";
import { isSearchIndexAfterIngestEnabled } from "./after-ingest";

describe("parametry URL wyszukiwarki", () => {
  it("parsuje typy (wielokrotne i po przecinku), źródło, daty i „podobne”", () => {
    const p = parseSearchParams({
      q: "  farmy, wiatrowe ",
      typ: ["projekt", "posiedzenie,ustawa", "zly-typ"],
      zrodlo: "KOMISJE",
      dziedzina: "energetyka",
      od: "2026-01-01",
      do: "2026-01-31",
      podobne: "sitting-transcript:abc_123",
      limit: "500",
    });
    expect(p).toMatchObject({
      q: "farmy, wiatrowe",
      docTypes: ["projekt", "posiedzenie", "ustawa"],
      source: "KOMISJE",
      domainSlug: "energetyka",
      similar: { kind: "sitting-transcript", refId: "abc_123" },
      limit: 100,
    });
    expect(p.from?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(p.to?.toISOString()).toBe("2026-01-31T23:59:59.999Z");
  });

  it("odrzuca niepoprawne wartości zamiast rzucać błąd", () => {
    const p = parseSearchParams({ zrodlo: "DROP TABLE", od: "2026-13-45", do: "jutro", podobne: "item:../../x", limit: "-3" });
    expect(p).toMatchObject({ q: "", docTypes: [], source: undefined, from: undefined, to: undefined, similar: undefined, limit: 30 });
    expect(parseSearchParams({ q: "x".repeat(2000) }).q).toHaveLength(500);
  });

  it("indeksowanie po imporcie domyślnie włączone", () => {
    expect(isSearchIndexAfterIngestEnabled({})).toBe(true);
    expect(isSearchIndexAfterIngestEnabled({ SEARCH_INDEX_AFTER_INGEST: "0" })).toBe(false);
    expect(isSearchIndexAfterIngestEnabled({ SEARCH_INDEX_AFTER_INGEST: "off" })).toBe(false);
  });
});
