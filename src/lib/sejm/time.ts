/**
 * Czas w API Sejmu: daty/godziny są podawane jako czas lokalny Warszawy bez
 * strefy (np. "2026-12-04T08:02:13"). Zamieniamy je na właściwe chwile (UTC).
 */

const TZ = "Europe/Warsaw";

const dtf = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Przesunięcie strefy Warszawy względem UTC (ms) w danej chwili. */
function warsawOffsetMs(instant: number): number {
  const parts = Object.fromEntries(dtf.formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - Math.floor(instant / 1000) * 1000;
}

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

/**
 * "2026-12-04T08:02:13" (czas warszawski) → Date. Zwraca null dla pustych,
 * niepoprawnych i oczywiście błędnych wartości (API zdarza się zwrócić rok 1970).
 */
export function parseWarsawDateTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const m = LOCAL_RE.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h = "0", mi = "0", s = "0"] = m;
  const year = Number(y);
  if (year < 2000 || year > 2100) return null;
  const naiveUtc = Date.UTC(year, Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  // Dwa przybliżenia wystarczają także na przełomach czasu letniego/zimowego.
  let guess = naiveUtc - warsawOffsetMs(naiveUtc);
  guess = naiveUtc - warsawOffsetMs(guess);
  return new Date(guess);
}

/** "2026-12-04" → Date o północy UTC (data kalendarzowa dnia obrad, bez strefy). */
export function parseDay(value: string | null | undefined): Date | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!m) return null;
  const year = Number(m[1]);
  if (year < 2000 || year > 2100) return null;
  return new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3])));
}

/** Date (północ UTC) → "YYYY-MM-DD". */
export function formatDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Dzisiejsza data kalendarzowa w Warszawie jako północ UTC. */
export function warsawToday(now: Date = new Date()): Date {
  const parts = Object.fromEntries(dtf.formatToParts(now).map((p) => [p.type, p.value]));
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
}

/** Kolejne dni od `from` do `to` włącznie (daty o północy UTC). */
export function eachDay(from: Date, to: Date): Date[] {
  const out: Date[] = [];
  for (let t = from.getTime(); t <= to.getTime(); t += 86_400_000) out.push(new Date(t));
  return out;
}
