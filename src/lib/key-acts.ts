/**
 * „Kluczowe akty prawne” na pulpicie — reguły wyboru (część czysta, bez I/O).
 *
 * Kandydaci: ustawy, projekty i rozporządzenia (bez obwieszczeń, M.P., aktów
 * UE), otagowane co najmniej jedną dziedziną (= dotyczą branż klientów),
 * z ruchem w procesie w ostatnich `KEY_ACTS_WINDOW_DAYS` dniach (etap, status,
 * historia ze źródła — bez samego „dodano do monitoringu”). Kolejność: dzień
 * ostatniego etapu malejąco, w tym samym dniu projekty i ustawy przed
 * rozporządzeniami; jedna pozycja na akt; rozporządzeń najwyżej
 * `maxRegulations`, żeby seria rozporządzeń wykonawczych nie wyparła ustaw.
 * Gdy ruchu jest mało, listę uzupełniają projekty w toku.
 */

export const KEY_ACT_KINDS = ["USTAWA", "PROJEKT", "ROZPORZADZENIE"] as const;
export const KEY_ACTS_WINDOW_DAYS = 45;
/** Typy zdarzeń oznaczające ruch w procesie (null = historia ze źródła, starsze wiersze). */
export const KEY_ACT_EVENT_TYPES = ["stage", "status", "source"] as const;

/** Tytuły, które nie są aktami „do śledzenia” (komunikaty, teksty jednolite). */
const NOISE_TITLE = /^(obwieszczenie|komunikat|sprostowanie|informacja)\b/i;

export function isKeyActNoise(title: string): boolean {
  return NOISE_TITLE.test(title.trim());
}

export type KeyActCandidate = {
  itemId: string;
  kind: string;
  title: string;
  /** Data zdarzenia (etapu) — oś rankingu. */
  date: Date;
  label: string;
};

const KIND_PRIORITY: Record<string, number> = { PROJEKT: 0, USTAWA: 1, ROZPORZADZENIE: 2 };

export function pickKeyActs<T extends KeyActCandidate>(
  candidates: readonly T[],
  { limit = 8, maxRegulations = 2 }: { limit?: number; maxRegulations?: number } = {},
): T[] {
  // Dzień etapu malejąco; w tym samym dniu projekty i ustawy przed rozporządzeniami.
  const day = (c: KeyActCandidate) => Math.floor(c.date.getTime() / 86_400_000);
  const sorted = [...candidates].sort(
    (a, b) =>
      day(b) - day(a) ||
      (KIND_PRIORITY[a.kind] ?? 9) - (KIND_PRIORITY[b.kind] ?? 9) ||
      b.date.getTime() - a.date.getTime(),
  );
  const seen = new Set<string>();
  const out: T[] = [];
  let regs = 0;
  for (const c of sorted) {
    if (out.length >= limit) break;
    if (seen.has(c.itemId) || isKeyActNoise(c.title)) continue;
    if (c.kind === "ROZPORZADZENIE") {
      if (regs >= maxRegulations) continue;
      regs += 1;
    }
    seen.add(c.itemId);
    out.push(c);
  }
  return out;
}
