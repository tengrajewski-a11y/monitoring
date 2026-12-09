import { describe, expect, it } from "vitest";
import { buildMediaWhere, mediaScopeWhere, parseMediaSearchParams, platformWhere, regionWhere } from "./queries";

describe("parametry /media", () => {
  it("parsuje poprawne i pomija niepoprawne wartości", () => {
    const f = parseMediaSearchParams({
      typ: "social",
      platforma: "RSS",
      dziedzina: "energetyka-i-klimat",
      q: "  OZE ",
      fraza: "Orlen",
      od: "2026-12-01",
      do: "2026-12-07",
      strona: "3",
    });
    expect(f).toMatchObject({ source: "SOCIAL", platform: "rss", domainSlug: "energetyka-i-klimat", q: "OZE", phrase: "Orlen", page: 3 });
    expect(f.from?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(f.to?.toISOString()).toBe("2026-12-07T23:59:59.999Z");

    const bad = parseMediaSearchParams({ typ: "SEJM", platforma: "x'; drop", od: "jutro", strona: "-1" });
    expect(bad).toEqual({ source: undefined, region: "pl", platform: undefined, domainSlug: undefined, q: undefined, phrase: undefined, from: undefined, to: undefined, page: 1 });
  });
});

describe("region (Polska domyślnie)", () => {
  it("parsuje region: brak = Polska, ue, wszystkie", () => {
    expect(parseMediaSearchParams({}).region).toBe("pl");
    expect(parseMediaSearchParams({ region: "ue" }).region).toBe("eu");
    expect(parseMediaSearchParams({ region: "wszystkie" }).region).toBe("all");
    expect(parseMediaSearchParams({ region: "mars" }).region).toBe("pl");
  });

  it("Polska obejmuje wzmianki bez regionu; UE tylko region eu; wszystkie bez warunku", () => {
    expect(regionWhere("pl")).toEqual({ OR: [{ region: "pl" }, { region: null }] });
    expect(regionWhere("eu")).toEqual({ region: "eu" });
    expect(regionWhere("all")).toBeNull();
    const where = buildMediaWhere({ page: 1, region: "eu" }, { all: true }, []);
    expect(where.AND).toContainEqual({ region: "eu" });
  });
});

describe("zakres widoczności wzmianek", () => {
  it("zespół: wszystkie wzmianki MEDIA/SOCIAL", () => {
    expect(mediaScopeWhere({ all: true }, [])).toEqual({ source: { in: ["MEDIA", "SOCIAL"] } });
  });

  it("klient: dziedziny klienta LUB jego frazy; filtry nie poszerzają zakresu", () => {
    const scope = { all: false as const, domainIds: ["d1"] };
    expect(mediaScopeWhere(scope, ["Marka X"])).toEqual({
      AND: [
        { source: { in: ["MEDIA", "SOCIAL"] } },
        { OR: [{ domains: { some: { domainId: { in: ["d1"] } } } }, { matchedPhrases: { hasSome: ["Marka X"] } }] },
      ],
    });
    const where = buildMediaWhere({ page: 1, platform: "rss", source: "MEDIA" }, scope, []);
    expect((where.AND as unknown[])[0]).toEqual(mediaScopeWhere(scope, []));
    expect(where.AND).toContainEqual(platformWhere("rss"));
    expect(where.AND).toContainEqual({ source: "MEDIA" });
  });

  it("klient bez dziedzin i fraz nie widzi nic", () => {
    expect(mediaScopeWhere({ all: false, domainIds: [] }, [])).toEqual({
      AND: [{ source: { in: ["MEDIA", "SOCIAL"] } }, { OR: [{ domains: { some: { domainId: { in: [] } } } }] }],
    });
  });
});
