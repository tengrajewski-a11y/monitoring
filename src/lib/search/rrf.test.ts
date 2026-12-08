import { describe, expect, it } from "vitest";
import { RRF_K, reciprocalRankFusion } from "./rrf";

describe("Reciprocal Rank Fusion", () => {
  it("dokument wysoko na obu listach wygrywa z liderem jednej listy", () => {
    const fts = ["a", "b", "c", "d"];
    const vec = ["e", "b", "a", "f"];
    const fused = reciprocalRankFusion([fts, vec]);
    expect(fused.map((f) => f.id).slice(0, 2)).toEqual(["a", "b"]);
    const a = fused.find((f) => f.id === "a")!;
    expect(a.ranks).toEqual([1, 3]);
    expect(a.score).toBeCloseTo(1 / (RRF_K + 1) + 1 / (RRF_K + 3));
    const e = fused.find((f) => f.id === "e")!;
    expect(e.ranks).toEqual([null, 1]);
  });

  it("puste listy i duplikaty", () => {
    expect(reciprocalRankFusion([[], []])).toEqual([]);
    const fused = reciprocalRankFusion([["x", "x", "y"], []]);
    expect(fused.map((f) => [f.id, f.ranks[0]])).toEqual([
      ["x", 1],
      ["y", 3],
    ]);
  });

  it("wagi i k zmieniają wynik", () => {
    const fused = reciprocalRankFusion([["a"], ["b"]], { weights: [1, 2] });
    expect(fused[0].id).toBe("b");
    const small = reciprocalRankFusion([["a", "b"]], { k: 0 });
    expect(small[0].score).toBe(1);
    expect(small[1].score).toBe(0.5);
  });

  it("remis rozstrzyga lepsza pozycja, potem id (deterministycznie)", () => {
    const fused = reciprocalRankFusion([
      ["b", "a"],
      ["a", "b"],
    ]);
    expect(fused.map((f) => f.id)).toEqual(["a", "b"]);
  });
});
