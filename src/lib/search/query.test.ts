import { describe, expect, it } from "vitest";
import { MAX_QUERY_TERMS, highlightStems, parseQuery, termExpr, toTsQuery } from "./query";

describe("budowa zapytania tsquery", () => {
  it("słowa → rdzenie z prefiksem, bez stopwords i diakrytyków", () => {
    const q = parseQuery("Prawo energetyczne w Polsce");
    expect(q.terms).toEqual(["praw", "energetyczn", "polsc"]);
    expect(toTsQuery(q)).toBe("(praw:* & energetyczn:* & polsc:*)");
    expect(toTsQuery(q, "or")).toBe("(praw:* | energetyczn:* | polsc:*)");
  });

  it("frazy w cudzysłowach (także polskich) i wykluczenia", () => {
    const q = parseQuery('„morskie farmy” wiatrowe -lądowe');
    expect(q.phrases).toEqual([["morsk", "farm"]]);
    expect(q.terms).toEqual(["wiatrow"]);
    expect(q.excluded).toEqual(["ladow"]);
    expect(toTsQuery(q)).toBe("(wiatrow:* & (morsk:* <-> farm:*)) & !ladow:*");
  });

  it("krótkie rdzenie rozwijane do form fleksyjnych zamiast prefiksu", () => {
    expect(termExpr("lek")).toContain("lek | leka");
    expect(termExpr("lek")).not.toContain(":*");
    expect(toTsQuery(parseQuery("leków"))).toBe(termExpr("lek"));
  });

  it("odporne na wstrzyknięcie składni tsquery i znaki specjalne", () => {
    const q = parseQuery("energia & !(x) | 'abc':* <-> ąę\\");
    const tsq = toTsQuery(q)!;
    // Poza operatorami budowanymi przez nas — tylko [a-z0-9].
    expect(tsq.replace(/:\*|[()&|!<>\- ]/g, "")).toMatch(/^[a-z0-9]+$/);
    expect(q.terms).toContain("energ");
  });

  it("same wykluczenia / stopwords / pusty tekst → brak zapytania", () => {
    expect(toTsQuery(parseQuery(""))).toBeNull();
    expect(toTsQuery(parseQuery("i w na"))).toBeNull();
    expect(toTsQuery(parseQuery("-energia"))).toBeNull();
  });

  it("ogranicza liczbę słów i deduplikuje", () => {
    const many = Array.from({ length: 40 }, (_, i) => `słowo${i}`).join(" ");
    expect(parseQuery(many).terms.length).toBe(MAX_QUERY_TERMS);
    expect(parseQuery("energia energii energię").terms).toEqual(["energ"]);
  });

  it("highlightStems łączy słowa i frazy", () => {
    expect(highlightStems(parseQuery('"ustawa budżetowa" deficyt'))).toEqual(["deficyt", "ustaw", "budzetow"]);
  });
});
