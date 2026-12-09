/**
 * Kod uruchamiany raz przy starcie serwera Next.js (konwencja `instrumentation`,
 * przy katalogu `src/` plik musi leżeć w `src/`).
 *
 * 1. Walidacja zmiennych środowiskowych — błędna konfiguracja zatrzymuje start
 *    z czytelnym komunikatem (zamiast błędów przy pierwszym logowaniu).
 * 2. Harmonogram automatycznego importu (INGEST_INTERVAL_MINUTES) — VPS/desktop.
 *    Nadchodzące posiedzenia komisji — osobno, co 30 min (UPCOMING_SITTINGS_INTERVAL_MINUTES).
 * 3. Pusta tabela posłów → szybki import posłów, klubów i składów komisji w tle.
 */
export async function register() {
  // Tylko runtime Node.js (Edge nie ma `pg`/timerów); `next build` nie wywołuje register().
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { assertEnv } = await import("./lib/env");
  assertEnv();

  const { startIngestionScheduler, startPeopleImportOnBoot, startUpcomingSittingsScheduler } = await import("./lib/scheduler");
  startIngestionScheduler();
  startUpcomingSittingsScheduler();
  startPeopleImportOnBoot();
}
