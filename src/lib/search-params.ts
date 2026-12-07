/**
 * Bezpieczne parsowanie parametrów URL (niezaufane dane) na filtry zapytań.
 */
import { z } from "zod";
import type { ItemFilters } from "./queries";

const SOURCES = ["SEJM", "RCL", "EUR_LEX", "MEDIA"] as const;
const STATUSES = ["NOWY", "W_TOKU", "PRZYJETY", "ODRZUCONY", "OPUBLIKOWANY", "WYCOFANY", "NIEZNANY"] as const;

export function firstParam(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

const sourceSchema = z.enum(SOURCES);
const statusSchema = z.enum(STATUSES);

/** Parametry strony /monitoring (?dziedzina=&zrodlo=&status=&q=). Niepoprawne wartości są pomijane. */
export function parseItemSearchParams(sp: Record<string, string | string[] | undefined>): ItemFilters {
  const source = sourceSchema.safeParse(firstParam(sp.zrodlo));
  const status = statusSchema.safeParse(firstParam(sp.status));
  return {
    domainSlug: firstParam(sp.dziedzina)?.slice(0, 100),
    source: source.success ? source.data : undefined,
    status: status.success ? status.data : undefined,
    q: firstParam(sp.q)?.slice(0, 200),
  };
}
