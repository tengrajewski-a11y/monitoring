/**
 * Stan importów danych Sejmu dla UI: czy import właśnie trwa (blokada doradcza
 * trzymana przez dowolny proces aplikacji) i jak skończył się ostatni przebieg.
 * „Trwa” odczytujemy z pg_locks — bez dodatkowych wpisów w bazie, działa też
 * między procesami (harmonogram, przycisk, drugi serwer).
 */
import "server-only";
import { prisma } from "../db";
import { INGEST_LOCK_KEY } from "../ingest-lock";
import { SEJM_CONNECTOR, SEJM_INGEST_LOCK_KEY } from "./ingest";
import { SEJM_PEOPLE_CONNECTOR, SEJM_PEOPLE_LOCK_KEY } from "./people-ingest";
import { SEJM_UPCOMING_LOCK_KEY } from "./upcoming";

export const IMPORT_LOCKS = {
  all: INGEST_LOCK_KEY,
  sejmRecords: SEJM_INGEST_LOCK_KEY,
  sejmPeople: SEJM_PEOPLE_LOCK_KEY,
  sejmUpcoming: SEJM_UPCOMING_LOCK_KEY,
} as const;

export type ImportLockName = keyof typeof IMPORT_LOCKS;

/**
 * Klucze blokad trzymanych teraz w bazie. `pg_try_advisory_lock(bigint)` zapisuje
 * klucz jako classid (górne 32 bity) i objid (dolne 32 bity), objsubid = 1.
 */
export async function heldImportLocks(): Promise<Set<ImportLockName>> {
  const keys = Object.values(IMPORT_LOCKS);
  const rows = await prisma.$queryRaw<Array<{ key: bigint }>>`
    SELECT ((classid::bigint << 32) | objid::bigint) AS key
    FROM pg_locks
    WHERE locktype = 'advisory' AND objsubid = 1 AND granted
      AND ((classid::bigint << 32) | objid::bigint) = ANY(${keys.map(BigInt)}::bigint[])`;
  const held = new Set(rows.map((r) => Number(r.key)));
  return new Set((Object.keys(IMPORT_LOCKS) as ImportLockName[]).filter((name) => held.has(IMPORT_LOCKS[name])));
}

export type LastRun = {
  startedAt: Date;
  finishedAt: Date | null;
  status: string;
  itemsFound: number;
  mode: string | null;
  errorMessage: string | null;
};

export async function lastSejmRun(connector: typeof SEJM_PEOPLE_CONNECTOR | typeof SEJM_CONNECTOR): Promise<LastRun | null> {
  return prisma.ingestionLog.findFirst({
    where: { source: "SEJM", connector },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true, finishedAt: true, status: true, itemsFound: true, mode: true, errorMessage: true },
  });
}

/** Stan importu posłów — dla pustego stanu i komunikatu „trwa pobieranie” na /ludzie. */
export async function getPeopleImportStatus() {
  const [locks, lastRun] = await Promise.all([heldImportLocks(), lastSejmRun(SEJM_PEOPLE_CONNECTOR)]);
  return { running: locks.has("sejmPeople"), lastRun };
}

export type BackgroundStart<T> = { state: "done"; result: T } | { state: "failed"; error: string } | { state: "running" };

/**
 * Uruchamia import w tle i czeka chwilę: krótki import kończy się w tej samej
 * odpowiedzi, dłuższy biegnie dalej (blokada doradcza widoczna w `heldImportLocks`).
 * `keepAlive` (np. `after` z next/server) utrzymuje obietnicę po wysłaniu odpowiedzi.
 */
export async function startInBackground<T>(
  task: () => Promise<T>,
  keepAlive: (p: Promise<unknown>) => void,
  waitMs = 2500,
): Promise<BackgroundStart<T>> {
  const settled: Promise<BackgroundStart<T>> = task().then(
    (result) => ({ state: "done", result }),
    (err) => {
      console.error("[sejm] Import w tle nie powiódł się:", err instanceof Error ? err.message : err);
      return { state: "failed", error: err instanceof Error ? err.message : String(err) };
    },
  );
  keepAlive(settled);
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<BackgroundStart<T>>((resolve) => {
    timer = setTimeout(() => resolve({ state: "running" }), waitMs);
  });
  try {
    return await Promise.race([settled, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
