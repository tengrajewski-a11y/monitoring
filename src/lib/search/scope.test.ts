import { describe, expect, it } from "vitest";
import { chunkVisible, scopeSql } from "./scope";
import { filtersSql } from "./search";

describe("zakres widoczności w indeksie (CLIENT)", () => {
  const client = { all: false as const, domainIds: ["energia"] };
  const empty = { all: false as const, domainIds: [] };
  const staff = { all: true as const };

  it("klient widzi dokumenty swoich dziedzin i publiczne, nigdy staff", () => {
    expect(chunkVisible({ visibility: "domain", domainIds: ["energia", "zdrowie"] }, client)).toBe(true);
    expect(chunkVisible({ visibility: "domain", domainIds: ["zdrowie"] }, client)).toBe(false);
    expect(chunkVisible({ visibility: "domain", domainIds: [] }, client)).toBe(false);
    expect(chunkVisible({ visibility: "public", domainIds: [] }, client)).toBe(true);
    expect(chunkVisible({ visibility: "staff", domainIds: ["energia"] }, client)).toBe(false);
    expect(chunkVisible({ visibility: "cokolwiek", domainIds: ["energia"] }, client)).toBe(false);
  });

  it("klient bez dziedzin widzi tylko publiczne; zespół wszystko", () => {
    expect(chunkVisible({ visibility: "domain", domainIds: ["energia"] }, empty)).toBe(false);
    expect(chunkVisible({ visibility: "public", domainIds: [] }, empty)).toBe(true);
    expect(chunkVisible({ visibility: "staff", domainIds: [] }, staff)).toBe(true);
  });

  it("SQL zakresu parametryzuje dziedziny (bez sklejania tekstu)", () => {
    const sql = scopeSql(client);
    expect(sql.text).toContain(`c."domainIds" && $1::text[]`);
    expect(sql.sql).not.toContain("staff");
    expect(sql.values).toEqual([["energia"]]);
    expect(scopeSql(empty).sql).toBe("c.visibility = 'public'");
    expect(scopeSql(staff).sql).toBe("TRUE");
  });

  it("filtry użytkownika są łączone przez AND i parametryzowane", () => {
    const sql = filtersSql({ docTypes: ["ustawa"], domainIds: ["zdrowie"], from: new Date("2026-01-01") });
    expect(sql.text).toBe(`c."docType" = ANY($1::text[]) AND c."domainIds" && $2::text[] AND c.date >= $3`);
    expect(sql.values).toEqual([["ustawa"], ["zdrowie"], new Date("2026-01-01")]);
    expect(filtersSql({}).sql).toBe("TRUE");
  });
});
