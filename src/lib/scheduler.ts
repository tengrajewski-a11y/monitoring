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
import { prisma } from "./db";
import { ingestSejmRecords, SEJM_CONNECTOR, type SejmIngestSummary } from "./sejm/ingest";
import { ingestSejmPeople, ingestSejmPeopleIfDue, loadPeopleImportState, type SejmPeopleSummary } from "./sejm/people-ingest";
import { ingestUpcomingCommitteeSittings, type UpcomingSummary } from "./sejm/upcoming";
import { ingestMedia, type MediaIngestSummary } from "./media/ingest";

export type IngestTrigger = "interval" | "api" | "cron" | "manual";

export type IngestionSummary = {
  trigger: IngestTrigger;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  legislation: Awaited<ReturnType<typeof ingestAll>>;
  /** Wynik dociągnięcia indeksu wyszukiwania (null = wyłączone). */
  search: SearchIndexOutcome;
  /**
   * Posłowie, kluby i składy komisji — szybki import uruchamiany jako PIERWSZY krok
   * (null = niepotrzebny, bo dane są świeże, albo błąd — szczegóły w IngestionLog).
   */
  sejmPeople?: SejmPeopleSummary | null;
  /** Nadchodzące posiedzenia komisji (harmonogram z API Sejmu); null = błąd. */
  sejmUpcoming?: UpcomingSummary | null;
  /** Stenogramy Sejmu, posiedzenia i zapisy komisji (ekspert S); null = błąd (szczegóły w IngestionLog). */
  sejmRecords?: SejmIngestSummary | null;
  /** Monitoring mediów i social media (null = wyłączony przez MEDIA_MONITORING=off). */
  media: MediaIngestSummary | { error: string } | null;
};

/** Import mediów nie może przerwać importu legislacyjnego — błąd trafia do podsumowania. */
async function runMediaIngestion(): Promise<IngestionSummary["media"]> {
  if (process.env.MEDIA_MONITORING?.trim().toLowerCase() === "off") return null;
  try {
    return await ingestMedia();
  } catch (err) {
    console.error("[scheduler] Import mediów nie powiódł się:", err);
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export type IngestionRun = { status: "ran"; summary: IngestionSummary } | { status: "busy" };

export async function runScheduledIngestion(
  options: { trigger?: IngestTrigger } = {},
): Promise<IngestionRun> {
  const trigger = options.trigger ?? "interval";
  const run = await withAdvisoryLock(INGEST_LOCK_KEY, async () => {
    const started = Date.now();

    // ─── 0) SEJM: posłowie, kluby, składy komisji (ekspert S) ───────────────
    // NAJPIERW i niezależnie od reszty: kilka zapytań, kilka sekund. Wcześniej
    // posłowie przychodzili dopiero po wielominutowym imporcie legislacyjnym
    // (a przy błędzie API — wcale), więc /ludzie na świeżej instalacji było puste.
    // Tylko gdy potrzebny: pusta tabela albo dane starsze niż ~doba.
    const sejmPeople = await ingestSejmPeopleIfDue().catch((err) => {
      console.error("[scheduler] Import posłów nie powiódł się:", err instanceof Error ? err.message : err);
      return null;
    });

    // Nadchodzące posiedzenia komisji (porządek, godzina, sala, transmisja) — lekkie
    // i ważne dla agencji, więc też przed długim importem legislacyjnym.
    const sejmUpcoming = await ingestUpcomingCommitteeSittings().catch((err) => {
      console.error("[scheduler] Import nadchodzących posiedzeń komisji nie powiódł się:", err instanceof Error ? err.message : err);
      return null;
    });

    // 1) Monitoring legislacyjny (Sejm, RCL, EUR-Lex) + komisje sejmowe.
    const legislation = await ingestAll();

    // ─── SEJM: stenogramy i zapisy komisji (ekspert S) ───────────────────────
    // Inkrementalnie (14 dni wstecz; dni już kompletne są pomijane), przy
    // pierwszym imporcie na nowej bazie 30 dni. Własna blokada doradcza i własny
    // wpis w IngestionLog (connector "sejm-records"). Błąd nie przerywa reszty
    // importu. Dłuższe okno: `npx tsx scripts/ingest-sejm.ts --days 90`
    // albo /panel-admina/stan-danych.
    const firstSejmRun = !(await prisma.ingestionLog.findFirst({
      where: { source: "SEJM", connector: SEJM_CONNECTOR },
      select: { id: true },
    }));
    const sejmRecords = await ingestSejmRecords({ sinceDays: firstSejmRun ? 30 : 14, people: false, upcoming: false }).catch((err) => {
      console.error("[scheduler] Import Sejmu nie powiódł się:", err instanceof Error ? err.message : err);
      return null;
    });
    // ─────────────────────────────────────────────────────────────────────────

    // 2) Monitoring mediów i social media (src/lib/media/ingest.ts).
    const media = await runMediaIngestion();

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
      sejmPeople,
      sejmUpcoming,
      sejmRecords,
      media,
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
        const { legislation, media, durationMs } = run.summary;
        const counts = legislation.results.map((r) => `${r.source}:${r.items.length}`).join(", ");
        const mediaCounts = media && "connectors" in media ? `, media: ${media.itemsNew} nowych / ${media.unique}` : "";
        console.info(`[scheduler] Import zakończony w ${Math.round(durationMs / 1000)} s (${counts}${mediaCounts}).`);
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

/** Opóźnienie importu posłów przy starcie (serwer zdąży wstać). */
const PEOPLE_ON_START_DELAY_MS = 3_000;

/**
 * Start aplikacji: gdy w bazie nie ma jeszcze posłów (świeża instalacja,
 * desktop, nowy serwer), pobiera w tle posłów, kluby i składy komisji —
 * niezależnie od INGEST_INTERVAL_MINUTES i od importu legislacyjnego.
 * Wyłączenie: SEJM_PEOPLE_ON_START=0. Na Vercelu pomijane (funkcje serverless).
 */
export function startPeopleImportOnBoot(env: Record<string, string | undefined> = process.env): boolean {
  if (env.VERCEL || env.SEJM_PEOPLE_ON_START?.trim() === "0") return false;
  const timer = setTimeout(async () => {
    try {
      const state = await loadPeopleImportState();
      if (state.mpCount > 0) return;
      console.info("[sejm] Brak posłów w bazie — pobieram posłów, kluby i składy komisji…");
      const r = await ingestSejmPeople();
      if (r.status === "busy") return;
      // Świeża instalacja: od razu także harmonogram nadchodzących posiedzeń komisji.
      void ingestUpcomingCommitteeSittings().catch(() => undefined);
      console.info(
        `[sejm] Posłowie: ${r.mps}, kluby: ${r.clubs}, komisje: ${r.committees}, członkostwa: ${r.committeeMembers} ` +
          `(${Math.round(r.durationMs / 1000)} s, ${r.requests} zapytań${r.mode === "per-record" ? ", tryb zapasowy" : ""}).`,
      );
    } catch (err) {
      console.error("[sejm] Import posłów przy starcie nie powiódł się:", err instanceof Error ? err.message : err);
    }
  }, PEOPLE_ON_START_DELAY_MS);
  timer.unref?.();
  return true;
}

const globalForUpcoming = globalThis as unknown as { upcomingTimer?: NodeJS.Timeout };

/**
 * Osobny, częsty zegar dla nadchodzących posiedzeń komisji (porządki obrad
 * zmieniają się do ostatniej chwili): co UPCOMING_SITTINGS_INTERVAL_MINUTES
 * (domyślnie 30, „0” wyłącza). Działa tam, gdzie harmonogram importu
 * (INGEST_INTERVAL_MINUTES) albo gdy zmienną ustawiono wprost; nie na Vercelu.
 */
export function startUpcomingSittingsScheduler(env: Record<string, string | undefined> = process.env): boolean {
  if (env.VERCEL) return false;
  const raw = env.UPCOMING_SITTINGS_INTERVAL_MINUTES?.trim();
  if (raw === "0") return false;
  if (!raw && parseIntervalMinutes(env.INGEST_INTERVAL_MINUTES) === null) return false;
  const minutes = raw ? parseIntervalMinutes(raw) : 30;
  if (minutes === null) return false;
  if (globalForUpcoming.upcomingTimer) return true;
  globalForUpcoming.upcomingTimer = setInterval(() => {
    // Najbliższe 3 tygodnie — tu porządki obrad zmieniają się najczęściej; pełny zakres w głównym imporcie.
    ingestUpcomingCommitteeSittings({ daysAhead: 21, extendToKnown: false }).catch((err) =>
      console.error("[scheduler] Nadchodzące posiedzenia komisji:", err instanceof Error ? err.message : err),
    );
  }, minutes * MINUTE);
  globalForUpcoming.upcomingTimer.unref?.();
  console.info(`[scheduler] Nadchodzące posiedzenia komisji odświeżane co ${minutes} min.`);
  return true;
}

export function stopIngestionScheduler(): void {
  const state = globalForScheduler.ingestScheduler;
  if (state?.timer) clearTimeout(state.timer);
  globalForScheduler.ingestScheduler = undefined;
  if (globalForUpcoming.upcomingTimer) clearInterval(globalForUpcoming.upcomingTimer);
  globalForUpcoming.upcomingTimer = undefined;
}
