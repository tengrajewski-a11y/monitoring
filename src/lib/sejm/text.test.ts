import { describe, expect, it } from "vitest";
import { buildTsQuery, foldPolish, htmlToText, makeSnippet, parseSearchQuery, stemPolish } from "./text";

describe("htmlToText", () => {
  it("rozdziela akapity, zachowuje <br>, scala twarde łamanie wierszy i dekoduje encje", () => {
    const html = "<p>Pierwszy\nakapit &amp; ciąg\n dalszy</p><p>Drugi<br>wiersz</p><script>x()</script>";
    expect(htmlToText(html)).toBe("Pierwszy akapit & ciąg dalszy\n\nDrugi\nwiersz");
  });

  it("obsługuje niezamknięte <p> (zapisy komisji) i &nbsp;", () => {
    expect(htmlToText("<section><p>A&nbsp;b<p>C<p>&nbsp;</section>")).toBe("A b\n\nC");
  });

  it("pusty HTML → pusty tekst", () => {
    expect(htmlToText("")).toBe("");
  });
});

describe("foldPolish / zapytania", () => {
  it("usuwa polskie znaki i zachowuje długość", () => {
    const s = "Żółć Łódź – Ęą";
    expect(foldPolish(s)).toBe("zolc lodz – ea");
    expect(foldPolish(s)).toHaveLength(s.length);
  });

  it("parsuje frazy w cudzysłowie (także polskim) i słowa", () => {
    const q = parseSearchQuery('"Elektrownia jądrowa" Konin „Ostrołęka C” ustawa ustawa');
    expect(q.phrases).toEqual([["elektrownia", "jadrowa"], ["ostroleka", "c"]]);
    expect(q.terms).toEqual(["konin", "ustawa"]);
  });

  it("buduje bezpieczne tsquery z odmianą (obcięta końcówka + prefiks)", () => {
    expect(stemPolish("jadrowa")).toBe("jadrow");
    expect(stemPolish("konin")).toBe("koni");
    expect(stemPolish("2026")).toBe("2026");
    expect(buildTsQuery(parseSearchQuery('"elektrownia jądrowa" PSL'))).toBe("(elektrown:* <-> jadrow:*) & psl");
    // znaki specjalne tsquery nie przechodzą
    expect(buildTsQuery(parseSearchQuery("a&b | !c:* (d)"))).toBe("a & b & c & d");
    expect(buildTsQuery(parseSearchQuery("  !!! "))).toBeNull();
  });

  it("wycinek pokazuje okolice trafienia (bez ogonków, z odmianą)", () => {
    const text = `${"wstęp ".repeat(100)}budowa elektrowni jądrowej w Polsce ${"koniec ".repeat(100)}`;
    const snip = makeSnippet(text, parseSearchQuery("elektrownia jadrowa"), 30);
    expect(snip).toContain("elektrowni jądrowej");
    expect(snip.startsWith("… ")).toBe(true);
    expect(snip.endsWith(" …")).toBe(true);
  });

  it("wycinek bez trafienia = początek tekstu", () => {
    expect(makeSnippet("krótki tekst", parseSearchQuery("brak"))).toBe("krótki tekst");
  });
});
