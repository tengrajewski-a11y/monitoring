/**
 * Stan (kompletność) danych dla /panel-admina/stan-danych: ostatnie przebiegi
 * każdego importu, luki w stenogramach Sejmu, zapisach i harmonogramie komisji
 * oraz w katalogu posłów. Tylko odczyt; luki można ponowić przyciskami strony.
 */
import "server-only";
import { prisma } from "../db";
import { heldImportLocks } from "./import-status";
import { SEJM_PEOPLE_CONNECTOR } from "./people-ingest";
import { NOT_LISTED_STATUS, SEJM_UPCOMING_CONNECTOR } from "./upcoming";
import { formatDay, warsawToday } from "./time";
import { STATUS_WINDOW_DAYS, classifyCommitteeRecord, classifyPlenaryDay, importLabel } from "./data-rules";

export * from "./data-rules";

const DAY_MS = 86_400_000;
/** Pokazujemy najwyżej tyle pozycji w listach luk. */
const LIST_LIMIT = 60;

type LogRow = {
  source: string;
  connector: string | null;
  platform: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  status: string;
  itemsFound: number;
  itemsNew: number;
  errorMessage: string | null;
  mode: string | null;
  lastSuccessAt: Date | null;
  errors7d: bigint;
};

export async function getDataStatus(now = new Date()) {
  const today = warsawToday(now);
  const from = new Date(today.getTime() - STATUS_WINDOW_DAYS * DAY_MS);

  const [locks, logs] = await Promise.all([
    heldImportLocks(),
    prisma.$queryRaw<LogRow[]>`
      SELECT DISTINCT ON (l.source, l.connector, l.platform)
        l.source::text AS source, l.connector, l.platform, l."startedAt", l."finishedAt", l.status,
        l."itemsFound", l."itemsNew", l."errorMessage", l.mode,
        (SELECT max(s."startedAt") FROM "IngestionLog" s
          WHERE s.source = l.source AND s.connector IS NOT DISTINCT FROM l.connector
            AND s.platform IS NOT DISTINCT FROM l.platform AND s.status = 'success') AS "lastSuccessAt",
        (SELECT count(*) FROM "IngestionLog" e
          WHERE e.source = l.source AND e.connector IS NOT DISTINCT FROM l.connector
            AND e.platform IS NOT DISTINCT FROM l.platform AND e.status <> 'success'
            AND e."startedAt" > ${new Date(now.getTime() - 7 * DAY_MS)}) AS "errors7d"
      FROM "IngestionLog" l
      ORDER BY l.source, l.connector, l.platform, l."startedAt" DESC`,
  ]);

  // ── Posłowie, kluby, komisje ─────────────────────────────────────────────
  const [mpsTotal, mpsActive, mpsNoEmail, clubs, committeesActive, members, committeesNoMembers, committeesNoChair, lastPeople] =
    await Promise.all([
      prisma.mp.count(),
      prisma.mp.count({ where: { active: true } }),
      prisma.mp.count({ where: { email: null } }),
      prisma.club.count(),
      prisma.committee.count({ where: { active: true, isFallback: false } }),
      prisma.committeeMember.count(),
      prisma.committee.findMany({
        where: { active: true, members: { none: {} } },
        select: { code: true, name: true, isFallback: true },
        orderBy: { code: "asc" },
      }),
      prisma.committee.findMany({
        where: { active: true, members: { some: {} }, NOT: { members: { some: { function: { startsWith: "przewodnicz" } } } } },
        select: { code: true, name: true },
        orderBy: { code: "asc" },
      }),
      prisma.ingestionLog.findFirst({
        where: { source: "SEJM", connector: SEJM_PEOPLE_CONNECTOR, status: "success" },
        orderBy: { startedAt: "desc" },
        select: { itemsFound: true, startedAt: true, mode: true },
      }),
    ]);

  // ── Posiedzenia plenarne: dni obrad w oknie ──────────────────────────────
  const sittingDates = await prisma.$queryRaw<Array<{ number: number; date: Date }>>`
    SELECT s.number, d AS date FROM "PlenarySitting" s, unnest(s.dates) AS d
    WHERE d >= ${from} AND d < ${today} ORDER BY d DESC`;
  const dayRows = await prisma.$queryRaw<
    Array<{ id: string; date: Date; number: number; statementsCount: number; checkedAt: Date | null; lastError: string | null; statements: bigint; withText: bigint }>
  >`
    SELECT d.id, d.date, s.number, d."statementsCount", d."checkedAt", d."lastError",
      count(st.id) AS statements, count(st.text) AS "withText"
    FROM "PlenaryDay" d
    JOIN "PlenarySitting" s ON s.id = d."sittingId"
    LEFT JOIN "Statement" st ON st."plenaryDayId" = d.id
    WHERE d.date >= ${from} AND d.date < ${today}
    GROUP BY d.id, s.number
    ORDER BY d.date DESC`;
  const dayByKey = new Map(dayRows.map((d) => [`${d.number}:${formatDay(d.date)}`, d]));
  const plenaryDays = sittingDates.map((sd) => {
    const row = dayByKey.get(`${sd.number}:${formatDay(sd.date)}`);
    const statements = Number(row?.statements ?? 0);
    const withText = Number(row?.withText ?? 0);
    const base = {
      sitting: sd.number,
      date: sd.date,
      statementsCount: row?.statementsCount ?? 0,
      statements,
      withText,
      checkedAt: row?.checkedAt ?? null,
      lastError: row?.lastError ?? null,
    };
    return { ...base, status: classifyPlenaryDay(base) };
  });
  const statementsWithoutText = await prisma.statement.count({ where: { source: "PLENARY", text: null, date: { gte: from } } });

  // ── Komisje: oficjalne zapisy (przeszłe posiedzenia w oknie) ─────────────
  const pastSittings = await prisma.committeeSitting.findMany({
    where: { date: { gte: from, lt: today } },
    select: {
      id: true,
      number: true,
      date: true,
      agenda: true,
      closed: true,
      status: true,
      isFallback: true,
      recordFetchedAt: true,
      recordCheckedAt: true,
      recordError: true,
      committee: { select: { code: true, name: true } },
    },
    orderBy: { date: "desc" },
  });
  const records = pastSittings.map((s) => ({ ...s, recordStatus: classifyCommitteeRecord(s, today) }));
  const recordCounts = countBy(records.map((r) => r.recordStatus));

  // ── Komisje: nadchodzące posiedzenia ─────────────────────────────────────
  const [upcoming, lastUpcoming] = await Promise.all([
    prisma.committeeSitting.findMany({
      where: { date: { gte: today } },
      select: {
        id: true,
        number: true,
        date: true,
        startTime: true,
        room: true,
        status: true,
        agenda: true,
        videoUrl: true,
        remoteUrl: true,
        isFallback: true,
        committee: { select: { code: true, name: true } },
      },
      orderBy: { date: "asc" },
    }),
    prisma.ingestionLog.findFirst({
      where: { source: "SEJM", connector: SEJM_UPCOMING_CONNECTOR },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true, status: true, mode: true, itemsFound: true, errorMessage: true },
    }),
  ]);
  const upcomingActive = upcoming.filter((u) => u.status !== NOT_LISTED_STATUS && !u.isFallback);

  return {
    now,
    today,
    windowFrom: from,
    running: [...locks],
    sources: logs.map((l) => ({ ...l, errors7d: Number(l.errors7d), label: importLabel(l.source, l.connector, l.platform) })),
    people: {
      mpsTotal,
      mpsActive,
      mpsNoEmail,
      mpsApi: lastPeople?.itemsFound ?? null,
      lastPeopleAt: lastPeople?.startedAt ?? null,
      lastPeopleMode: lastPeople?.mode ?? null,
      clubs,
      committeesActive,
      members,
      committeesNoMembers,
      committeesNoChair,
    },
    plenary: {
      days: plenaryDays,
      counts: countBy(plenaryDays.map((d) => d.status)),
      statementsWithoutText,
    },
    committeeRecords: {
      total: records.length,
      counts: recordCounts,
      withoutAgenda: records.filter((r) => !r.agenda?.trim()).length,
      fallback: records.filter((r) => r.isFallback).length,
      missing: records.filter((r) => r.recordStatus !== "ok" && r.recordStatus !== "closed").slice(0, LIST_LIMIT),
    },
    upcoming: {
      total: upcomingActive.length,
      committees: new Set(upcomingActive.map((u) => u.committee.code)).size,
      lastDate: upcomingActive.at(-1)?.date ?? null,
      withoutAgenda: upcomingActive.filter((u) => !u.agenda?.trim()).length,
      withoutTime: upcomingActive.filter((u) => !u.startTime).length,
      withoutRoom: upcomingActive.filter((u) => !u.room).length,
      withoutVideo: upcomingActive.filter((u) => !u.videoUrl && !u.remoteUrl).length,
      notListed: upcoming.filter((u) => u.status === NOT_LISTED_STATUS),
      fallback: upcoming.filter((u) => u.isFallback).length,
      lastRun: lastUpcoming,
      next: upcomingActive.slice(0, LIST_LIMIT),
    },
  };
}

export type DataStatus = Awaited<ReturnType<typeof getDataStatus>>;

function countBy<T extends string>(values: T[]): Partial<Record<T, number>> {
  const out: Partial<Record<T, number>> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
}
