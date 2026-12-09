import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isStaffRole } from "@/lib/roles";
import { bearerToken, safeEqualSecret } from "@/lib/secrets";
import { runScheduledIngestion, type IngestionRun, type IngestTrigger } from "@/lib/scheduler";

export const dynamic = "force-dynamic";
// Import ze wszystkich źródeł może potrwać (Vercel: limit czasu funkcji).
export const maxDuration = 300;

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function unauthorized() {
  return json({ ok: false, error: "Brak autoryzacji." }, 401);
}

/** Uwierzytelnienie maszynowe: Vercel Cron (`Authorization: Bearer CRON_SECRET`) lub `x-ingest-secret`. */
function machineTrigger(request: Request): IngestTrigger | null {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && safeEqualSecret(bearerToken(request.headers.get("authorization")), cronSecret)) {
    return "cron";
  }
  const ingestSecret = process.env.INGEST_SECRET;
  if (ingestSecret && safeEqualSecret(request.headers.get("x-ingest-secret"), ingestSecret)) {
    return "api";
  }
  return null;
}

/** Żądanie z przeglądarki (sesja w ciasteczku) musi pochodzić z tej samej domeny (obrona przed CSRF). */
function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") !== "cross-site";
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))?.split(",")[0]?.trim();
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function toResponse(run: IngestionRun) {
  if (run.status === "busy") {
    return json(
      { ok: false, status: "already_running", error: "Import danych już trwa — spróbuj ponownie za kilka minut." },
      409,
    );
  }
  const { legislation, media, trigger, startedAt, finishedAt, durationMs, sejmPeople, sejmRecords } = run.summary;
  return json({
    ok: true,
    status: "completed",
    trigger,
    startedAt,
    finishedAt,
    durationMs,
    results: legislation.results.map((r) => ({
      source: r.source,
      items: r.items.length,
      isFallback: r.isFallback,
      itemsNew: r.itemsNew,
      itemsUpdated: r.itemsUpdated,
      errorMessage: r.errorMessage,
    })),
    komisje: legislation.komisje,
    sejmPeople:
      sejmPeople && sejmPeople.status === "ran"
        ? {
            mps: sejmPeople.mps,
            mpsActive: sejmPeople.mpsActive,
            clubs: sejmPeople.clubs,
            committees: sejmPeople.committees,
            committeeMembers: sejmPeople.committeeMembers,
            mode: sejmPeople.mode,
            errors: sejmPeople.errors.length,
          }
        : null,
    sejmRecords:
      sejmRecords && sejmRecords.status === "ran"
        ? {
            plenaryDaysChecked: sejmRecords.plenaryDaysChecked,
            statementsNew: sejmRecords.statementsNew,
            committeeRecordsNew: sejmRecords.committeeRecordsNew,
            errors: sejmRecords.errors.length,
          }
        : null,
    media:
      media && "connectors" in media
        ? {
            unique: media.unique,
            itemsNew: media.itemsNew,
            itemsUpdated: media.itemsUpdated,
            connectors: media.connectors.map((c) => ({
              connector: c.connector,
              status: c.status,
              items: c.relevant,
              itemsNew: c.itemsNew,
              itemsUpdated: c.itemsUpdated,
            })),
          }
        : media
          ? { error: "Import mediów nie powiódł się — szczegóły w logach serwera." }
          : null,
  });
}

async function run(trigger: IngestTrigger) {
  try {
    return toResponse(await runScheduledIngestion({ trigger }));
  } catch (err) {
    console.error("[api/ingest] Import nie powiódł się:", err);
    return json({ ok: false, status: "error", error: "Import nie powiódł się — szczegóły w logach serwera." }, 500);
  }
}

/**
 * Ręczne / cykliczne odświeżenie danych ze wszystkich źródeł. Dozwolone, gdy:
 *  - nagłówek `x-ingest-secret` = INGEST_SECRET (zewnętrzny cron),
 *  - `Authorization: Bearer <CRON_SECRET>` (Vercel Cron),
 *  - albo żądanie z przeglądarki zalogowanego członka zespołu (ADMIN/AGENCY).
 * Bez sekretu i bez sesji — zawsze 401 (także gdy sekrety nie są ustawione).
 */
export async function POST(request: Request) {
  const trigger = machineTrigger(request);
  if (trigger) return run(trigger);

  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isStaffRole(user.role)) return json({ ok: false, error: "Brak uprawnień." }, 403);
  if (!isSameOrigin(request)) return json({ ok: false, error: "Niedozwolone źródło żądania." }, 403);
  return run("manual");
}

/**
 * Vercel Cron wywołuje ścieżkę metodą GET z nagłówkiem `Authorization: Bearer <CRON_SECRET>`.
 * GET NIE akceptuje sesji z ciasteczka (link/obrazek z innej strony nie może wywołać importu).
 */
export async function GET(request: Request) {
  const trigger = machineTrigger(request);
  if (!trigger) return unauthorized();
  return run(trigger);
}
