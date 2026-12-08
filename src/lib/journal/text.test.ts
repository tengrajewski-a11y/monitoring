import { describe, expect, it } from "vitest";
import {
  deriveTitle,
  excerpt,
  extractUrls,
  normalizeUrl,
  parseInline,
  parseLinks,
  parseMarkdownLite,
  parseTags,
  parseWarsawDate,
  parseWarsawDateTime,
  toWarsawDateInput,
  toWarsawInput,
} from "./text";

describe("dziennik — tekst wklejony z komunikatora", () => {
  it("tytuł z pierwszej linii, bez znacznika czasu i nadawcy WhatsApp", () => {
    expect(deriveTitle("[12:03, 8.12.2026] Jan Kowalski: Spotkanie z wiceministrem cyfryzacji\nszczegóły…")).toBe(
      "Spotkanie z wiceministrem cyfryzacji",
    );
    expect(deriveTitle("\n\n  Uwaga: protest rolników pod KPRM  ")).toBe("Uwaga: protest rolników pod KPRM");
    expect(deriveTitle("https://example.com/x\nRelacja z komisji")).toBe("Relacja z komisji");
    expect(deriveTitle("")).toBe("");
    const long = deriveTitle(`${"słowo ".repeat(40)}koniec`);
    expect(long.length).toBeLessThanOrEqual(121);
    expect(long.endsWith("…")).toBe(true);
  });

  it("linki: tylko http/https, bez duplikatów i danych logowania", () => {
    expect(normalizeUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeUrl("https://user:pass@example.com")).toBeNull();
    expect(normalizeUrl("ftp://example.com")).toBeNull();
    expect(extractUrls("Zobacz https://gov.pl/a. Oraz (https://x.pl/b), https://gov.pl/a")).toEqual([
      "https://gov.pl/a",
      "https://x.pl/b",
    ]);
    expect(parseLinks("https://a.pl\nnie-link\nhttps://a.pl", "treść https://b.pl")).toEqual([
      "https://a.pl/",
      "https://b.pl/",
    ]);
  });

  it("tagi: z listy i #hashtagów, znormalizowane", () => {
    expect(parseTags("AI Act, #Energetyka; x", "Spotkanie #wiatraki i #AI-Act")).toEqual([
      "ai-act",
      "energetyka",
      "wiatraki",
    ]);
  });
});

describe("dziennik — daty w czasie polskim", () => {
  it("datetime-local (zima i lato) ↔ UTC", () => {
    expect(parseWarsawDateTime("2026-12-08T14:30")?.toISOString()).toBe("2026-12-08T13:30:00.000Z");
    expect(parseWarsawDateTime("2026-07-01T14:30")?.toISOString()).toBe("2026-07-01T12:30:00.000Z");
    expect(parseWarsawDateTime("2026-02-31T10:00")).toBeNull();
    expect(parseWarsawDateTime("jutro")).toBeNull();
    expect(toWarsawInput(new Date("2026-12-08T13:30:00Z"))).toBe("2026-12-08T14:30");
    expect(toWarsawInput(new Date("2026-07-01T22:15:00Z"))).toBe("2026-07-02T00:15");
  });

  it("sama data — początek dnia w Polsce", () => {
    expect(parseWarsawDate("2027-01-01")?.toISOString()).toBe("2026-12-31T23:00:00.000Z");
    expect(toWarsawDateInput(new Date("2026-12-31T23:00:00Z"))).toBe("2027-01-01");
    expect(parseWarsawDate("2027-01-01T10:00")).toBeNull();
  });
});

describe("markdown-lite", () => {
  it("akapity, listy, nagłówki", () => {
    const blocks = parseMarkdownLite("## Ustalenia\nPierwsza linia\ndruga linia\n\n- punkt 1\n- **ważne**\n\nKoniec");
    expect(blocks.map((b) => b.type)).toEqual(["h", "p", "ul", "p"]);
    expect(blocks[1]).toMatchObject({ type: "p", lines: [[{ text: "Pierwsza linia" }], [{ text: "druga linia" }]] });
    expect(blocks[2]).toMatchObject({ type: "ul", items: [[{ text: "punkt 1" }], [{ type: "bold", text: "ważne" }]] });
  });

  it("inline: pogrubienie, kursywa i bezpieczne linki (bez HTML)", () => {
    expect(parseInline("a **b** *c* https://x.pl/d. <script>")).toEqual([
      { type: "text", text: "a " },
      { type: "bold", text: "b" },
      { type: "text", text: " " },
      { type: "italic", text: "c" },
      { type: "text", text: " " },
      { type: "link", text: "https://x.pl/d", href: "https://x.pl/d" },
      { type: "text", text: ". <script>" },
    ]);
  });

  it("podgląd bez znaczników", () => {
    expect(excerpt("**Ważne:** spotkanie\n- punkt", 100)).toBe("Ważne: spotkanie punkt");
  });
});
