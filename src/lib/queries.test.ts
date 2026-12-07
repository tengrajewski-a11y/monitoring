import { describe, expect, it, vi } from "vitest";

// Testy budowania warunków WHERE nie potrzebują bazy danych.
vi.mock("./db", () => ({ prisma: {} }));

const { buildItemWhere, buildSearchWhere, itemScopeWhere, resolveAccessScope } = await import("./queries");

describe("buildSearchWhere", () => {
  it("zwraca pusty warunek dla pustej frazy", () => {
    expect(buildSearchWhere("")).toEqual({});
    expect(buildSearchWhere("   ")).toEqual({});
  });

  it("dzieli frazę na słowa — każde musi wystąpić w którymś polu", () => {
    const where = buildSearchWhere("  energia   Sejm ");
    expect(where.AND).toHaveLength(2);
    const [first] = where.AND as Array<{ OR: Array<Record<string, unknown>> }>;
    expect(first.OR).toEqual([
      { title: { contains: "energia", mode: "insensitive" } },
      { summary: { contains: "energia", mode: "insensitive" } },
      { institution: { contains: "energia", mode: "insensitive" } },
      { stage: { contains: "energia", mode: "insensitive" } },
    ]);
  });

  it("ogranicza liczbę i długość słów (ochrona przed kosztownymi zapytaniami)", () => {
    const where = buildSearchWhere(`${"x".repeat(500)} ${Array.from({ length: 20 }, (_, i) => `w${i}`).join(" ")}`);
    const and = where.AND as Array<{ OR: Array<{ title: { contains: string } }> }>;
    expect(and).toHaveLength(8);
    expect(and[0].OR[0].title.contains).toHaveLength(100);
  });
});

describe("zakres widoczności (CLIENT)", () => {
  it("personel widzi wszystko bez zapytań do bazy", async () => {
    await expect(resolveAccessScope({ role: "ADMIN", clientId: null })).resolves.toEqual({ all: true });
    await expect(resolveAccessScope({ role: "AGENCY", clientId: null })).resolves.toEqual({ all: true });
  });

  it("klient bez przypisanego klienta nie widzi niczego", async () => {
    await expect(resolveAccessScope({ role: "CLIENT", clientId: null })).resolves.toEqual({
      all: false,
      domainIds: [],
    });
  });

  it("filtry użytkownika są łączone przez AND z zakresem (nie mogą go poszerzyć)", () => {
    const scope = { all: false as const, domainIds: ["d1"] };
    const where = buildItemWhere({ domainSlug: "inna-dziedzina", source: "SEJM", q: "gaz" }, scope);
    const and = where.AND as unknown[];
    expect(and[0]).toEqual(itemScopeWhere(scope));
    expect(and[0]).toEqual({ domains: { some: { domainId: { in: ["d1"] } } } });
    expect(and).toContainEqual({ source: "SEJM" });
    expect(and).toContainEqual({ domains: { some: { domain: { slug: "inna-dziedzina" } } } });
  });

  it("dla personelu warunek zakresu jest pusty", () => {
    expect(itemScopeWhere({ all: true })).toEqual({});
    expect(buildItemWhere({}, { all: true })).toEqual({ AND: [{}] });
  });
});
