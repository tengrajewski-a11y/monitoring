import { describe, expect, it } from "vitest";
import { highlightSegments, makeSnippet } from "./highlight";

const render = (segments: { text: string; hit: boolean }[]) =>
  segments.map((s) => (s.hit ? `[${s.text}]` : s.text)).join("");

describe("snippety i podświetlenia", () => {
  it("podświetla odmiany słów niezależnie od wielkości liter i diakrytyków", () => {
    expect(render(highlightSegments("Ustawa o Energii i energetyce, ŁÓDŹ", ["energ", "lodz"]))).toBe(
      "Ustawa o [Energii] i [energetyce], [ŁÓDŹ]",
    );
  });

  it("krótkie rdzenie nie podświetlają innych słów", () => {
    expect(render(highlightSegments("leki, leków i lekarz", ["lek"]))).toBe("[leki], [leków] i lekarz");
  });

  it("wycina okno wokół trafień z wielokropkami", () => {
    const text = `${"wstęp ".repeat(100)}tu jest refundacja leków ${"koniec ".repeat(100)}`;
    const snippet = makeSnippet(text, ["refundacj"], 120);
    const out = render(snippet);
    expect(out.startsWith("… ")).toBe(true);
    expect(out.endsWith(" …")).toBe(true);
    expect(out).toContain("[refundacja]");
    expect(out.length).toBeLessThanOrEqual(130);
  });

  it("bez trafień zwraca początek tekstu; segmenty są czystym tekstem (bez HTML)", () => {
    const snippet = makeSnippet("<b>x</b> " + "abc ".repeat(200), ["zzz"], 50);
    expect(snippet[0].text.startsWith("<b>x</b>")).toBe(true);
    expect(snippet.every((s) => !s.hit)).toBe(true);
  });
});
