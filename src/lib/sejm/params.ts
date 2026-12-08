/**
 * Parsowanie (niezaufanych) parametrów URL stron Sejmu. Niepoprawne wartości
 * są pomijane zamiast powodować błąd 500.
 */
import { firstParam } from "../search-params";
import type { StatementSearchFilters } from "./search";
import { parseDay } from "./time";

type SP = Record<string, string | string[] | undefined>;

const CODE_RE = /^[A-Za-z0-9._ -]{1,30}$/;

export function parsePositiveInt(value: string | undefined | null, max = 1_000_000): number | undefined {
  if (!value || !/^\d{1,9}$/.test(value)) return undefined;
  const n = Number(value);
  return n > 0 && n <= max ? n : undefined;
}

export function parseCode(value: string | undefined): string | undefined {
  return value && CODE_RE.test(value) ? value : undefined;
}

export const SEARCH_PAGE_SIZE = 20;

/** Parametry /sejm/szukaj: q, mowca, posel, klub, zrodlo, komisja, od, do, sort, strona. */
export function parseStatementSearchParams(sp: SP): { q: string; page: number; filters: StatementSearchFilters } {
  const q = (firstParam(sp.q) ?? "").slice(0, 300);
  const page = parsePositiveInt(firstParam(sp.strona), 500) ?? 1;
  const zrodlo = firstParam(sp.zrodlo);
  const from = parseDay(firstParam(sp.od));
  const toDay = parseDay(firstParam(sp.do));
  const filters: StatementSearchFilters = {
    speaker: firstParam(sp.mowca)?.slice(0, 100),
    mpSejmId: parsePositiveInt(firstParam(sp.posel), 100_000),
    club: parseCode(firstParam(sp.klub)),
    source: zrodlo === "plenarne" ? "PLENARY" : zrodlo === "komisje" ? "COMMITTEE" : undefined,
    committeeCode: parseCode(firstParam(sp.komisja)),
    from: from ?? undefined,
    to: toDay ?? undefined,
    sort: firstParam(sp.sort) === "data" ? "date" : "relevance",
    limit: SEARCH_PAGE_SIZE,
    offset: (page - 1) * SEARCH_PAGE_SIZE,
  };
  return { q, page, filters };
}

/** Parametry ścieżki /sejm/[num]/[date]. */
export function parseSittingDayParams(num: string, date: string): { number: number; date: Date } | null {
  const number = parsePositiveInt(num, 10_000);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date) ? parseDay(date) : null;
  if (!number || !d) return null;
  return { number, date: d };
}
