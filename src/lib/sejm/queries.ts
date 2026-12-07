/**
 * Zapytania stron Sejmu (/sejm, /ludzie). Dane pochodzą z publicznego API
 * Sejmu (stenogramy, oficjalne zapisy komisji, oficjalne kontakty posłów,
 * klubów i komisji), więc widzą je wszyscy zalogowani — także rola CLIENT
 * (tylko odczyt). Nigdy nie zwracamy `CommitteeSitting.transcript` (transkrypcja
 * robocza agencji) ani logów importu.
 *
 * `viewer` jest wymagany dla spójności z DAL (src/lib/queries.ts) i na
 * wypadek przyszłego zawężania zakresu.
 */
import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../db";
import type { Viewer } from "../queries";

const EXCERPT_CHARS = 280;

export async function getRecentPlenarySittings(viewer: Viewer, take = 30) {
  void viewer;
  return prisma.plenarySitting.findMany({
    where: { firstDate: { lte: new Date() } },
    orderBy: { number: "desc" },
    take: Math.min(Math.max(take, 1), 200),
    select: {
      id: true,
      number: true,
      title: true,
      dates: true,
      current: true,
      days: {
        orderBy: { date: "asc" },
        select: { date: true, statementsCount: true, videoUrl: true, transcriptPdfUrl: true, _count: { select: { statements: true } } },
      },
    },
  });
}

export type StatementListItem = {
  id: string;
  num: number;
  speakerName: string;
  speakerFunction: string | null;
  club: string | null;
  mpSejmId: number | null;
  startTime: Date | null;
  endTime: Date | null;
  unspoken: boolean;
  rapporteur: boolean;
  agendaItem: string | null;
  textLength: number;
  excerpt: string | null;
  url: string;
  videoUrl: string | null;
};

/** Wypowiedzi jednego dnia obrad (bez pełnej treści — skrót + długość). */
export async function getPlenaryDay(
  viewer: Viewer,
  sittingNumber: number,
  date: Date,
  filters: { club?: string; speaker?: string } = {},
) {
  void viewer;
  const sitting = await prisma.plenarySitting.findFirst({
    where: { number: sittingNumber },
    orderBy: { term: "desc" },
    select: { id: true, term: true, number: true, title: true, dates: true, agendaText: true },
  });
  if (!sitting) return null;
  const day = await prisma.plenaryDay.findUnique({
    where: { sittingId_date: { sittingId: sitting.id, date } },
    select: { id: true, date: true, statementsCount: true, transcriptPdfUrl: true, videoUrl: true, checkedAt: true },
  });
  if (!day) return { sitting, day: null, statements: [] as StatementListItem[], clubs: [] as string[] };

  const conditions: Prisma.Sql[] = [Prisma.sql`s."plenaryDayId" = ${day.id}`];
  if (filters.club) conditions.push(Prisma.sql`s.club = ${filters.club}`);
  if (filters.speaker) conditions.push(Prisma.sql`s."speakerName" ILIKE ${`%${filters.speaker.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}`);

  const statements = await prisma.$queryRaw<StatementListItem[]>`
    SELECT s.id, s.num, s."speakerName", s."speakerFunction", s.club, m."sejmId" AS "mpSejmId",
           s."startTime", s."endTime", s.unspoken, s.rapporteur, s."agendaItem", s."textLength",
           left(s.text, ${EXCERPT_CHARS}) AS excerpt, s.url, s."videoUrl"
    FROM "Statement" s LEFT JOIN "Mp" m ON m.id = s."mpId"
    WHERE ${Prisma.join(conditions, " AND ")}
    ORDER BY s.num ASC`;

  const clubRows = await prisma.statement.findMany({
    where: { plenaryDayId: day.id, club: { not: null } },
    distinct: ["club"],
    select: { club: true },
    orderBy: { club: "asc" },
  });

  return { sitting, day, statements, clubs: clubRows.map((c) => c.club!).filter(Boolean) };
}

/** Pełna wypowiedź z kontekstem (posiedzenie plenarne lub komisja). */
export async function getStatementById(viewer: Viewer, id: string) {
  void viewer;
  return prisma.statement.findUnique({
    where: { id },
    select: {
      id: true,
      source: true,
      num: true,
      date: true,
      speakerName: true,
      speakerFunction: true,
      club: true,
      rapporteur: true,
      secretary: true,
      unspoken: true,
      startTime: true,
      endTime: true,
      agendaItem: true,
      text: true,
      url: true,
      videoUrl: true,
      mp: { select: { sejmId: true, firstLastName: true } },
      plenaryDay: {
        select: { date: true, videoUrl: true, transcriptPdfUrl: true, sitting: { select: { number: true, title: true } } },
      },
      committeeSitting: {
        select: { number: true, date: true, recordPdfUrl: true, videoUrl: true, committee: { select: { code: true, name: true } } },
      },
    },
  });
}

/** Lista posłów + kluby + komisje z telefonami i składami („Numery do komisji”). */
export async function getPeopleOverview(viewer: Viewer, filters: { club?: string; q?: string; showInactive?: boolean } = {}) {
  void viewer;
  const where: Prisma.MpWhereInput = {
    ...(filters.showInactive ? {} : { active: true }),
    ...(filters.club ? { club: filters.club } : {}),
    ...(filters.q
      ? {
          OR: [
            { firstLastName: { contains: filters.q, mode: "insensitive" } },
            { districtName: { contains: filters.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [mps, clubs, committees] = await Promise.all([
    prisma.mp.findMany({
      where,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: {
        sejmId: true,
        firstLastName: true,
        club: true,
        districtNum: true,
        districtName: true,
        email: true,
        active: true,
        _count: { select: { committees: true } },
      },
    }),
    prisma.club.findMany({ orderBy: [{ membersCount: "desc" }, { code: "asc" }] }),
    prisma.committee.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: {
        code: true,
        name: true,
        type: true,
        phone: true,
        members: {
          select: { function: true, club: true, mp: { select: { sejmId: true, firstLastName: true, email: true } } },
          orderBy: [{ function: { sort: "asc", nulls: "last" } }, { mp: { lastName: "asc" } }],
        },
      },
    }),
  ]);
  return { mps, clubs, committees };
}

export async function getMpProfile(viewer: Viewer, sejmId: number, statementsTake = 25) {
  void viewer;
  const mp = await prisma.mp.findFirst({
    where: { sejmId },
    orderBy: { term: "desc" },
    include: {
      committees: {
        orderBy: { committee: { name: "asc" } },
        select: { function: true, joinDate: true, committee: { select: { code: true, name: true, phone: true } } },
      },
      _count: { select: { statements: true } },
    },
  });
  if (!mp) return null;
  const club = mp.club ? await prisma.club.findUnique({ where: { term_code: { term: mp.term, code: mp.club } } }) : null;
  const statements = await prisma.$queryRaw<
    Array<{
      id: string;
      source: "PLENARY" | "COMMITTEE";
      date: Date;
      agendaItem: string | null;
      textLength: number;
      excerpt: string | null;
      sittingNumber: number | null;
      committeeCode: string | null;
      committeeName: string | null;
    }>
  >`
    SELECT s.id, s.source::text AS source, s.date, s."agendaItem", s."textLength", left(s.text, ${EXCERPT_CHARS}) AS excerpt,
           ps.number AS "sittingNumber", c.code AS "committeeCode", c.name AS "committeeName"
    FROM "Statement" s
    LEFT JOIN "PlenaryDay" pd ON pd.id = s."plenaryDayId"
    LEFT JOIN "PlenarySitting" ps ON ps.id = pd."sittingId"
    LEFT JOIN "CommitteeSitting" cs ON cs.id = s."committeeSittingId"
    LEFT JOIN "Committee" c ON c.id = cs."committeeId"
    WHERE s."mpId" = ${mp.id}
    ORDER BY s.date DESC, s."startTime" DESC NULLS LAST, s.seq DESC
    LIMIT ${Math.min(Math.max(statementsTake, 1), 100)}`;
  return { mp, club, statements };
}

/** Oficjalny zapis posiedzenia komisji (bez transkrypcji roboczej agencji). */
export async function getCommitteeSittingRecord(viewer: Viewer, code: string, number: number) {
  void viewer;
  return prisma.committeeSitting.findFirst({
    where: { number, committee: { code } },
    select: {
      id: true,
      number: true,
      date: true,
      agenda: true,
      room: true,
      startTime: true,
      endTime: true,
      videoUrl: true,
      remoteUrl: true,
      recordText: true,
      recordUrl: true,
      recordPdfUrl: true,
      recordFetchedAt: true,
      committee: { select: { code: true, name: true, phone: true } },
      statements: {
        orderBy: { num: "asc" },
        select: { id: true, num: true, speakerName: true, speakerFunction: true, club: true, text: true, mp: { select: { sejmId: true } } },
      },
    },
  });
}

/** Ostatnie posiedzenia komisji z oficjalnym zapisem (strona /sejm). */
export async function getRecentCommitteeRecords(viewer: Viewer, take = 15) {
  void viewer;
  return prisma.committeeSitting.findMany({
    where: { recordFetchedAt: { not: null } },
    orderBy: [{ date: "desc" }, { number: "desc" }],
    take,
    select: {
      number: true,
      date: true,
      committee: { select: { code: true, name: true } },
      _count: { select: { statements: true } },
    },
  });
}

export async function getSearchFilterOptions(viewer: Viewer) {
  void viewer;
  const [clubs, committees] = await Promise.all([
    prisma.club.findMany({ orderBy: { code: "asc" }, select: { code: true, name: true } }),
    prisma.committee.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { code: true, name: true } }),
  ]);
  return { clubs, committees };
}
