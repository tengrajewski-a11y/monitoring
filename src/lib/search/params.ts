/**
 * Parsowanie parametrów URL wyszukiwarki (/szukaj, /api/search) — niezaufane dane,
 * niepoprawne wartości są pomijane (zamiast błędu 500).
 *
 *   ?q=farmy+wiatrowe&typ=projekt&typ=posiedzenie&zrodlo=SEJM&dziedzina=energetyka-i-klimat
 *   &od=2026-01-01&do=2026-12-31&podobne=item:abc123
 */
import { isDocType, type DocType } from "./types";

export const SEARCH_SOURCES = [
  { value: "SEJM", label: "Sejm RP" },
  { value: "RCL", label: "RCL" },
  { value: "EUR_LEX", label: "EUR-Lex" },
  { value: "KOMISJE", label: "Komisje sejmowe" },
  { value: "MEDIA", label: "Media" },
  { value: "SOCIAL", label: "Social media" },
  { value: "DZIENNIK", label: "Dziennik agencji" },
] as const;

export type SearchPageParams = {
  q: string;
  docTypes: DocType[];
  source?: string;
  domainSlug?: string;
  from?: Date;
  to?: Date;
  similar?: { kind: string; refId: string };
  limit: number;
};

type RawParams = Record<string, string | string[] | undefined>;

function all(v: string | string[] | undefined): string[] {
  if (v === undefined) return [];
  return (Array.isArray(v) ? v : [v]).flatMap((x) => x.split(",")).map((x) => x.trim()).filter(Boolean);
}

function first(v: string | string[] | undefined): string | undefined {
  return all(v)[0];
}

function parseDay(v: string | undefined, endOfDay: boolean): Date | undefined {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function parseSearchParams(sp: RawParams): SearchPageParams {
  // `q` może zawierać przecinki — bierzemy surową pierwszą wartość, bez dzielenia.
  const rawQ = Array.isArray(sp.q) ? sp.q[0] : sp.q;
  const source = first(sp.zrodlo);
  const similarRaw = first(sp.podobne);
  const similarMatch = similarRaw?.match(/^([a-z][a-z0-9-]{0,40}):([A-Za-z0-9_-]{1,64})$/);
  const limit = Number(first(sp.limit));
  return {
    q: (rawQ ?? "").trim().slice(0, 500),
    docTypes: [...new Set(all(sp.typ).filter(isDocType))],
    source: SEARCH_SOURCES.some((s) => s.value === source) ? source : undefined,
    domainSlug: first(sp.dziedzina)?.slice(0, 100),
    from: parseDay(first(sp.od), false),
    to: parseDay(first(sp.do), true),
    similar: similarMatch ? { kind: similarMatch[1], refId: similarMatch[2] } : undefined,
    limit: Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 30,
  };
}
