import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { hasTestDb, prisma, resetDb } from "./helpers";
import { createSejmClient } from "../../src/lib/sejm/api";
import { ingestSejmRecords } from "../../src/lib/sejm/ingest";
import { searchStatements, searchStatementSpeakers } from "../../src/lib/sejm/search";
import { listStatementsForIndexing } from "../../src/lib/sejm/indexing";

const FX = path.resolve(__dirname, "../../src/lib/sejm/__fixtures__");
const fx = (name: string) => readFileSync(path.join(FX, name), "utf8");
const API = "https://api.sejm.gov.pl/sejm/term10";

/** Fałszywe API Sejmu na prawdziwych (przyciętych) odpowiedziach. */
function fakeApi() {
  const hits: string[] = [];
  const routes: Record<string, () => string> = {
    "/clubs": () => fx("clubs.json"),
    "/MP": () => fx("mp-list.json"),
    "/committees": () => fx("committees.json"),
    "/proceedings": () => fx("proceedings.json"),
    "/proceedings/71/2026-12-04/transcripts": () => fx("transcripts-71-2026-12-04.json"),
    "/videos/2026-12-04": () => fx("videos-2026-12-04.json"),
    "/committees/sittings/2026-12-03": () => fx("committee-sittings-2026-12-03.json"),
    "/committees/ESK/sittings/146/html": () => fx("committee-record-ESK-135.html"),
  };
  const fetchImpl = async (url: string) => {
    hits.push(url);
    const p = url.replace(API, "");
    const route = routes[p];
    if (route) return new Response(route(), { status: 200 });
    const m = /^\/proceedings\/71\/2026-12-04\/transcripts\/(\d+)$/.exec(p);
    if (m) return new Response(fx(m[1] === "0" ? "statement-71-2026-12-04-000.html" : "statement-71-2026-12-04-002.html"));
    if (p.startsWith("/committees/sittings/")) return Response.json([]);
    return new Response("", { status: 404 });
  };
  return { hits, client: createSejmClient({ fetchImpl, retryDelayMs: 0 }) };
}

const NOW = new Date("2026-12-07T12:00:00Z");

/** Fixture'y są przycięte (6 posłów), a składy komisji wymieniają więcej osób — to jedyny oczekiwany komunikat. */
const realErrors = (errors: string[]) => errors.filter((e) => !/członków komisji bez rekordu posła/.test(e));

describe.skipIf(!hasTestDb)("import Sejmu (ingestSejmRecords) — idempotencja i inkrementalność", () => {
  let first: Awaited<ReturnType<typeof ingestSejmRecords>>;
  let second: Awaited<ReturnType<typeof ingestSejmRecords>>;
  let secondHits: string[];

  beforeAll(async () => {
    await resetDb();
    // Transkrypcja agencji (Whisper) na posiedzeniu, które dostanie też oficjalny zapis — nie może zostać nadpisana.
    await prisma.committee.create({
      data: { code: "ESK", name: "Komisja ESK", sittings: { create: [{ number: 146, transcript: "Transkrypcja agencji" }] } },
    });
    const a = fakeApi();
    first = await ingestSejmRecords({ sinceDays: 10, now: NOW, client: a.client, skipLock: true });
    const b = fakeApi();
    second = await ingestSejmRecords({ sinceDays: 10, now: NOW, client: b.client, skipLock: true });
    secondHits = b.hits;
  });

  it("pierwszy import zapisuje posłów, kluby, składy komisji, wypowiedzi i zapis komisji", async () => {
    expect(realErrors(first.errors)).toEqual([]);
    expect(first).toMatchObject({ mps: 6, clubs: 3, statementsNew: 6, committeeRecordsNew: 1 });
    expect(await prisma.mp.count()).toBe(6);
    expect(await prisma.club.count()).toBe(3);
    // Członkowie komisji — tylko posłowie obecni w bazie (Suski z ESK).
    expect(await prisma.committeeMember.count()).toBe(1);
    const st = await prisma.statement.findMany({ where: { source: "PLENARY" }, orderBy: { num: "asc" }, include: { mp: true } });
    expect(st).toHaveLength(6);
    expect(st[2]).toMatchObject({ speakerName: "Anna Gembicka", club: "PiS" });
    expect(st[2].mp?.sejmId).toBe(95);
    expect(st[2].text).toMatch(/^Panie Marszałku!/);
    expect(st[2].videoUrl).toContain("playlist.m3u8");
    const day = await prisma.plenaryDay.findFirstOrThrow({ where: { date: new Date("2026-12-04T00:00:00Z") } });
    expect(day).toMatchObject({ statementsCount: 6 });
    expect(day.transcriptPdfUrl).toMatch(/transcripts\/pdf$/);
  });

  it("oficjalny zapis komisji jest zapisany obok transkrypcji agencji (bez jej nadpisania)", async () => {
    const sitting = await prisma.committeeSitting.findFirstOrThrow({ where: { number: 146 }, include: { statements: true } });
    expect(sitting.transcript).toBe("Transkrypcja agencji");
    expect(sitting.recordText).toContain("Otwieram wspólne posiedzenie");
    expect(sitting.recordUrl).toBe(`${API}/committees/ESK/sittings/146/html`);
    expect(sitting.statements.length).toBeGreaterThan(5);
    const suski = sitting.statements.find((s) => s.speakerName === "Marek Suski");
    expect(suski?.mpId).not.toBeNull();
    expect(sitting.status).toBe("FINISHED");
  });

  it("ponowny import niczego nie duplikuje i nie pobiera ponownie treści", async () => {
    expect(realErrors(second.errors)).toEqual([]);
    expect(second.statementsNew).toBe(0);
    expect(second.statementsFetched).toBe(0);
    expect(secondHits.filter((u) => /transcripts\/\d+$/.test(u))).toEqual([]);
    expect(secondHits.filter((u) => u.endsWith("/html"))).toEqual([]);
    expect(await prisma.statement.count({ where: { source: "PLENARY" } })).toBe(6);
    const committeeStatements = await prisma.statement.count({ where: { source: "COMMITTEE" } });
    expect(committeeStatements).toBe(first.committeeStatements);
    expect(await prisma.mp.count()).toBe(6);
    expect(await prisma.ingestionLog.count({ where: { connector: "sejm-records", status: "success" } })).toBe(2);
  });

  it("wyszukiwanie pełnotekstowe: bez ogonków, z odmianą, z filtrami", async () => {
    const r = await searchStatements("mercosur rolnikow");
    expect(r.total).toBeGreaterThan(0);
    expect(r.hits.map((h) => h.speakerName)).toContain("Anna Gembicka");
    expect(r.hits[0].snippet.toLowerCase()).toContain("mercosur");

    expect((await searchStatements("energochłonnych", { source: "COMMITTEE" })).total).toBeGreaterThan(0);
    expect((await searchStatements("energochłonnych", { source: "PLENARY" })).total).toBe(0);
    expect((await searchStatements("Mercosur", { club: "KO" })).hits.every((h) => h.club === "KO")).toBe(true);
    expect((await searchStatements('"wotum nieufności"', { mpSejmId: 95 })).total).toBeGreaterThan(0);

    const speakers = await searchStatementSpeakers("Mercosur");
    expect(speakers.map((s) => s.speakerName)).toContain("Anna Gembicka");
    expect((await searchStatements("")).total).toBe(0);
  });

  it("eksport do indeksowania z kursorem", async () => {
    const page1 = await listStatementsForIndexing(null, { take: 3 });
    expect(page1.items).toHaveLength(3);
    expect(page1.items[0].refType).toBe("statement");
    const page2 = await listStatementsForIndexing(page1.nextCursor, { take: 1000 });
    const total = await prisma.statement.count({ where: { text: { not: null } } });
    expect(page1.items.length + page2.items.length).toBe(total);
    expect(page2.items[0].seq).toBeGreaterThan(page1.items[2].seq);
  });
});
