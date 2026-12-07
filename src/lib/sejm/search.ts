/**
 * Wyszukiwanie pełnotekstowe w wypowiedziach (stenogramy plenarne + zapisy
 * komisji) — „kto i kiedy mówił o X”.
 *
 * PostgreSQL FTS bez rozszerzeń: kolumna `Statement.searchVector` =
 * to_tsvector('simple', tekst bez polskich znaków) z indeksem GIN. Składanie
 * znaków (ą→a, ł→l…) robimy w aplikacji (text.ts), więc nie potrzebujemy
 * `unaccent`/`pg_trgm` — działa na każdej instalacji PostgreSQL.
 * Słowa ≥ 4 znaków są dopasowywane prefiksowo (odmiana: „energetyk” → energetyka/-i/-ę),
 * frazy w "cudzysłowie" — dokładnie, w kolejności.
 */
import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../db";
import { buildTsQuery, makeSnippet, parseSearchQuery, type ParsedQuery } from "./text";

export type StatementSearchFilters = {
  /** Fragment imienia/nazwiska mówcy (bez rozróżniania wielkości liter) */
  speaker?: string;
  /** Numer legitymacji posła (MP.sejmId) */
  mpSejmId?: number;
  /** Kod klubu, np. "KO" */
  club?: string;
  from?: Date;
  to?: Date;
  source?: "PLENARY" | "COMMITTEE";
  /** Kod komisji (tylko wypowiedzi z zapisów tej komisji) */
  committeeCode?: string;
  sort?: "relevance" | "date";
  limit?: number;
  offset?: number;
};

export type StatementSearchHit = {
  id: string;
  source: "PLENARY" | "COMMITTEE";
  date: Date;
  num: number;
  speakerName: string;
  speakerFunction: string | null;
  club: string | null;
  mpSejmId: number | null;
  agendaItem: string | null;
  url: string;
  videoUrl: string | null;
  startTime: Date | null;
  rank: number;
  snippet: string;
  /** Kontekst: posiedzenie plenarne albo komisja */
  sittingNumber: number | null;
  sittingTitle: string | null;
  committeeCode: string | null;
  committeeName: string | null;
  committeeSittingNumber: number | null;
};

export type StatementSearchResult = {
  query: ParsedQuery;
  total: number;
  hits: StatementSearchHit[];
};

const MAX_LIMIT = 100;

function filterSql(filters: StatementSearchFilters): Prisma.Sql[] {
  const where: Prisma.Sql[] = [Prisma.sql`s.text IS NOT NULL`];
  if (filters.speaker?.trim()) where.push(Prisma.sql`s."speakerName" ILIKE ${`%${escapeLike(filters.speaker.trim().slice(0, 100))}%`}`);
  if (filters.mpSejmId) where.push(Prisma.sql`m."sejmId" = ${filters.mpSejmId}`);
  if (filters.club?.trim()) where.push(Prisma.sql`s.club = ${filters.club.trim()}`);
  if (filters.from) where.push(Prisma.sql`s.date >= ${filters.from}`);
  if (filters.to) where.push(Prisma.sql`s.date <= ${filters.to}`);
  if (filters.source) where.push(Prisma.sql`s.source = ${filters.source}::"StatementSource"`);
  if (filters.committeeCode?.trim()) where.push(Prisma.sql`c.code = ${filters.committeeCode.trim()}`);
  return where;
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

const JOINS = Prisma.sql`
  LEFT JOIN "Mp" m ON m.id = s."mpId"
  LEFT JOIN "PlenaryDay" pd ON pd.id = s."plenaryDayId"
  LEFT JOIN "PlenarySitting" ps ON ps.id = pd."sittingId"
  LEFT JOIN "CommitteeSitting" cs ON cs.id = s."committeeSittingId"
  LEFT JOIN "Committee" c ON c.id = cs."committeeId"`;

type Row = Omit<StatementSearchHit, "snippet" | "rank"> & { rank: number | null };

/**
 * Wyszukuje wypowiedzi. Puste zapytanie + filtry (np. tylko mówca) = lista
 * wypowiedzi od najnowszych. Bez zapytania i bez filtrów — pusty wynik.
 */
export async function searchStatements(query: string, filters: StatementSearchFilters = {}): Promise<StatementSearchResult> {
  const parsed = parseSearchQuery(query ?? "");
  const tsq = buildTsQuery(parsed);
  const limit = Math.min(Math.max(filters.limit ?? 20, 1), MAX_LIMIT);
  const offset = Math.min(Math.max(filters.offset ?? 0, 0), 10_000);

  const where = filterSql(filters);
  const hasFilters = where.length > 1;
  if (!tsq && !hasFilters) return { query: parsed, total: 0, hits: [] };

  const qFrom = tsq ? Prisma.sql`CROSS JOIN to_tsquery('simple', ${tsq}) q` : Prisma.empty;
  if (tsq) where.push(Prisma.sql`s."searchVector" @@ q`);
  const whereSql = Prisma.join(where, " AND ");
  const rankSql = tsq ? Prisma.sql`ts_rank_cd(s."searchVector", q, 32)` : Prisma.sql`NULL::float4`;
  const orderSql =
    tsq && filters.sort !== "date"
      ? Prisma.sql`ORDER BY rank DESC, s.date DESC, s.seq DESC`
      : Prisma.sql`ORDER BY s.date DESC, s."startTime" DESC NULLS LAST, s.seq DESC`;

  const [rows, countRows] = await Promise.all([
    prisma.$queryRaw<Row[]>`
      SELECT s.id, s.source::text AS source, s.date, s.num, s."speakerName", s."speakerFunction", s.club,
             m."sejmId" AS "mpSejmId", s."agendaItem", s.url, s."videoUrl", s."startTime",
             ${rankSql} AS rank,
             ps.number AS "sittingNumber", ps.title AS "sittingTitle",
             c.code AS "committeeCode", c.name AS "committeeName", cs.number AS "committeeSittingNumber"
      FROM "Statement" s ${qFrom} ${JOINS}
      WHERE ${whereSql}
      ${orderSql}
      LIMIT ${limit} OFFSET ${offset}`,
    prisma.$queryRaw<Array<{ n: bigint }>>`
      SELECT COUNT(*)::bigint AS n FROM "Statement" s ${qFrom} ${JOINS} WHERE ${whereSql}`,
  ]);

  const texts = rows.length
    ? await prisma.statement.findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: { id: true, text: true } })
    : [];
  const textById = new Map(texts.map((t) => [t.id, t.text ?? ""]));

  return {
    query: parsed,
    total: Number(countRows[0]?.n ?? 0),
    hits: rows.map((r) => ({
      ...r,
      rank: Number(r.rank ?? 0),
      snippet: makeSnippet(textById.get(r.id) ?? "", parsed),
    })),
  };
}

export type SpeakerAggregate = {
  speakerName: string;
  club: string | null;
  mpSejmId: number | null;
  statements: number;
  firstDate: Date;
  lastDate: Date;
};

/** „Kto mówił o X”: mówcy z liczbą pasujących wypowiedzi (najaktywniejsi pierwsi). */
export async function searchStatementSpeakers(
  query: string,
  filters: StatementSearchFilters = {},
  take = 15,
): Promise<SpeakerAggregate[]> {
  const parsed = parseSearchQuery(query ?? "");
  const tsq = buildTsQuery(parsed);
  if (!tsq) return [];
  const where = filterSql(filters);
  where.push(Prisma.sql`s."searchVector" @@ q`);
  // Pomijamy przebieg posiedzenia (wypowiedź nr 0 marszałka) i wstęp zapisu komisji — to nie są wypowiedzi jednej osoby.
  where.push(Prisma.sql`s.num > 0`);
  const rows = await prisma.$queryRaw<Array<SpeakerAggregate & { statements: bigint }>>`
    SELECT s."speakerName", MAX(s.club) AS club, MAX(m."sejmId") AS "mpSejmId",
           COUNT(*)::bigint AS statements, MIN(s.date) AS "firstDate", MAX(s.date) AS "lastDate"
    FROM "Statement" s CROSS JOIN to_tsquery('simple', ${tsq}) q ${JOINS}
    WHERE ${Prisma.join(where, " AND ")}
    GROUP BY s."speakerName", COALESCE(s."mpId", '')
    ORDER BY statements DESC, "lastDate" DESC
    LIMIT ${Math.min(Math.max(take, 1), 50)}`;
  return rows.map((r) => ({ ...r, statements: Number(r.statements) }));
}
