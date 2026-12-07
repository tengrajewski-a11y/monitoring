/**
 * Blokada zapobiegająca równoległym importom danych (np. cron + przycisk
 * „Odśwież dane”, albo dwie instancje aplikacji).
 *
 * Używa sesyjnej blokady doradczej PostgreSQL (`pg_try_advisory_lock`) na
 * DEDYKOWANYM połączeniu `pg` — nie z puli Prismy, bo blokada sesyjna jest
 * przypisana do połączenia, a pula mogłaby zwolnić ją na innym połączeniu.
 * Gdy proces padnie, połączenie się zamyka i PostgreSQL sam zwalnia blokadę.
 *
 * Przy bazie za poolerem w trybie transakcyjnym (np. Neon „-pooler”, PgBouncer)
 * ustaw DATABASE_URL_UNPOOLED (bezpośrednie połączenie) — Vercel/Neon robią to automatycznie.
 */
import { Client } from "pg";

/** Stały klucz blokady importu (dowolna liczba int64 unikalna w obrębie bazy). */
export const INGEST_LOCK_KEY = 727_274_001;

export type LockedRun<T> = { status: "ran"; result: T } | { status: "busy" };

export function lockConnectionString(): string | undefined {
  return process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
}

/** Wykonuje `fn`, jeśli nikt inny nie trzyma blokady `key`; w przeciwnym razie zwraca `{ status: "busy" }`. */
export async function withAdvisoryLock<T>(
  key: number,
  fn: () => Promise<T>,
  connectionString: string | undefined = lockConnectionString(),
): Promise<LockedRun<T>> {
  if (!connectionString) throw new Error("Brak DATABASE_URL — nie można założyć blokady importu.");

  const client = new Client({ connectionString, application_name: "monitoring-ingest-lock" });
  // Błąd połączenia w tle (np. restart bazy) nie może wywrócić procesu.
  client.on("error", (err) => console.error("[ingest-lock] błąd połączenia blokady:", err.message));
  await client.connect();
  try {
    const { rows } = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock($1::bigint) AS locked", [key]);
    if (!rows[0]?.locked) return { status: "busy" };
    try {
      return { status: "ran", result: await fn() };
    } finally {
      await client.query("SELECT pg_advisory_unlock($1::bigint)", [key]).catch(() => undefined);
    }
  } finally {
    await client.end().catch(() => undefined);
  }
}
