/**
 * Daty w źródłach polskich: API Sejmu zwraca daty „YYYY-MM-DD” oraz czasy
 * lokalne bez strefy („2026-12-16T14:00:00” = czas warszawski), RCL — „DD-MM-YYYY”.
 */

const WARSAW_TZ = "Europe/Warsaw";

/** „2026-12-04” (lub początek dłuższego ISO) → północ UTC tego dnia. */
export function parseDateOnly(value?: string | null): Date | undefined {
  if (!value) return undefined;
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return undefined;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** „22-06-2026” albo „22.06.2026” → północ UTC tego dnia. */
export function parsePolishDate(value?: string | null): Date | undefined {
  if (!value) return undefined;
  const m = value.trim().match(/^(\d{1,2})[.-](\d{1,2})[.-](\d{4})/);
  if (!m) return undefined;
  const date = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Przesunięcie czasu warszawskiego względem UTC (w minutach) w danej chwili. */
function warsawOffsetMinutes(utcMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: WARSAW_TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return Math.round((asUtc - utcMs) / 60_000);
}

/**
 * Czas lokalny warszawski bez strefy („2026-12-16T14:00:00”) → właściwa chwila (Date).
 * Sama data („2026-12-16”) jest traktowana jak w `parseDateOnly`.
 */
export function parseWarsawDateTime(value?: string | null): Date | undefined {
  if (!value) return undefined;
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return parseDateOnly(value);
  const naive = Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6] ?? 0),
  );
  const offset = warsawOffsetMinutes(naive);
  return new Date(naive - offset * 60_000);
}

/** Date → „2026-12-16T14:00:00” w czasie warszawskim (parametry typu modifiedSince API Sejmu). */
export function toWarsawLocalIso(date: Date): string {
  const shifted = new Date(date.getTime() + warsawOffsetMinutes(date.getTime()) * 60_000);
  return shifted.toISOString().slice(0, 19);
}

/** Date → „04.12.2026” (dzień w strefie UTC, zgodnie z parseDateOnly). */
export function formatDatePL(date?: Date): string {
  if (!date) return "";
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${date.getUTCFullYear()}`;
}

/** Klucz dnia „YYYY-MM-DD” (UTC) — używany do idempotentnego porównywania zdarzeń. */
export function dayKey(date?: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : "";
}
