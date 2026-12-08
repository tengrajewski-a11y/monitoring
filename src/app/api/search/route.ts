import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { parseSearchParams } from "@/lib/search/params";
import { runSearch } from "@/lib/search/service";
import type { SearchHit } from "@/lib/search/search";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function serializeHit(h: SearchHit) {
  return {
    kind: h.kind,
    refId: h.refId,
    docType: h.docType,
    source: h.source,
    title: h.title,
    url: h.url,
    date: h.date ? new Date(h.date).toISOString() : null,
    domainIds: h.domainIds,
    meta: h.meta,
    snippet: h.snippet,
    titleSegments: h.titleSegments,
    score: h.score,
    ftsRank: h.ftsRank,
    vectorRank: h.vectorRank,
    vectorDistance: h.vectorDistance,
    matchedChunks: h.matchedChunks,
  };
}

/**
 * Wyszukiwanie kontekstowe (JSON) — te same parametry co strona /szukaj.
 * Uwierzytelnienie sesją; zakres danych klienta ustalany po stronie serwera.
 */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Brak autoryzacji." }, { status: 401, headers: NO_STORE });

  const sp: Record<string, string | string[]> = {};
  for (const key of new Set(request.nextUrl.searchParams.keys())) {
    sp[key] = request.nextUrl.searchParams.getAll(key);
  }
  const params = parseSearchParams(sp);
  try {
    const out = await runSearch(user, params);
    if (out.type === "similar") {
      return NextResponse.json(
        { ok: true, type: "similar", mode: out.result.mode, source: out.result.source, hits: out.result.hits.map(serializeHit) },
        { headers: NO_STORE },
      );
    }
    const r = out.result;
    return NextResponse.json(
      {
        ok: true,
        type: "search",
        mode: r.mode,
        total: r.total,
        typeCounts: r.typeCounts,
        tookMs: r.tookMs,
        hits: r.hits.map(serializeHit),
      },
      { headers: NO_STORE },
    );
  } catch (err) {
    console.error("[api/search] Wyszukiwanie nie powiodło się:", err);
    return NextResponse.json({ ok: false, error: "Wyszukiwanie nie powiodło się." }, { status: 500, headers: NO_STORE });
  }
}
