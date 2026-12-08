import { describe, expect, it, vi } from "vitest";
import { createSejmClient, mapLimit } from "./api";
import { committeeListDays, daysInWindow, shouldRefreshDay, statementsToFetch } from "./ingest";
import type { StatementMeta } from "./mappers";
import { parseStatementSearchParams, parseSittingDayParams } from "./params";

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const meta = (num: number) => ({ num }) as StatementMeta;

describe("inkrementalność importu", () => {
  it("dzień: nowy / niekompletny / świeży → odśwież; kompletny i ustabilizowany → pomiń", () => {
    expect(shouldRefreshDay(null)).toBe(true);
    const base = { date: day("2026-11-05"), statementsCount: 100, statementsWithText: 100 };
    expect(shouldRefreshDay({ ...base, checkedAt: null })).toBe(true);
    expect(shouldRefreshDay({ ...base, checkedAt: day("2026-11-06") })).toBe(true);
    expect(shouldRefreshDay({ ...base, checkedAt: day("2026-11-20") })).toBe(false);
    expect(shouldRefreshDay({ ...base, statementsWithText: 99, checkedAt: day("2026-11-20") })).toBe(true);
    expect(shouldRefreshDay({ ...base, statementsCount: 0, statementsWithText: 0, checkedAt: day("2026-11-20") })).toBe(true);
  });

  it("pobiera tylko wypowiedzi nowe albo bez treści", () => {
    const existing = new Map([
      [0, { hasText: true }],
      [1, { hasText: false }],
    ]);
    expect(statementsToFetch([meta(0), meta(1), meta(2)], existing).map((m) => m.num)).toEqual([1, 2]);
  });

  it("wybiera dni obrad z okna", () => {
    const dates = [day("2026-10-01"), day("2026-12-01"), day("2026-12-17")];
    expect(daysInWindow(dates, day("2026-11-01"), day("2026-12-07"))).toEqual([day("2026-12-01")]);
  });

  it("listy posiedzeń komisji: pierwszy import całe okno, potem tylko dni niepokryte lub świeże", () => {
    const today = day("2026-12-07");
    expect(committeeListDays(today, 10, null, new Set())).toHaveLength(11);
    const covered = new Set(["2026-11-28", "2026-12-02", "2026-12-05"]);
    const days = committeeListDays(today, 10, new Date("2026-12-06T10:00:00Z"), covered).map((d) => d.toISOString().slice(0, 10));
    expect(days).not.toContain("2026-11-28"); // pokryty i stabilny
    expect(days).not.toContain("2026-12-02");
    expect(days).toContain("2026-11-29"); // niepokryty (np. weekend) — sprawdzany ponownie
    expect(days).toContain("2026-12-05"); // pokryty, ale świeży
  });
});

describe("klient API", () => {
  it("ponawia po 503, zwraca null dla 404, wysyła User-Agent", async () => {
    const calls: Array<{ url: string; ua: string | null }> = [];
    let n = 0;
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, ua: new Headers(init?.headers).get("User-Agent") });
      if (url.endsWith("/missing")) return new Response("", { status: 404 });
      n++;
      return n < 3 ? new Response("", { status: 503 }) : Response.json([{ id: "KO" }]);
    });
    const client = createSejmClient({ fetchImpl, retryDelayMs: 0 });
    expect(await client.getJson("/clubs")).toEqual([{ id: "KO" }]);
    expect(await client.getJson("/missing")).toBeNull();
    expect(calls).toHaveLength(4);
    expect(calls[0].url).toBe("https://api.sejm.gov.pl/sejm/term10/clubs");
    expect(calls[0].ua).toMatch(/^OmnitoringBot/);
  });

  it("nie ponawia błędów 4xx i poddaje się po limicie ponowień", async () => {
    const c400 = createSejmClient({ fetchImpl: async () => new Response("", { status: 400 }), retryDelayMs: 0 });
    await expect(c400.getJson("/x")).rejects.toThrow("HTTP 400");
    const always503 = vi.fn(async () => new Response("", { status: 503 }));
    const c503 = createSejmClient({ fetchImpl: always503, retryDelayMs: 0, retries: 2 });
    await expect(c503.getJson("/x")).rejects.toThrow("HTTP 503");
    expect(always503).toHaveBeenCalledTimes(3);
  });

  it("mapLimit ogranicza współbieżność i zachowuje kolejność", async () => {
    let active = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (x) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return x * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBe(3);
  });
});

describe("parametry URL", () => {
  it("parsuje filtry wyszukiwania i ignoruje śmieci", () => {
    const { q, page, filters } = parseStatementSearchParams({
      q: "atom",
      klub: "KO",
      zrodlo: "komisje",
      od: "2026-11-01",
      do: "zła-data",
      posel: "95",
      strona: "3",
      sort: "data",
    });
    expect(q).toBe("atom");
    expect(page).toBe(3);
    expect(filters).toMatchObject({ club: "KO", source: "COMMITTEE", mpSejmId: 95, sort: "date", offset: 40 });
    expect(filters.from?.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(filters.to).toBeUndefined();
    expect(parseStatementSearchParams({ klub: "<script>", posel: "-1" }).filters).toMatchObject({ club: undefined, mpSejmId: undefined });
  });

  it("parsuje ścieżkę dnia obrad", () => {
    expect(parseSittingDayParams("71", "2026-12-04")).toEqual({ number: 71, date: day("2026-12-04") });
    expect(parseSittingDayParams("x", "2026-12-04")).toBeNull();
    expect(parseSittingDayParams("71", "2026-12-4")).toBeNull();
  });
});
