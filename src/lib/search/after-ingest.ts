/**
 * Indeksowanie po imporcie danych (wołane z src/lib/scheduler.ts).
 * Nigdy nie rzuca — import danych jest ważniejszy niż świeżość indeksu.
 */
import { indexPending, type KindStats } from "./indexer";

export type SearchIndexOutcome =
  | null
  | { status: "ran"; durationMs: number; kinds: Pick<KindStats, "kind" | "indexed" | "removed" | "unchanged">[] }
  | { status: "busy" }
  | { status: "error"; error: string };

export function isSearchIndexAfterIngestEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.SEARCH_INDEX_AFTER_INGEST?.trim().toLowerCase();
  return !(v === "0" || v === "false" || v === "off");
}

export async function indexSearchAfterIngest(): Promise<SearchIndexOutcome> {
  if (!isSearchIndexAfterIngestEnabled()) return null;
  try {
    const run = await indexPending();
    if (run.status === "busy") return { status: "busy" };
    return {
      status: "ran",
      durationMs: run.summary.durationMs,
      kinds: run.summary.kinds.map(({ kind, indexed, removed, unchanged }) => ({ kind, indexed, removed, unchanged })),
    };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error("[search] Indeksowanie po imporcie nie powiodło się:", error);
    return { status: "error", error };
  }
}
