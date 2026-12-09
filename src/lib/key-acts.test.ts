import { describe, expect, it } from "vitest";
import { isKeyActNoise, pickKeyActs } from "./key-acts";

const d = (day: number) => new Date(Date.UTC(2026, 11, day));

describe("pickKeyActs", () => {
  it("sortuje wg daty etapu, jedna pozycja na akt", () => {
    const out = pickKeyActs([
      { itemId: "a", kind: "PROJEKT", title: "Projekt ustawy A", date: d(1), label: "I czytanie" },
      { itemId: "b", kind: "USTAWA", title: "Ustawa B", date: d(3), label: "Ogłoszono" },
      { itemId: "a", kind: "PROJEKT", title: "Projekt ustawy A", date: d(4), label: "III czytanie" },
    ]);
    expect(out.map((c) => [c.itemId, c.label])).toEqual([
      ["a", "III czytanie"],
      ["b", "Ogłoszono"],
    ]);
  });

  it("ogranicza liczbę rozporządzeń i pomija obwieszczenia", () => {
    const regs = Array.from({ length: 5 }, (_, i) => ({
      itemId: `r${i}`,
      kind: "ROZPORZADZENIE",
      title: `Rozporządzenie ${i}`,
      date: d(10 + i),
      label: "Ogłoszono",
    }));
    const out = pickKeyActs(
      [...regs, { itemId: "o", kind: "USTAWA", title: "Obwieszczenie Marszałka Sejmu", date: d(20), label: "x" }],
      { limit: 8, maxRegulations: 2 },
    );
    expect(out).toHaveLength(2);
    expect(out.every((c) => c.kind === "ROZPORZADZENIE")).toBe(true);
    expect(isKeyActNoise("Komunikat w sprawie")).toBe(true);
    expect(isKeyActNoise("Rządowy projekt ustawy")).toBe(false);
  });

  it("respektuje limit", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ itemId: `p${i}`, kind: "PROJEKT", title: `P${i}`, date: d(i + 1), label: "" }));
    expect(pickKeyActs(many, { limit: 8 })).toHaveLength(8);
  });
});

describe("pickKeyActs — priorytet rodzaju", () => {
  it("w tym samym dniu projekt przed rozporządzeniem", () => {
    const out = pickKeyActs([
      { itemId: "r", kind: "ROZPORZADZENIE", title: "Rozporządzenie", date: new Date(Date.UTC(2026, 11, 4, 15)), label: "" },
      { itemId: "p", kind: "PROJEKT", title: "Projekt", date: new Date(Date.UTC(2026, 11, 4, 9)), label: "" },
    ]);
    expect(out.map((c) => c.itemId)).toEqual(["p", "r"]);
  });
});
