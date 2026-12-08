import { NextResponse } from "next/server";
import { safeEqualSecret } from "@/lib/secrets";
import { IMPORT_MAX_BYTES, importMentions, parseImportBody } from "@/lib/media/import";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/**
 * Import wzmianek z zewnętrznych narzędzi (Brand24, Apify, Make, Zapier…).
 *
 *   POST /api/media/import
 *   x-import-secret: <MEDIA_IMPORT_SECRET>
 *   Content-Type: application/json
 *   [ { "url": "...", "title": "...", "platform": "facebook", ... } ]
 *   lub { "provider": "brand24", "items": [ ... ] }
 *
 * Kontrakt pól: `src/lib/media/import.ts` i docs/media-sources.md.
 * Bez ustawionego MEDIA_IMPORT_SECRET endpoint jest wyłączony (503).
 */
export async function POST(request: Request) {
  const secret = process.env.MEDIA_IMPORT_SECRET?.trim();
  if (!secret) {
    return json({ ok: false, error: "Import wyłączony — nie ustawiono MEDIA_IMPORT_SECRET." }, 503);
  }
  if (!safeEqualSecret(request.headers.get("x-import-secret"), secret)) {
    return json({ ok: false, error: "Brak autoryzacji." }, 401);
  }

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > IMPORT_MAX_BYTES) {
    return json({ ok: false, error: `Treść żądania przekracza ${IMPORT_MAX_BYTES} bajtów.` }, 413);
  }
  const text = await request.text();
  if (text.length > IMPORT_MAX_BYTES) {
    return json({ ok: false, error: `Treść żądania przekracza ${IMPORT_MAX_BYTES} bajtów.` }, 413);
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ ok: false, error: "Treść żądania nie jest poprawnym JSON-em." }, 400);
  }

  const url = new URL(request.url);
  const parsed = parseImportBody(body, url.searchParams.get("provider")?.toLowerCase().replace(/[^a-z0-9_-]/g, "") || "import");
  if ("error" in parsed) return json({ ok: false, error: parsed.error }, 400);

  if (parsed.mentions.length === 0) {
    return json({ ok: false, error: "Brak poprawnych pozycji do importu.", rejected: parsed.rejected }, 422);
  }

  try {
    const result = await importMentions(parsed.mentions, parsed.provider);
    return json({
      ok: true,
      provider: parsed.provider,
      received: parsed.mentions.length + parsed.rejected.length,
      ...result,
      rejected: parsed.rejected,
    });
  } catch (err) {
    console.error("[api/media/import] Import nie powiódł się:", err);
    return json({ ok: false, error: "Import nie powiódł się — szczegóły w logach serwera." }, 500);
  }
}
