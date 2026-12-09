import { describe, expect, it, vi } from "vitest";
import {
  domainQueryFilters,
  parseDomainCookie,
  resolveDomainSelection,
  serializeDomainCookie,
} from "./domain-filter";
import { committeeCodesForDomains, committeeDomains } from "./committee-domains";

vi.mock("./db", () => ({ prisma: {} }));
const { buildItemWhere, domainFilterWhere, itemScopeWhere } = await import("./queries");

const VISIBLE = ["energetyka-i-klimat", "zdrowie-i-farmacja", "technologie", "tyton"];

describe("parseDomainCookie", () => {
  it("odrzuca śmieci, duplikaty i niepoprawne slugi", () => {
    expect(parseDomainCookie(undefined)).toEqual([]);
    expect(parseDomainCookie("")).toEqual([]);
    expect(parseDomainCookie("technologie,TYTON,technologie,<script>,a b,%zz")).toEqual(["technologie", "tyton"]);
  });

  it("dekoduje wartość zakodowaną w URL i ogranicza długość listy", () => {
    expect(parseDomainCookie("energetyka-i-klimat%2Ctyton")).toEqual(["energetyka-i-klimat", "tyton"]);
    expect(parseDomainCookie(Array.from({ length: 40 }, (_, i) => `d${i}`).join(","))).toHaveLength(24);
  });

  it("serializacja jest idempotentna", () => {
    expect(serializeDomainCookie(["tyton", "tyton", "X"])).toBe("tyton,x");
  });
});

describe("resolveDomainSelection", () => {
  it("brak URL i ciasteczka — bez zawężenia", () => {
    expect(resolveDomainSelection(undefined, [], VISIBLE)).toEqual({ source: "none", globalSlugs: [], applied: [] });
  });

  it("ciasteczko przecinane z dziedzinami widocznymi (klient nie poszerzy zakresu)", () => {
    const r = resolveDomainSelection(undefined, ["technologie", "handel-i-e-commerce"], VISIBLE);
    expect(r).toEqual({ source: "global", globalSlugs: ["technologie"], applied: ["technologie"] });
    expect(domainQueryFilters(r)).toEqual({ domainSlugs: ["technologie"] });
  });

  it("parametr URL ma pierwszeństwo przed ciasteczkiem", () => {
    const r = resolveDomainSelection("tyton", ["technologie"], VISIBLE);
    expect(r.source).toBe("url");
    expect(r.applied).toEqual(["tyton"]);
    expect(r.globalSlugs).toEqual(["technologie"]);
    expect(domainQueryFilters(r)).toEqual({ domainSlug: "tyton" });
  });

  it("wszystkie dziedziny zaznaczone = brak filtra", () => {
    expect(resolveDomainSelection(undefined, VISIBLE, VISIBLE).source).toBe("none");
  });
});

describe("domainFilterWhere / buildItemWhere", () => {
  it("lista slugów → warunek `in`, łączony AND z zakresem klienta", () => {
    const scope = { all: false as const, domainIds: ["d1"] };
    const where = buildItemWhere({ domainSlugs: ["technologie", "tyton"] }, scope);
    const and = where.AND as unknown[];
    expect(and[0]).toEqual(itemScopeWhere(scope));
    expect(and).toContainEqual({ domains: { some: { domain: { slug: { in: ["technologie", "tyton"] } } } } });
  });

  it("slug z URL wygrywa z listą; pusta lista = brak warunku", () => {
    expect(domainFilterWhere({ domainSlug: "tyton", domainSlugs: ["technologie"] })).toEqual({
      domains: { some: { domain: { slug: "tyton" } } },
    });
    expect(domainFilterWhere({ domainSlugs: [] })).toBeNull();
  });
});

describe("committee-domains", () => {
  it("przypisuje komisje do branż", () => {
    expect(committeeDomains("cnt")).toContain("technologie");
    expect(committeeCodesForDomains(["zdrowie-i-farmacja"])).toContain("ZDR");
    expect(committeeCodesForDomains([])).toEqual([]);
  });
});
