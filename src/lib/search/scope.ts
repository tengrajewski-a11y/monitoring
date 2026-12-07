/**
 * Zakres widoczności w indeksie wyszukiwania — ta sama polityka co DAL
 * (src/lib/queries.ts → resolveAccessScope):
 *  - zespół (ADMIN/AGENCY): wszystko,
 *  - CLIENT: dokumenty `public` oraz `domain` z co najmniej jedną z jego dziedzin;
 *    nigdy `staff` (transkrypcje — materiał roboczy agencji),
 *  - klient bez dziedzin / nieznana rola (`{ all: false, domainIds: [] }`): tylko `public`.
 *
 * `public` odpowiada danym, które DAL pokazuje każdemu zalogowanemu (np. porządek
 * obrad komisji w `getCommittees`/`getCommitteeByCode`).
 */
import { Prisma } from "../../generated/prisma/client";
import type { AccessScope } from "../queries";
import type { Visibility } from "./types";

export type { AccessScope };

/** Czysty odpowiednik warunku SQL — do testów i jako druga linia obrony po zapytaniu. */
export function chunkVisible(
  chunk: { visibility: string; domainIds: readonly string[] },
  scope: AccessScope,
): boolean {
  if (scope.all) return true;
  const visibility = chunk.visibility as Visibility;
  if (visibility === "public") return true;
  if (visibility === "domain") return chunk.domainIds.some((d) => scope.domainIds.includes(d));
  return false; // staff i wartości nieznane
}

/** Warunek SQL zakresu dla tabeli "SearchChunk" (alias `c`). */
export function scopeSql(scope: AccessScope): Prisma.Sql {
  if (scope.all) return Prisma.sql`TRUE`;
  if (scope.domainIds.length === 0) return Prisma.sql`c.visibility = 'public'`;
  return Prisma.sql`(c.visibility = 'public' OR (c.visibility = 'domain' AND c."domainIds" && ${scope.domainIds}::text[]))`;
}
