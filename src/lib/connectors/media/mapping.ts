/**
 * Wspólne, tolerancyjne narzędzia do mapowania odpowiedzi API agregatorów
 * (Composio, Apify) na wzmianki — odczyt pól o różnych nazwach, daty, liczniki.
 */
import type { MediaMetrics } from "../../types";

export type Rec = Record<string, unknown>;

export function isRec(v: unknown): v is Rec {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function str(v: unknown): string | undefined {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

export function num(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
  return undefined;
}

/** Pierwsza niepusta wartość spośród ścieżek (np. "author.name"). */
export function pick(obj: Rec, paths: string[]): unknown {
  for (const path of paths) {
    let cur: unknown = obj;
    for (const key of path.split(".")) {
      cur = isRec(cur) ? cur[key] : undefined;
    }
    if (cur !== undefined && cur !== null && cur !== "") return cur;
  }
  return undefined;
}

/** Czas uniksowy w sekundach lub milisekundach albo tekst ISO → Date. */
export function parseTimestamp(v: unknown): Date | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v === "number" || (typeof v === "string" && /^\d{9,13}(\.\d+)?$/.test(v.trim()))) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return undefined;
    return new Date(n > 1e12 ? n : n * 1000);
  }
  if (typeof v === "string") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  return undefined;
}

/**
 * Daty Serpera bywają względne ("2 hours ago", "3 days ago", "1 week ago") albo
 * w postaci "Dec 5, 2026". Zwraca przybliżoną datę publikacji.
 */
export function parseRelativeDate(input: string | undefined, now: Date): Date | undefined {
  const s = input?.trim().toLowerCase();
  if (!s) return undefined;
  const m = s.match(/^(\d+)\s*(second|sec|minute|min|hour|hr|day|week|month|year)s?\s+ago$/);
  if (m) {
    const n = Number(m[1]);
    const unit = m[2];
    const ms =
      unit.startsWith("sec") ? 1e3 :
      unit.startsWith("min") ? 60e3 :
      unit === "hour" || unit === "hr" ? 3600e3 :
      unit === "day" ? 86400e3 :
      unit === "week" ? 7 * 86400e3 :
      unit === "month" ? 30 * 86400e3 : 365 * 86400e3;
    return new Date(now.getTime() - n * ms);
  }
  if (/^yesterday$/.test(s)) return new Date(now.getTime() - 86400e3);
  const d = new Date(input!.trim());
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function cleanMetrics(m: MediaMetrics): MediaMetrics | undefined {
  const out: MediaMetrics = {};
  for (const [k, v] of Object.entries(m) as [keyof MediaMetrics, number | undefined][]) {
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Hashtag z frazy: "Ministerstwo Zdrowia" -> "ministerstwozdrowia". */
export function toHashtag(phrase: string): string {
  return phrase.replace(/^#/, "").replace(/[^\p{L}\p{N}_]+/gu, "").toLowerCase();
}

