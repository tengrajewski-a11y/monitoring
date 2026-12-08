/**
 * Reciprocal Rank Fusion (Cormack i in., 2009): score(d) = Σ w_i / (k + rank_i(d)).
 * Łączy rankingi o nieporównywalnych skalach (ts_rank vs odległość wektorowa)
 * bez kalibracji — liczy się tylko pozycja na liście.
 */

export const RRF_K = 60;

export type FusedResult<T extends string> = {
  id: T;
  score: number;
  /** Pozycja (1-based) na każdej z list wejściowych; null, gdy id nie wystąpiło. */
  ranks: (number | null)[];
};

export function reciprocalRankFusion<T extends string>(
  lists: readonly (readonly T[])[],
  options: { k?: number; weights?: readonly number[] } = {},
): FusedResult<T>[] {
  const k = options.k ?? RRF_K;
  const byId = new Map<T, FusedResult<T>>();

  lists.forEach((list, li) => {
    const weight = options.weights?.[li] ?? 1;
    const seen = new Set<T>();
    list.forEach((id, index) => {
      if (seen.has(id)) return; // duplikat na tej samej liście — liczy się pierwsze wystąpienie
      seen.add(id);
      let entry = byId.get(id);
      if (!entry) {
        entry = { id, score: 0, ranks: lists.map(() => null) };
        byId.set(id, entry);
      }
      entry.ranks[li] = index + 1;
      entry.score += weight / (k + index + 1);
    });
  });

  return [...byId.values()].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    // Remis: lepsza najlepsza pozycja wygrywa, potem stabilnie po id.
    const bestA = Math.min(...a.ranks.map((r) => r ?? Infinity));
    const bestB = Math.min(...b.ranks.map((r) => r ?? Infinity));
    if (bestA !== bestB) return bestA - bestB;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}
