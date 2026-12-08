/**
 * Warstwa usług wyszukiwarki dla stron i Route Handlerów: łączy zalogowanego
 * użytkownika (zakres z DAL) z parametrami z URL. Zakres jest ustalany wyłącznie
 * po stronie serwera — parametry nie mogą go poszerzyć.
 */
import { resolveAccessScope, type Viewer } from "../queries";
import { prisma } from "../db";
import type { SearchPageParams } from "./params";
import { hybridSearch, moreLikeThis, type MoreLikeThisResult, type SearchFilters, type SearchResult } from "./search";

export type SearchServiceResult =
  | { type: "search"; result: SearchResult }
  | { type: "similar"; result: MoreLikeThisResult };

export async function runSearch(viewer: Viewer, params: SearchPageParams): Promise<SearchServiceResult> {
  const scope = await resolveAccessScope(viewer);
  const filters: SearchFilters = {
    docTypes: params.docTypes.length ? params.docTypes : undefined,
    sources: params.source ? [params.source] : undefined,
    from: params.from,
    to: params.to,
  };
  if (params.domainSlug) {
    const domain = await prisma.domain.findFirst({ where: { slug: params.domainSlug }, select: { id: true } });
    // Nieznana dziedzina → filtr, który niczego nie dopasuje (zamiast ignorowania).
    filters.domainIds = [domain?.id ?? "__brak__"];
  }

  if (params.similar) {
    return {
      type: "similar",
      result: await moreLikeThis({ ...params.similar, scope, filters, limit: params.limit }),
    };
  }
  return { type: "search", result: await hybridSearch({ q: params.q, scope, filters, limit: params.limit }) };
}
