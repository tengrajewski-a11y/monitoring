/**
 * Zakres widoczności rekordów dziennika agencji (wpisy, interesariusze spoza
 * Sejmu, procesy śledzone ręcznie) — jedna reguła dla DAL, załączników
 * i indeksu wyszukiwania:
 *
 *  - zespół (ADMIN/AGENCY): wszystko,
 *  - CLIENT: tylko rekordy `SHARED`, które
 *      a) są powiązane z jego klientem, albo
 *      b) nie są powiązane z żadnym klientem, a ich dziedziny pokrywają się
 *         z dziedzinami klienta,
 *  - klient bez przypisania / nieznana rola: nic.
 */
import type { AccessScope } from "../queries";

/** Id, które nie istnieje — warunek „nic nie pasuje” bez ujawniania struktury. */
const NOTHING = "__brak__";

/**
 * Warunek Prisma (WhereInput) widoczności — ten sam kształt dla JournalEntry,
 * Stakeholder i TrackedProcess (pola `visibility`, `clients`, `domains`).
 */
export function sharedRecordWhere(scope: AccessScope) {
  if (scope.all) return {};
  if (!scope.clientId) return { id: NOTHING };
  return {
    visibility: "SHARED" as const,
    OR: [
      { clients: { some: { id: scope.clientId } } },
      {
        AND: [
          { clients: { none: {} } },
          { domains: { some: { id: { in: scope.domainIds.length ? scope.domainIds : [NOTHING] } } } },
        ],
      },
    ],
  };
}

export type ScopedRecord = {
  visibility: "AGENCY" | "SHARED";
  clientIds: readonly string[];
  domainIds: readonly string[];
};

/** Czysty odpowiednik `sharedRecordWhere` — testy jednostkowe i druga linia obrony. */
export function recordVisible(record: ScopedRecord, scope: AccessScope): boolean {
  if (scope.all) return true;
  if (!scope.clientId || record.visibility !== "SHARED") return false;
  if (record.clientIds.length > 0) return record.clientIds.includes(scope.clientId);
  return record.domainIds.some((d) => scope.domainIds.includes(d));
}

/**
 * Widoczność dokumentu w indeksie wyszukiwania (SearchChunk.visibility / clientIds):
 *  - AGENCY → `staff`,
 *  - SHARED z klientami → `client` (tylko wskazani klienci),
 *  - SHARED bez klientów → `domain` (klienci z pokrywającymi się dziedzinami).
 * `clientIds` zawiera powiązanych klientów zawsze (także dla `staff`) — służy też do
 * zawężania wyszukiwania na karcie klienta; o dostępie decyduje wyłącznie `visibility`
 * (scopeSql sprawdza clientIds tylko dla `client`).
 */
export function searchVisibility(record: ScopedRecord): {
  visibility: "staff" | "client" | "domain";
  clientIds: string[];
} {
  const clientIds = [...record.clientIds].sort();
  if (record.visibility !== "SHARED") return { visibility: "staff", clientIds };
  if (clientIds.length > 0) return { visibility: "client", clientIds };
  return { visibility: "domain", clientIds };
}
