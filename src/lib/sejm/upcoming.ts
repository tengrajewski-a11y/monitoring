/**
 * Nadchodzące posiedzenia komisji (ekspert S): wszystkie zaplanowane posiedzenia
 * komisji kadencji — porządek obrad, godzina, sala, link do transmisji — tak
 * daleko w przód, jak publikuje je API Sejmu.
 *
 *   ingestUpcomingCommitteeSittings()   // ~60 lekkich zapytań (dni bez posiedzeń → [])
 *
 * Źródło: GET /committees/sittings/{data} dla każdego dnia od dziś do
 * `daysAhead` (domyślnie 60) — a dalej, jeśli w bazie jest posiedzenie
 * zaplanowane później (np. z konektora komisji), aż do niego (maks. 180 dni).
 * Porządki obrad zmieniają się do ostatniej chwili, więc import jest lekki
 * i uruchamiany często: na początku każdego importu (pełny zakres) oraz osobnym
 * zegarem co UPCOMING_SITTINGS_INTERVAL_MINUTES (domyślnie 30 min, najbliższe
 * 21 dni — `scheduler.ts`).
 *
 * Posiedzenie zaplanowane w bazie, którego nie ma już w harmonogramie swojego
 * dnia (odwołane albo przeniesione bez nowej daty), dostaje status NOT_LISTED.
 * Posiedzenia podkomisji (kody typu „ZDR01S”) nie mają rekordów Committee —
 * są tylko liczone (strona Stan danych).
 */
import { prisma } from "../db";
import { withAdvisoryLock } from "../ingest-lock";
import { cleanAgenda, mapSitting, type RawSitting } from "../connectors/komisje";
import { createSejmClient, mapLimit, type SejmClient } from "./api";
import { mapCommitteeSitting, type RawCommitteeSitting } from "./mappers";
import { eachDay, formatDay, warsawToday } from "./time";

export const SEJM_UPCOMING_CONNECTOR = "sejm-upcoming";
export const SEJM_UPCOMING_LOCK_KEY = 727_274_004;
export const UPCOMING_DAYS_AHEAD = 60;
export const UPCOMING_MAX_DAYS_AHEAD = 180;
/** Status nadawany zaplanowanemu posiedzeniu, które zniknęło z harmonogramu dnia. */
export const NOT_LISTED_STATUS = "NOT_LISTED";

const DAY_MS = 86_400_000;

export type UpcomingOptions = {
  term?: number;
  daysAhead?: number;
  /** Wydłuż skan do najdalszego posiedzenia znanego z bazy (domyślnie tak; częsty zegar — nie). */
  extendToKnown?: boolean;
  client?: SejmClient;
  now?: Date;
  skipLock?: boolean;
  concurrency?: number;
};

export type UpcomingSummary = {
  status: "ran" | "busy";
  daysScanned: number;
  lastDay: string | null;
  /** Posiedzenia na listach API (z podkomisjami). */
  listed: number;
  committeeSittings: number;
  subcommitteeSittings: number;
  created: number;
  updated: number;
  notListed: number;
  failedDays: string[];
  requests: number;
  errors: string[];
  durationMs: number;
};

/** Dni do sprawdzenia: od dziś do `daysAhead`, wydłużone do najdalszego znanego posiedzenia (maks. 180 dni). */
export function upcomingDays(today: Date, daysAhead: number, farthestKnown: Date | null): Date[] {
  let end = today.getTime() + Math.max(0, daysAhead) * DAY_MS;
  if (farthestKnown && farthestKnown.getTime() > end) {
    end = Math.min(farthestKnown.getTime(), today.getTime() + UPCOMING_MAX_DAYS_AHEAD * DAY_MS);
  }
  return eachDay(today, new Date(end));
}

/** Zakres pól nadpisywanych przez harmonogram (porządek obrad i szczegóły mogą się zmieniać). */
export function upcomingSittingFields(raw: RawCommitteeSitting) {
  const base = mapCommitteeSitting(raw);
  if (!base) return null;
  // Te same reguły co konektor komisji (data z godziną, porządek z uwagami, link do odtwarzacza).
  const normalized = mapSitting(base.code, raw as RawSitting);
  return {
    code: base.code,
    number: base.number,
    data: {
      date: normalized?.date ?? base.date,
      agenda: cleanAgenda(raw as RawSitting) ?? null,
      remoteUrl: normalized?.remoteUrl ?? null,
      startTime: base.startTime,
      endTime: base.endTime,
      status: base.status,
      closed: base.closed,
      room: base.room,
      videoUrl: base.videoUrl,
    },
  };
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function run(options: UpcomingOptions): Promise<UpcomingSummary> {
  const started = Date.now();
  const now = options.now ?? new Date();
  const term = options.term ?? 10;
  const client = options.client ?? createSejmClient({ term });
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, 4));
  const today = warsawToday(now);
  const summary: UpcomingSummary = {
    status: "ran",
    daysScanned: 0,
    lastDay: null,
    listed: 0,
    committeeSittings: 0,
    subcommitteeSittings: 0,
    created: 0,
    updated: 0,
    notListed: 0,
    failedDays: [],
    requests: 0,
    errors: [],
    durationMs: 0,
  };
  let fatal: string | null = null;

  try {
    const farthest = await prisma.committeeSitting.findFirst({
      where: { date: { gte: today }, isFallback: false },
      orderBy: { date: "desc" },
      select: { date: true },
    });
    const extend = options.extendToKnown !== false;
    const days = upcomingDays(today, options.daysAhead ?? UPCOMING_DAYS_AHEAD, extend ? (farthest?.date ?? null) : null);
    summary.daysScanned = days.length;
    summary.lastDay = days.length ? formatDay(days[days.length - 1]) : null;

    const lists = await mapLimit(days, concurrency, async (d) => {
      try {
        return { day: d, rows: (await client.getJson<RawCommitteeSitting[]>(`/committees/sittings/${formatDay(d)}`)) ?? [] };
      } catch (err) {
        summary.failedDays.push(formatDay(d));
        if (summary.errors.length < 10) summary.errors.push(`Posiedzenia komisji ${formatDay(d)}: ${errMessage(err)}`);
        return { day: d, rows: null };
      }
    });

    const committees = await prisma.committee.findMany({ select: { id: true, code: true } });
    const committeeIdByCode = new Map(committees.map((c) => [c.code, c.id]));
    const seenByDay = new Map<string, Set<string>>();

    for (const { day, rows } of lists) {
      if (!rows) continue;
      const seen = new Set<string>();
      seenByDay.set(formatDay(day), seen);
      for (const raw of Array.isArray(rows) ? rows : []) {
        summary.listed++;
        const s = upcomingSittingFields(raw);
        if (!s) continue;
        const committeeId = committeeIdByCode.get(s.code);
        if (!committeeId) {
          summary.subcommitteeSittings++;
          continue;
        }
        summary.committeeSittings++;
        seen.add(`${committeeId}:${s.number}`);
        const prev = await prisma.committeeSitting.findUnique({
          where: { committeeId_number: { committeeId, number: s.number } },
          select: { id: true },
        });
        if (prev) {
          await prisma.committeeSitting.update({ where: { id: prev.id }, data: { ...s.data, isFallback: false } });
          summary.updated++;
        } else {
          await prisma.committeeSitting.create({ data: { committeeId, number: s.number, ...s.data } });
          summary.created++;
        }
      }
    }

    // Zaplanowane w bazie na sprawdzone dni, ale nieobecne w harmonogramie → odwołane/przeniesione.
    const scannedDays = [...seenByDay.keys()];
    if (scannedDays.length > 0) {
      const planned = await prisma.committeeSitting.findMany({
        where: {
          date: { gte: today, lt: new Date(days[days.length - 1].getTime() + DAY_MS) },
          isFallback: false,
          OR: [{ status: null }, { status: { notIn: ["FINISHED", NOT_LISTED_STATUS] } }],
        },
        select: { id: true, committeeId: true, number: true, date: true },
      });
      for (const p of planned) {
        if (!p.date) continue;
        const seen = seenByDay.get(formatDay(warsawToday(p.date)));
        if (!seen || seen.has(`${p.committeeId}:${p.number}`)) continue;
        await prisma.committeeSitting.update({ where: { id: p.id }, data: { status: NOT_LISTED_STATUS } });
        summary.notListed++;
      }
    }
    if (summary.failedDays.length === days.length && days.length > 0) fatal = "API Sejmu nie zwróciło harmonogramu żadnego dnia";
  } catch (err) {
    fatal = errMessage(err);
  }

  summary.requests = client.requestCount;
  summary.durationMs = Date.now() - started;
  if (fatal) summary.errors.unshift(`Import przerwany: ${fatal}`);
  await prisma.ingestionLog.create({
    data: {
      source: "SEJM",
      connector: SEJM_UPCOMING_CONNECTOR,
      startedAt: new Date(started),
      finishedAt: new Date(),
      status: fatal ? "error" : "success",
      // Zakres skanu i posiedzenia podkomisji (pomijane) — pokazywane na stronie Stan danych.
      mode: summary.lastDay ? `do ${summary.lastDay}; podkomisje: ${summary.subcommitteeSittings}` : null,
      itemsFound: summary.committeeSittings,
      itemsNew: summary.created,
      itemsUpdated: summary.updated,
      errorMessage: summary.errors.length
        ? `${summary.failedDays.length} dni z błędem: ${summary.errors.join(" | ")}`.slice(0, 4000)
        : null,
    },
  });
  return summary;
}

export async function ingestUpcomingCommitteeSittings(options: UpcomingOptions = {}): Promise<UpcomingSummary> {
  if (options.skipLock) return run(options);
  const locked = await withAdvisoryLock(SEJM_UPCOMING_LOCK_KEY, () => run(options));
  if (locked.status === "busy") {
    return {
      status: "busy",
      daysScanned: 0,
      lastDay: null,
      listed: 0,
      committeeSittings: 0,
      subcommitteeSittings: 0,
      created: 0,
      updated: 0,
      notListed: 0,
      failedDays: [],
      requests: 0,
      errors: [],
      durationMs: 0,
    };
  }
  return locked.result;
}
