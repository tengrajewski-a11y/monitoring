import { describe, expect, it } from "vitest";
import { chunkText } from "./chunking";

const sentence = (i: number) => `Zdanie numer ${i} opisuje przebieg posiedzenia komisji sejmowej.`;

describe("chunkText", () => {
  it("krótki tekst = jeden fragment, pusty = brak fragmentów", () => {
    expect(chunkText("  Krótki tekst.  ")).toEqual(["Krótki tekst."]);
    expect(chunkText("   ")).toEqual([]);
  });

  it("długi tekst dzieli z zakładką, na granicach zdań, bez gubienia treści", () => {
    const text = Array.from({ length: 80 }, (_, i) => sentence(i)).join(" ");
    const chunks = chunkText(text, { size: 600, overlap: 120 });

    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(600);
      // Fragment nie kończy się w pół słowa.
      expect(text.includes(c)).toBe(true);
    }
    // Każde zdanie trafiło do co najmniej jednego fragmentu.
    for (let i = 0; i < 80; i++) expect(chunks.some((c) => c.includes(sentence(i)))).toBe(true);
    // Zakładka: początek fragmentu n+1 występuje w końcówce fragmentu n.
    for (let i = 0; i + 1 < chunks.length; i++) {
      const head = chunks[i + 1].slice(0, 30);
      expect(chunks[i]).toContain(head);
    }
    // Pozostałe fragmenty kończą się kropką (granica zdania).
    for (const c of chunks.slice(0, -1)) expect(c.endsWith(".")).toBe(true);
  });

  it("preferuje granice akapitów", () => {
    const para = (p: number) => Array.from({ length: 6 }, (_, i) => sentence(p * 10 + i)).join(" ");
    const text = [para(1), para(2), para(3)].join("\n\n");
    const chunks = chunkText(text, { size: 500, overlap: 0 });
    expect(chunks[0]).toBe(para(1));
  });

  it("radzi sobie z tekstem bez spacji (nie zapętla się)", () => {
    const chunks = chunkText("x".repeat(5000), { size: 1000, overlap: 200 });
    expect(chunks.length).toBeGreaterThanOrEqual(5);
    expect(chunks.join("").length).toBeGreaterThanOrEqual(5000);
  });
});
