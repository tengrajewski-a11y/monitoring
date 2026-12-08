/**
 * Import danych Sejmu (ekspert S): posłowie, kluby, składy komisji, stenogramy
 * posiedzeń plenarnych (wypowiedź po wypowiedzi) oraz oficjalne zapisy
 * przebiegu posiedzeń komisji.
 *
 *   ingestSejmRecords({ sinceDays: 60 })
 *
 * Inkrementalnie:
 *  - dzień obrad, którego stenogram był już kompletny ≥ 10 dni po obradach, nie jest pobierany ponownie,
 *  - z listy wypowiedzi dnia pobierane są tylko wypowiedzi bez treści w bazie,
 *  - listy posiedzeń komisji pobierane są tylko od ostatniego udanego importu (−3 dni),
 *  - zapis komisji, którego jeszcze nie ma (404), jest sprawdzany ponownie najwcześniej po 20 h.
 *
 * Zapisy są idempotentne (upsert po kluczach naturalnych), a przebieg zostaje
 * w IngestionLog (source SEJM, connector "sejm-records").
 */
import { prisma } from "../db";
import { withAdvisoryLock } from "../ingest-lock";
import { createSejmClient, mapLimit, type SejmClient } from "./api";
import {
  buildMpMatcher,
  buildSegmentVideoUrl,
  committeeRecordUrls,
  dayTranscriptPdfUrl,
  mapClub,
  mapCommittee,
  mapCommitteeSitting,
  mapMp,
  mapProceeding,
  mapStatementMeta,
  parseCommitteeRecord,
  parsePlenaryStatementHtml,
  pickPlenaryVideo,
  statementHtmlUrl,
  type RawClub,
  type RawCommittee,
  type RawCommitteeSitting,
  type RawMp,
  type RawProceeding,
  type RawStatementList,
  type RawVideo,
  type StatementMeta,
} from "./mappers";
import { buildSearchDocument, htmlToText } from "./text";
import { eachDay, formatDay, warsawToday } from "./time";

export const SEJM_CONNECTOR = "sejm-records";
/** Osobna blokada doradcza — import Sejmu nie blokuje importu legislacyjnego. */
export const SEJM_INGEST_LOCK_KEY = 727_274_002;
export const CURRENT_TERM = 10;

const DAY_MS = 86_400_000;
/** Po tylu dniach od obrad kompletny stenogram uznajemy za ostateczny. */
export const DAY_SETTLED_AFTER_DAYS = 10;
/** Ponowne sprawdzenie brakującego zapisu komisji najwcześniej po tylu godzinach. */
export const RECORD_RECHECK_HOURS = 20;

export type SejmIngestOptions = {
  /** Okno (w dniach wstecz) dla dni obrad plenarnych i list posiedzeń komisji. Domyślnie 60. */
  sinceDays?: number;
  /** Okno dla oficjalnych zapisów komisji (publikowane z opóźnieniem ~2–4 tyg.). Domyślnie max(sinceDays, 90). */
  recordWindowDays?: number;
  term?: number;
  /** Współbieżność zapytań (maks. 4). */
  concurrency?: number;
  /** Etapy importu (domyślnie wszystkie). */
  people?: boolean;
  plenary?: boolean;
  committees?: boolean;
  /** Limit pobrań treści w jednym przebiegu (bezpiecznik). */
  maxFetches?: number;
  /** Bez blokady doradczej (np. gdy wywołujący już ją trzyma). */
  skipLock?: boolean;
  client?: SejmClient;
  now?: Date;
  log?: (message: string) => void;
};

export type SejmIngestSummary = {
  status: "ran" | "busy";
  mps: number;
  clubs: number;
  committees: number;
  committeeMembers: number;
  plenarySittings: number;
  plenaryDaysChecked: number;
  plenaryDaysSkipped: number;
  statementsListed: number;
  statementsFetched: number;
  statementsNew: number;
  committeeSittings: number;
  committeeRecordsChecked: number;
  committeeRecordsNew: number;
  committeeStatements: number;
  searchVectorsBackfilled: number;
  requests: number;
  errors: string[];
  durationMs: number;
};

function emptySummary(): SejmIngestSummary {
  return {
    status: "ran",
    mps: 0,
    clubs: 0,
    committees: 0,
    committeeMembers: 0,
    plenarySittings: 0,
    plenaryDaysChecked: 0,
    plenaryDaysSkipped: 0,
    statementsListed: 0,
    statementsFetched: 0,
    statementsNew: 0,
    committeeSittings: 0,
    committeeRecordsChecked: 0,
    committeeRecordsNew: 0,
    committeeStatements: 0,
    searchVectorsBackfilled: 0,
    requests: 0,
    errors: [],
    durationMs: 0,
  };
}

// --- Czyste reguły inkrementalności (testowane jednostkowo) -------------------------

export type DayState = {
  date: Date;
  checkedAt: Date | null;
  statementsCount: number;
  statementsWithText: number;
};

/** Czy dzień obrad trzeba (ponownie) sprawdzić w API? */
export function shouldRefreshDay(day: DayState | null): boolean {
  if (!day || !day.checkedAt) return true;
  if (day.statementsCount === 0) return true;
  if (day.statementsWithText < day.statementsCount) return true;
  const settled = day.checkedAt.getTime() - day.date.getTime() >= DAY_SETTLED_AFTER_DAYS * DAY_MS;
  return !settled;
}

/** Numery wypowiedzi z listy API, których treść trzeba pobrać (nowe albo bez tekstu). */
export function statementsToFetch(listed: StatementMeta[], existing: Map<number, { hasText: boolean }>): StatementMeta[] {
  return listed.filter((s) => !existing.get(s.num)?.hasText);
}

/** Dni obrad (z dat posiedzeń) mieszczące się w oknie [od, do]. */
export function daysInWindow(dates: Date[], from: Date, to: Date): Date[] {
  return dates.filter((d) => d.getTime() >= from.getTime() && d.getTime() <= to.getTime());
}

/**
 * Dni, dla których pobieramy listy posiedzeń komisji: całe okno `sinceDays`,
 * z pominięciem dni już „pokrytych” (mamy z nich posiedzenia z naszego importu),
 * które były co najmniej 3 dni przed ostatnim udanym importem — ich lista się już nie zmienia.
 */
export function committeeListDays(today: Date, sinceDays: number, lastSuccess: Date | null, coveredDays: Set<string>): Date[] {
  const windowStart = new Date(today.getTime() - sinceDays * DAY_MS);
  const all = eachDay(windowStart, today);
  if (!lastSuccess) return all;
  const stableBefore = Date.UTC(lastSuccess.getUTCFullYear(), lastSuccess.getUTCMonth(), lastSuccess.getUTCDate()) - 3 * DAY_MS;
  return all.filter((d) => d.getTime() >= stableBefore || !coveredDays.has(formatDay(d)));
}

// --- Indeks pełnotekstowy ----------------------------------------------------------

export async function updateSearchVector(
  id: string,
  parts: { speakerName: string; speakerFunction?: string | null; club?: string | null; agendaItem?: string | null; text?: string | null },
): Promise<void> {
  const doc = buildSearchDocument([parts.speakerFunction, parts.speakerName, parts.club, parts.agendaItem, parts.text]);
  await prisma.$executeRaw`UPDATE "Statement" SET "searchVector" = to_tsvector('simple', ${doc}) WHERE id = ${id}`;
}

/** Uzupełnia brakujące wektory (np. po przerwanym imporcie). */
export async function backfillSearchVectors(limit = 2000): Promise<number> {
  const rows = await prisma.$queryRaw<
    Array<{ id: string; speakerName: string; speakerFunction: string | null; club: string | null; agendaItem: string | null; text: string }>
  >`SELECT id, "speakerName", "speakerFunction", club, "agendaItem", text FROM "Statement"
    WHERE text IS NOT NULL AND "searchVector" IS NULL ORDER BY seq LIMIT ${limit}`;
  for (const r of rows) await updateSearchVector(r.id, r);
  return rows.length;
}

/** Czy rekord w bazie ma już te same wartości pól (daty porównywane po czasie)? */
export function sameFields(prev: object, next: object): boolean {
  const p = prev as Record<string, unknown>;
  return Object.entries(next).every(([k, v]) => {
    const a = p[k];
    if (a instanceof Date || v instanceof Date) {
      return (a instanceof Date ? a.getTime() : a ?? null) === (v instanceof Date ? v.getTime() : v ?? null);
    }
    return (a ?? null) === (v ?? null);
  });
}

// --- Etap 1: posłowie, kluby, komisje i ich składy ----------------------------------

async function ingestPeople(client: SejmClient, term: number, now: Date, summary: SejmIngestSummary) {
  // Każda lista osobno — awaria jednego endpointu (API Sejmu bywa chwilowo 503) nie blokuje pozostałych.
  const safe = async <T,>(label: string, path: string): Promise<T | null> => {
    try {
      return await client.getJson<T>(path);
    } catch (err) {
      summary.errors.push(`${label}: ${errMessage(err)}`);
      return null;
    }
  };
  const rawClubs = await safe<RawClub[]>("Kluby", "/clubs");
  const rawMps = await safe<RawMp[]>("Posłowie", "/MP");
  const rawCommittees = await safe<RawCommittee[]>("Komisje", "/committees");

  for (const club of (rawClubs ?? []).map(mapClub)) {
    if (!club) continue;
    await prisma.club.upsert({
      where: { term_code: { term, code: club.code } },
      create: { term, ...club },
      update: { ...club },
    });
    summary.clubs++;
  }

  // Zapisujemy tylko rekordy, które się zmieniły (≈1500 upsertów na każdy import byłoby zbędnie wolne).
  const existingMps = await prisma.mp.findMany({ where: { term } });
  const existingBySejmId = new Map(existingMps.map((m) => [m.sejmId, m]));
  const mpIdBySejmId = new Map<number, string>(existingMps.map((m) => [m.sejmId, m.id]));
  for (const mp of (rawMps ?? []).map((m) => mapMp(m, term))) {
    if (!mp) continue;
    summary.mps++;
    const prev = existingBySejmId.get(mp.sejmId);
    if (prev && sameFields(prev, mp)) continue;
    const saved = await prisma.mp.upsert({
      where: { term_sejmId: { term, sejmId: mp.sejmId } },
      create: { term, ...mp },
      update: { ...mp },
      select: { id: true },
    });
    mpIdBySejmId.set(mp.sejmId, saved.id);
  }

  for (const committee of (rawCommittees ?? []).map((c) => mapCommittee(c, now))) {
    if (!committee) continue;
    const { members, active, ...fields } = committee;
    const saved = await prisma.committee.upsert({
      where: { code: committee.code },
      // Komisję zakłada zwykle konektor komisji (src/lib/connectors/komisje.ts); tu tylko uzupełniamy dane kontaktowe.
      create: { ...fields, active },
      update: { name: fields.name, nameGenitive: fields.nameGenitive, type: fields.type, scope: fields.scope, phone: fields.phone },
      select: { id: true },
    });
    summary.committees++;

    const currentMembers = await prisma.committeeMember.findMany({
      where: { committeeId: saved.id },
      select: { mpId: true, function: true, club: true, joinDate: true },
    });
    const currentByMp = new Map(currentMembers.map((m) => [m.mpId, m]));
    const keepMpIds: string[] = [];
    for (const m of members) {
      const mpId = mpIdBySejmId.get(m.sejmId);
      if (!mpId) continue;
      keepMpIds.push(mpId);
      summary.committeeMembers++;
      const prev = currentByMp.get(mpId);
      if (prev && sameFields(prev, { function: m.function, club: m.club, joinDate: m.joinDate })) continue;
      await prisma.committeeMember.upsert({
        where: { committeeId_mpId: { committeeId: saved.id, mpId } },
        create: { committeeId: saved.id, mpId, function: m.function, club: m.club, joinDate: m.joinDate },
        update: { function: m.function, club: m.club, joinDate: m.joinDate },
      });
    }
    // Skład bieżący — usuwamy osoby, których API już nie wymienia (tylko gdy API podało skład).
    if (members.length > 0) {
      await prisma.committeeMember.deleteMany({ where: { committeeId: saved.id, mpId: { notIn: keepMpIds } } });
    }
  }
}

async function loadMpLookup(term: number) {
  const mps = await prisma.mp.findMany({
    where: { term },
    select: { id: true, sejmId: true, firstName: true, lastName: true, club: true },
  });
  return {
    bySejmId: new Map(mps.map((m) => [m.sejmId, m])),
    matchName: buildMpMatcher(mps),
  };
}

// --- Etap 2: posiedzenia plenarne i stenogramy --------------------------------------

async function ingestPlenary(
  client: SejmClient,
  opts: { term: number; today: Date; sinceDays: number; concurrency: number; maxFetches: number; now: Date },
  summary: SejmIngestSummary,
) {
  const { term, today, sinceDays, concurrency, now } = opts;
  const raw = await client.getJson<RawProceeding[]>("/proceedings");
  const proceedings = (raw ?? []).map(mapProceeding).filter((p): p is NonNullable<typeof p> => p !== null);
  const mpLookup = await loadMpLookup(term);
  const windowFrom = new Date(today.getTime() - sinceDays * DAY_MS);
  let fetchBudget = opts.maxFetches;

  for (const p of proceedings) {
    const sitting = await prisma.plenarySitting.upsert({
      where: { term_number: { term, number: p.number } },
      create: { term, number: p.number, title: p.title, dates: p.dates, firstDate: p.dates[0] ?? null, agendaText: p.agendaText, current: p.current },
      update: { title: p.title, dates: p.dates, firstDate: p.dates[0] ?? null, agendaText: p.agendaText, current: p.current },
      select: { id: true },
    });
    summary.plenarySittings++;

    for (const date of daysInWindow(p.dates, windowFrom, today)) {
      const dayStr = formatDay(date);
      const day = await prisma.plenaryDay.upsert({
        where: { sittingId_date: { sittingId: sitting.id, date } },
        create: { sittingId: sitting.id, date },
        update: {},
        select: { id: true, date: true, checkedAt: true, statementsCount: true },
      });
      const existingRows = await prisma.statement.findMany({
        where: { plenaryDayId: day.id },
        select: { id: true, num: true, text: true },
      });
      const existing = new Map(existingRows.map((r) => [r.num, { hasText: r.text !== null }]));
      const withText = existingRows.filter((r) => r.text !== null).length;

      if (!shouldRefreshDay({ ...day, statementsWithText: withText })) {
        summary.plenaryDaysSkipped++;
        continue;
      }
      summary.plenaryDaysChecked++;

      let list: RawStatementList | null;
      try {
        list = await client.getJson<RawStatementList>(`/proceedings/${p.number}/${dayStr}/transcripts`);
      } catch (err) {
        summary.errors.push(`Lista wypowiedzi ${p.number}/${dayStr}: ${errMessage(err)}`);
        continue;
      }
      const metas = (list?.statements ?? []).map(mapStatementMeta).filter((m): m is StatementMeta => m !== null);
      summary.statementsListed += metas.length;

      let streamUrl: string | null = null;
      let playerUrl: string | null = null;
      try {
        const videos = (await client.getJson<RawVideo[]>(`/videos/${dayStr}`)) ?? [];
        const v = pickPlenaryVideo(videos);
        streamUrl = v?.videoLink ?? null;
        playerUrl = v?.playerLink ?? null;
      } catch (err) {
        summary.errors.push(`Wideo ${dayStr}: ${errMessage(err)}`);
      }

      const toFetch = statementsToFetch(metas, existing).slice(0, Math.max(0, fetchBudget));
      fetchBudget -= toFetch.length;

      await mapLimit(toFetch, concurrency, async (meta) => {
        const url = statementHtmlUrl(term, p.number, dayStr, meta.num);
        let parsed: { agendaItem: string | null; text: string } | null = null;
        try {
          const html = await client.getText(url);
          if (html) parsed = parsePlenaryStatementHtml(html);
          summary.statementsFetched++;
        } catch (err) {
          summary.errors.push(`Wypowiedź ${p.number}/${dayStr}/${meta.num}: ${errMessage(err)}`);
        }
        const mp = meta.sejmMemberId ? mpLookup.bySejmId.get(meta.sejmMemberId) : undefined;
        const data = {
          speakerName: meta.speakerName,
          speakerFunction: meta.speakerFunction,
          club: mp?.club ?? null,
          mpId: mp?.id ?? null,
          rapporteur: meta.rapporteur,
          secretary: meta.secretary,
          unspoken: meta.unspoken,
          startTime: meta.startTime,
          endTime: meta.endTime,
          url,
          videoUrl: buildSegmentVideoUrl(streamUrl, meta.startTime, meta.endTime),
          ...(parsed ? { agendaItem: parsed.agendaItem, text: parsed.text, textLength: parsed.text.length } : {}),
        };
        const saved = await prisma.statement.upsert({
          where: { plenaryDayId_num: { plenaryDayId: day.id, num: meta.num } },
          create: { source: "PLENARY", term, plenaryDayId: day.id, num: meta.num, date, ...data },
          update: data,
          select: { id: true },
        });
        if (!existing.has(meta.num)) summary.statementsNew++;
        if (parsed) await updateSearchVector(saved.id, { ...data, agendaItem: parsed.agendaItem, text: parsed.text });
      });

      await prisma.plenaryDay.update({
        where: { id: day.id },
        data: {
          statementsCount: metas.length,
          transcriptPdfUrl: metas.length ? dayTranscriptPdfUrl(term, p.number, dayStr) : null,
          videoUrl: playerUrl,
          videoStreamUrl: streamUrl,
          checkedAt: now,
        },
      });
    }
  }
}

// --- Etap 3: posiedzenia komisji i oficjalne zapisy ---------------------------------

async function ingestCommitteeSittings(
  client: SejmClient,
  opts: { term: number; today: Date; sinceDays: number; recordWindowDays: number; concurrency: number; maxFetches: number; now: Date; lastSuccess: Date | null },
  summary: SejmIngestSummary,
) {
  const { term, today, concurrency, now } = opts;
  const committees = await prisma.committee.findMany({ select: { id: true, code: true } });
  const committeeIdByCode = new Map(committees.map((c) => [c.code, c.id]));

  const windowStart = new Date(today.getTime() - opts.sinceDays * DAY_MS);
  const covered = await prisma.committeeSitting.findMany({
    where: { date: { gte: windowStart }, status: { not: null } },
    select: { date: true },
    distinct: ["date"],
  });
  const coveredDays = new Set(covered.filter((c) => c.date).map((c) => formatDay(c.date!)));
  const days = committeeListDays(today, opts.sinceDays, opts.lastSuccess, coveredDays);
  const lists = await mapLimit(days, concurrency, async (d) => {
    try {
      return (await client.getJson<RawCommitteeSitting[]>(`/committees/sittings/${formatDay(d)}`)) ?? [];
    } catch (err) {
      summary.errors.push(`Posiedzenia komisji ${formatDay(d)}: ${errMessage(err)}`);
      return [];
    }
  });

  for (const raw of lists.flat()) {
    const s = mapCommitteeSitting(raw);
    if (!s) continue;
    // Podkomisje (np. "ENM05S") nie mają własnych rekordów Committee — pomijamy.
    const committeeId = committeeIdByCode.get(s.code);
    if (!committeeId) continue;
    const extra = { startTime: s.startTime, endTime: s.endTime, status: s.status, closed: s.closed, room: s.room, videoUrl: s.videoUrl };
    await prisma.committeeSitting.upsert({
      where: { committeeId_number: { committeeId, number: s.number } },
      create: { committeeId, number: s.number, date: s.date, agenda: s.agenda, remoteUrl: s.videoUrl, ...extra },
      // Pola date/agenda/remoteUrl należą do konektora komisji — nie nadpisujemy ich.
      update: extra,
    });
    // Brakującą datę (np. posiedzenie dodane ręcznie) uzupełniamy — bez nadpisywania istniejącej.
    if (s.date) {
      await prisma.committeeSitting.updateMany({ where: { committeeId, number: s.number, date: null }, data: { date: s.date } });
    }
    summary.committeeSittings++;
  }

  // Oficjalne zapisy: posiedzenia z okna, bez zapisu, niesprawdzane w ostatnich 20 h.
  const recordFrom = new Date(today.getTime() - opts.recordWindowDays * DAY_MS);
  const candidates = await prisma.committeeSitting.findMany({
    where: {
      date: { gte: recordFrom, lt: today },
      recordFetchedAt: null,
      closed: false,
      OR: [{ recordCheckedAt: null }, { recordCheckedAt: { lt: new Date(now.getTime() - RECORD_RECHECK_HOURS * 3_600_000) } }],
    },
    select: { id: true, number: true, date: true, agenda: true, committee: { select: { code: true } } },
    orderBy: { date: "desc" },
    take: Math.max(0, opts.maxFetches),
  });

  const mpLookup = await loadMpLookup(term);

  await mapLimit(candidates, concurrency, async (sitting) => {
    const urls = committeeRecordUrls(term, sitting.committee.code, sitting.number);
    let html: string | null;
    try {
      html = await client.getText(urls.html);
    } catch (err) {
      summary.errors.push(`Zapis ${sitting.committee.code}/${sitting.number}: ${errMessage(err)}`);
      return;
    }
    summary.committeeRecordsChecked++;
    if (!html || !html.trim()) {
      await prisma.committeeSitting.update({ where: { id: sitting.id }, data: { recordCheckedAt: now } });
      return;
    }
    const record = parseCommitteeRecord(html);
    const agendaContext = sitting.agenda ? htmlToText(sitting.agenda).slice(0, 1000) : null;
    const date = sitting.date ?? today;

    const created = await prisma.$transaction(async (tx) => {
      await tx.committeeSitting.update({
        where: { id: sitting.id },
        data: { recordText: record.text, recordUrl: urls.html, recordPdfUrl: urls.pdf, recordFetchedAt: now, recordCheckedAt: now },
      });
      await tx.statement.deleteMany({ where: { committeeSittingId: sitting.id } });
      return tx.statement.createManyAndReturn({
        data: record.utterances.map((u) => {
          const mp = u.club || /pose[łl]/i.test(u.speakerFunction ?? "") ? mpLookup.matchName(u.speakerName, u.club) : null;
          return {
            source: "COMMITTEE" as const,
            term,
            committeeSittingId: sitting.id,
            num: u.num,
            date,
            speakerName: u.speakerName,
            speakerFunction: u.speakerFunction,
            club: u.club ?? mp?.club ?? null,
            mpId: mp?.id ?? null,
            agendaItem: agendaContext,
            text: u.text,
            textLength: u.text.length,
            url: urls.html,
          };
        }),
        select: { id: true, speakerName: true, speakerFunction: true, club: true, agendaItem: true, text: true },
      });
    });
    for (const st of created) await updateSearchVector(st.id, st);
    summary.committeeRecordsNew++;
    summary.committeeStatements += created.length;
  });
}

// --- Punkt wejścia ----------------------------------------------------------------

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function ingestSejmRecords(options: SejmIngestOptions = {}): Promise<SejmIngestSummary> {
  const run = async () => runIngest(options);
  if (options.skipLock) return run();
  const locked = await withAdvisoryLock(SEJM_INGEST_LOCK_KEY, run);
  if (locked.status === "busy") return { ...emptySummary(), status: "busy" };
  return locked.result;
}

async function runIngest(options: SejmIngestOptions): Promise<SejmIngestSummary> {
  const started = Date.now();
  const now = options.now ?? new Date();
  const term = options.term ?? CURRENT_TERM;
  const sinceDays = Math.max(1, Math.min(options.sinceDays ?? 60, 3650));
  const recordWindowDays = Math.max(sinceDays, options.recordWindowDays ?? 90);
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, 4));
  const maxFetches = options.maxFetches ?? 20_000;
  const client = options.client ?? createSejmClient({ term });
  const log = options.log ?? (() => undefined);
  const today = warsawToday(now);
  const summary = emptySummary();

  const lastSuccess = await prisma.ingestionLog.findFirst({
    where: { source: "SEJM", connector: SEJM_CONNECTOR, status: "success", errorMessage: null },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true },
  });

  // Etapy niezależne: błąd jednego (np. chwilowa niedostępność API) nie przerywa kolejnych.
  const failedStages: string[] = [];
  const stage = async (name: string, enabled: boolean, fn: () => Promise<void>) => {
    if (!enabled) return;
    log(`${name}…`);
    try {
      await fn();
    } catch (err) {
      failedStages.push(name);
      summary.errors.unshift(`Etap „${name}” przerwany: ${errMessage(err)}`);
    }
  };

  await stage("Posłowie, kluby i składy komisji", options.people !== false, () => ingestPeople(client, term, now, summary));
  await stage(`Posiedzenia plenarne (ostatnie ${sinceDays} dni)`, options.plenary !== false, () =>
    ingestPlenary(client, { term, today, sinceDays, concurrency, maxFetches, now }, summary),
  );
  await stage(`Posiedzenia komisji i oficjalne zapisy (zapisy: ostatnie ${recordWindowDays} dni)`, options.committees !== false, () =>
    ingestCommitteeSittings(
      client,
      { term, today, sinceDays, recordWindowDays, concurrency, maxFetches, now, lastSuccess: lastSuccess?.startedAt ?? null },
      summary,
    ),
  );
  await stage("Uzupełnianie indeksu pełnotekstowego", true, async () => {
    summary.searchVectorsBackfilled = await backfillSearchVectors();
  });

  summary.requests = client.requestCount;
  summary.durationMs = Date.now() - started;

  const errorParts = summary.errors.slice(0, 20);
  await prisma.ingestionLog.create({
    data: {
      source: "SEJM",
      connector: SEJM_CONNECTOR,
      startedAt: new Date(started),
      finishedAt: new Date(),
      status: failedStages.length ? "error" : "success",
      itemsFound: summary.statementsListed + summary.committeeRecordsChecked,
      itemsNew: summary.statementsNew + summary.committeeRecordsNew,
      itemsUpdated: Math.max(0, summary.statementsFetched - summary.statementsNew),
      errorMessage: errorParts.length
        ? `${summary.errors.length} błędów: ${errorParts.join(" | ")}`.slice(0, 4000)
        : null,
    },
  });

  return summary;
}
