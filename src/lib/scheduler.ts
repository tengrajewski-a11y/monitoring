/**
 * Jedyny punkt wejścia do importu danych ze wszystkich źródeł — używany przez:
 *  - harmonogram w procesie serwera (`src/instrumentation.ts`, gdy ustawiono INGEST_INTERVAL_MINUTES;
 *    VPS z PM2 i aplikacja desktopowa),
 *  - `POST /api/ingest` (przycisk „Odśwież dane”, zewnętrzny cron z INGEST_SECRET),
 *  - `GET /api/ingest` (Vercel Cron z CRON_SECRET).
 *
 * Import jest chroniony blokadą doradczą PostgreSQL — równoległe wywołanie
 * dostaje `{ status: "busy" }` zamiast uruchamiać drugi import.
 */
import { ingestAll } from "./ingest";
import { INGEST_LOCK_KEY, withAdvisoryLock } from "./ingest-lock";
import { indexSearchAfterIngest, type SearchIndexOutcome } from "./search/after-ingest";
import { ingestSejmRecords, type SejmIngestSummary } from "./sejm/ingest";

export type IngestTrigger = "interval" | "api" | "cron" | "manual";

export type IngestionSummary = {
  trigger: IngestTrigger;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  legislation: Awaited<ReturnType<typeof ingestAll>>;
  /** Wynik dociągnięcia indeksu wyszukiwania (null = wyłączone). */
  search: SearchIndexOutcome;
  /** Stenogramy Sejmu, posłowie, składy i zapisy komisji (ekspert S); null = błąd (szczegóły w IngestionLog). */
  sejmRecords?: SejmIngestSummary | null;
};

export type IngestionRun = { status: "ran"; summary: IngestionSummary } | { status: "busy" };

export async function runScheduledIngestion(
  options: { trigger?: IngestTrigger } = {},
): Promise<IngestionRun> {
  const trigger = options.trigger ?? "interval";
  const run = await withAdvisoryLock(INGEST_LOCK_KEY, async () => {
    const started = Date.now();

    // 1) Monitoring legislacyjny (Sejm, RCL, EUR-Lex) + komisje sejmowe.
    const legislation = await ingestAll();

    // ─── SEJM: stenogramy, posiedzenia i ludzie (ekspert S) ─────────────────
    // Inkrementalnie (14 dni wstecz; dni już kompletne są pomijane). Własna
    // blokada doradcza i własny wpis w IngestionLog (connector "sejm-records").
    // Błąd nie przerywa reszty importu. Pierwszy, pełny import (60 dni):
    // `npx tsx scripts/ingest-sejm.ts`.
    const sejmRecords = await ingestSejmRecords({ sinceDays: 14 }).catch((err) => {
      console.error("[scheduler] Import Sejmu nie powiódł się:", err instanceof Error ? err.message : err);
      return null;
    });
    // ─────────────────────────────────────────────────────────────────────────

    // ─── HOOK: MONITORING MEDIÓW ─────────────────────────────────────────────
    // Tu lead dopina import mediów (budowany osobno w src/lib/media/**), np.:
    //   const media = await ingestMedia();
    // i dodaje `media` do zwracanego obiektu (oraz do typu IngestionSummary).
    // Działa wtedy automatycznie dla harmonogramu, przycisku i crona.
    // ─────────────────────────────────────────────────────────────────────────

    // ─── HOOK: INDEKS WYSZUKIWANIA (ekspert E) ───────────────────────────────
    // Po imporcie dociągamy do indeksu /szukaj tylko nowe/zmienione rekordy
    // (hash treści). Błąd indeksowania nie psuje importu. Wyłączenie:
    // SEARCH_INDEX_AFTER_INGEST=0. Zostaw ten blok jako OSTATNI krok (po mediach).
    const search = await indexSearchAfterIngest();
    // ─────────────────────────────────────────────────────────────────────────

    const finished = Date.now();
    return {
      trigger,
      startedAt: new Date(started).toISOString(),
      finishedAt: new Date(finished).toISOString(),
      durationMs: finished - started,
      legislation,
      search,
      sejmRecords,
    } satisfies IngestionSummary;
  });

  return run.status === "ran" ? { status: "ran", summary: run.result } : { status: "busy" };
}

// ─── Harmonogram w procesie serwera (VPS / desktop) ─────────────────────────

const MINUTE = 60_000;
/** Pierwszy import po starcie — z opóźnieniem, żeby nie spowalniać rozruchu. */
const INITIAL_DELAY_MS = 60_000;

const globalForScheduler = globalThis as unknown as {
  ingestScheduler?: { timer: NodeJS.Timeout | null; intervalMs: number };
};

export function parseIntervalMinutes(raw: string | undefined): number | null {
  if (!raw || raw.trim() === "") return null;
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n < 5 || n > 7 * 24 * 60) return null;
  return n;
}

/**
 * Uruchamia cykliczny import co INGEST_INTERVAL_MINUTES minut (setTimeout po
 * zakończeniu poprzedniego przebiegu — przebiegi nigdy się nie nakładają).
 * Na Vercelu harmonogram w procesie nie działa (funkcje serverless) — tam
 * używamy Vercel Cron (`vercel.json`).
 */
export function startIngestionScheduler(env: Record<string, string | undefined> = process.env): boolean {
  const minutes = parseIntervalMinutes(env.INGEST_INTERVAL_MINUTES);
  if (minutes === null) return false;
  if (env.VERCEL) {
    console.warn("[scheduler] Na Vercelu INGEST_INTERVAL_MINUTES jest ignorowane — użyj Vercel Cron (vercel.json).");
    return false;
  }
  if (globalForScheduler.ingestScheduler) return true; // już działa (np. ponowne załadowanie modułu w dev)

  const state = { timer: null as NodeJS.Timeout | null, intervalMs: minutes * MINUTE };
  globalForScheduler.ingestScheduler = state;

  const schedule = (delay: number) => {
    state.timer = setTimeout(tick, delay);
    state.timer.unref?.();
  };

  const tick = async () => {
    try {
      const run = await runScheduledIngestion({ trigger: "interval" });
      if (run.status === "busy") {
        console.info("[scheduler] Import pominięty — inny import właśnie trwa.");
      } else {
        const { legislation, durationMs } = run.summary;
        const counts = legislation.results.map((r) => `${r.source}:${r.items.length}`).join(", ");
        console.info(`[scheduler] Import zakończony w ${Math.round(durationMs / 1000)} s (${counts}).`);
      }
    } catch (err) {
      console.error("[scheduler] Import nie powiódł się:", err instanceof Error ? err.message : err);
    } finally {
      schedule(state.intervalMs);
    }
  };

  schedule(Math.min(INITIAL_DELAY_MS, state.intervalMs));
  console.info(`[scheduler] Automatyczny import co ${minutes} min (pierwszy za ${INITIAL_DELAY_MS / 1000} s).`);
  return true;
}

export function stopIngestionScheduler(): void {
  const state = globalForScheduler.ingestScheduler;
  if (state?.timer) clearTimeout(state.timer);
  globalForScheduler.ingestScheduler = undefined;
}
