import type { PrismaClient } from "../../../generated/prisma/client";
import type { IndexableDocument } from "../types";

/**
 * Adapter rodzaju danych → dokumenty do indeksu.
 *
 * Dodanie nowego rodzaju (np. wypowiedzi z posiedzeń Sejmu, posty z social media):
 *  1. utwórz plik w src/lib/search/adapters/ implementujący `SearchAdapter`
 *     (stronicowanie po `id` rosnąco — `afterId` to ostatnie id z poprzedniej strony),
 *  2. dopisz go do `SEARCH_ADAPTERS` w adapters/index.ts,
 *  3. `npx tsx scripts/reindex.ts --kind <kind>` (albo poczekaj na kolejny import danych).
 */
export interface SearchAdapter {
  /** Wartość kolumny SearchChunk.kind — stała i unikalna. */
  readonly kind: string;
  /** Strona rekordów źródłowych (posortowanych po id) zamieniona na dokumenty. */
  loadPage(args: { db: PrismaClient; afterId?: string; take: number }): Promise<{
    docs: IndexableDocument[];
    /** Id ostatniego rekordu strony (także gdy nie dał dokumentu) — kursor kolejnej strony. */
    lastId?: string;
  }>;
}
