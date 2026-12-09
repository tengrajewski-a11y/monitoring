import { beforeEach, describe, expect, it } from "vitest";
import { hasTestDb, prisma, resetDb } from "./helpers";
import { createSejmClient } from "../../src/lib/sejm/api";
import { ingestSejmPeople, isPeopleImportDue, loadPeopleImportState } from "../../src/lib/sejm/people-ingest";
import { ingestUpcomingCommitteeSittings, NOT_LISTED_STATUS } from "../../src/lib/sejm/upcoming";
import { getCommitteeMembers, getPeopleDirectory } from "../../src/lib/people";

const API = "https://api.sejm.gov.pl/sejm/term10";
const REJECTED = "<html><head><title>Request Rejected</title></head><body>The requested URL was rejected.</body></html>";
const viewer = { role: "AGENCY" as const, clientId: null };

const MPS = [
  { id: 1, firstName: "Anna", lastName: "Adamczyk", club: "KO", email: "Anna.Adamczyk@sejm.pl", districtNum: 19, districtName: "Warszawa", active: true },
  { id: 2, firstName: "Jan", lastName: "Bąk", club: "PiS", email: "Jan.Bak@sejm.pl", districtNum: 5, districtName: "Toruń", active: true },
  { id: 3, firstName: "Ewa", lastName: "Cieślak", club: "PiS", email: "Ewa.Cieslak@sejm.pl", active: false, inactiveCause: "Wygaśnięcie mandatu" },
  { id: 4, firstName: "Piotr", lastName: "Dudek", club: "KO", email: "Piotr.Dudek@sejm.pl", districtNum: 19, districtName: "Warszawa", active: true },
];
const member = (id: number, fn?: string) => {
  const mp = MPS.find((m) => m.id === id)!;
  return { id, firstName: mp.firstName, lastName: mp.lastName, club: mp.club, joinDate: "2023-11-21", ...(fn ? { function: fn } : {}) };
};
const COMMITTEES = [
  { code: "ZDR", name: "Komisja Zdrowia", type: "STANDING", phone: "(22) 694-10-20,  694-21-03", members: [member(1, "przewodnicząca"), member(2, "zastępca przewodniczącej"), member(4)] },
  { code: "ESK", name: "Komisja do Spraw Energii", type: "STANDING", phone: "(22) 694-10-78", members: [member(2, "przewodniczący"), member(1)] },
];
const CLUBS = [
  { id: "KO", name: "Klub KO", membersCount: 2, email: "ko@kluby.sejm.pl" },
  { id: "PiS", name: "Klub PiS", membersCount: 1 },
];
const clubDetail = (id: string) => ({
  ...CLUBS.find((c) => c.id === id),
  members: MPS.filter((m) => m.active && m.club === id).map((m) => ({ id: m.id, firstName: m.firstName, lastName: m.lastName })),
});

/** Fałszywe API Sejmu; `rejectLists` = zapora odrzuca listy /MP i /committees (jak w grudniu 2026). */
function fakeApi({ rejectLists = false, sittings = {} as Record<string, unknown[]> } = {}) {
  const hits: string[] = [];
  const fetchImpl = async (url: string) => {
    hits.push(url);
    const p = url.replace(API, "");
    if (rejectLists && (p === "/MP" || p === "/committees")) return new Response(REJECTED, { status: 200 });
    if (p === "/MP") return Response.json(MPS);
    if (p === "/committees") return Response.json(COMMITTEES);
    if (p === "/clubs") return Response.json(CLUBS);
    let m = /^\/MP\/(\d+)$/.exec(p);
    if (m) {
      const mp = MPS.find((x) => x.id === Number(m![1]));
      return mp ? Response.json(mp) : new Response("", { status: 404 });
    }
    m = /^\/committees\/([A-Z]+)$/.exec(p);
    if (m) {
      const c = COMMITTEES.find((x) => x.code === m![1]);
      return c ? Response.json(c) : new Response("", { status: 404 });
    }
    m = /^\/clubs\/(.+)$/.exec(p);
    if (m) return Response.json(clubDetail(decodeURIComponent(m[1])));
    m = /^\/committees\/sittings\/(\d{4}-\d{2}-\d{2})$/.exec(p);
    if (m) return Response.json(sittings[m[1]] ?? []);
    return new Response("", { status: 404 });
  };
  return { hits, client: createSejmClient({ fetchImpl, retryDelayMs: 0 }) };
}

describe.skipIf(!hasTestDb)("świeża baza → import posłów → katalog /ludzie", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("pusta baza: import jest należny; 3 zapytania dają posłów (z wygasłymi), kluby i pełne składy komisji", async () => {
    expect(isPeopleImportDue(await loadPeopleImportState(), new Date())).toBe(true);
    // Dane przykładowe konektora komisji (zapisane, gdy API odrzuciło listę) — do sprzątnięcia.
    await prisma.committee.create({
      data: { code: "GOS", name: "Przykładowa", isFallback: true, sittings: { create: [{ number: 42, isFallback: true }] } },
    });

    const api = fakeApi();
    const r = await ingestSejmPeople({ client: api.client, skipLock: true });
    expect(r).toMatchObject({ status: "ran", mode: "list", mps: 4, mpsActive: 3, clubs: 2, committees: 2, committeeMembers: 5, errors: [] });
    expect(api.hits).toHaveLength(3);

    const dir = await getPeopleDirectory(viewer, {});
    expect(dir.allMps).toBe(4);
    expect(dir.activeMps).toBe(3);
    expect(dir.mps.map((m) => m.firstLastName)).toEqual(["Anna Adamczyk", "Jan Bąk", "Piotr Dudek"]);
    expect(dir.mps.find((m) => m.sejmId === 1)?._count.committees).toBe(2);
    const withExpired = await getPeopleDirectory(viewer, { showInactive: true });
    expect(withExpired.total).toBe(4);
    // Kolejność po nazwie zależy od kolacji bazy — porównujemy po kodzie.
    const committees = dir.committees.map((c) => [c.code, c.phone, c._count.members]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    expect(committees).toEqual([
      ["ESK", "(22) 694-10-78", 2],
      ["ZDR", "(22) 694-10-20, 694-21-03", 3],
    ]);
    const zdr = await getCommitteeMembers(viewer, "ZDR");
    expect(zdr?.members.map((m) => [m.mp.firstLastName, m.function])).toEqual([
      ["Anna Adamczyk", "przewodnicząca"],
      ["Jan Bąk", "zastępca przewodniczącej"],
      ["Piotr Dudek", null],
    ]);

    expect(await prisma.committee.count({ where: { isFallback: true } })).toBe(0);
    expect(await prisma.committeeSitting.count()).toBe(0);
    const log = await prisma.ingestionLog.findFirstOrThrow({ where: { connector: "sejm-people" } });
    expect(log).toMatchObject({ status: "success", itemsFound: 4 });
    expect(isPeopleImportDue(await loadPeopleImportState(), new Date())).toBe(false);

    // Ponowny import nic nie zmienia.
    const again = await ingestSejmPeople({ client: fakeApi().client, skipLock: true });
    expect(again).toMatchObject({ mps: 4, mpsChanged: 0, committeeMembers: 5 });
    expect(await prisma.committeeMember.count()).toBe(5);
  });

  it("zapora odrzuca listy /MP i /committees → tryb zapasowy daje ten sam komplet", async () => {
    const api = fakeApi({ rejectLists: true });
    const r = await ingestSejmPeople({ client: api.client, skipLock: true });
    expect(r).toMatchObject({ status: "ran", mode: "per-record", mps: 4, mpsActive: 3, committees: 2, committeeMembers: 5, committeeMembersUnmatched: 0 });
    expect(r.errors.join(" ")).toMatch(/Request Rejected/);

    const mps = await prisma.mp.findMany({ orderBy: { sejmId: "asc" } });
    expect(mps.map((m) => [m.sejmId, m.active, m.email])).toEqual([
      [1, true, "Anna.Adamczyk@sejm.pl"],
      [2, true, "Jan.Bak@sejm.pl"],
      [3, false, "Ewa.Cieslak@sejm.pl"],
      [4, true, "Piotr.Dudek@sejm.pl"],
    ]);
    expect(await prisma.committeeMember.count()).toBe(5);
    expect(await prisma.club.count()).toBe(2);
  });

  it("API niedostępne → wpis z błędem w IngestionLog, pusta baza pozostaje pusta (strona pokaże przycisk)", async () => {
    const client = createSejmClient({ retryDelayMs: 0, retries: 0, fetchImpl: async () => new Response("", { status: 503 }) });
    const r = await ingestSejmPeople({ client, skipLock: true });
    expect(r.mps).toBe(0);
    const log = await prisma.ingestionLog.findFirstOrThrow({ where: { connector: "sejm-people" } });
    expect(log.status).toBe("error");
    expect((await getPeopleDirectory(viewer, {})).allMps).toBe(0);
  });
});

describe.skipIf(!hasTestDb)("nadchodzące posiedzenia komisji", () => {
  beforeEach(async () => {
    await resetDb();
    await ingestSejmPeople({ client: fakeApi().client, skipLock: true });
  });

  const planned = (code: string, num: number, date: string, extra: Record<string, unknown> = {}) => ({
    code,
    num,
    date,
    startDateTime: `${date}T14:00:00`,
    status: "PLANNED",
    room: "sala kolumnowa",
    agenda: "<div>Pierwsze czytanie projektu ustawy</div>",
    video: [{ playerLink: `https://sejm.gov.pl/transmisje?unid=${code}${num}` }],
    ...extra,
  });

  it("importuje zaplanowane posiedzenia z porządkiem, godziną, salą i transmisją; aktualizuje porządek; znika → NOT_LISTED", async () => {
    const now = new Date("2026-12-09T10:00:00Z");
    const first = await ingestUpcomingCommitteeSittings({
      now,
      daysAhead: 14,
      skipLock: true,
      client: fakeApi({
        sittings: {
          "2026-12-16": [planned("ZDR", 187, "2026-12-16"), planned("ZDR01S", 9, "2026-12-16")],
          "2026-12-17": [planned("ESK", 150, "2026-12-17")],
        },
      }).client,
    });
    expect(first).toMatchObject({ daysScanned: 15, committeeSittings: 2, subcommitteeSittings: 1, created: 2, failedDays: [] });
    const zdr = await prisma.committeeSitting.findFirstOrThrow({ where: { number: 187 } });
    expect(zdr).toMatchObject({ status: "PLANNED", room: "sala kolumnowa", videoUrl: "https://sejm.gov.pl/transmisje?unid=ZDR187" });
    expect(zdr.startTime?.toISOString()).toBe("2026-12-16T13:00:00.000Z");
    expect(zdr.agenda).toContain("Pierwsze czytanie");

    const second = await ingestUpcomingCommitteeSittings({
      now,
      daysAhead: 14,
      skipLock: true,
      client: fakeApi({
        sittings: { "2026-12-16": [planned("ZDR", 187, "2026-12-16", { agenda: "<div>Zmieniony porządek</div>", room: "sala 118" })] },
      }).client,
    });
    expect(second).toMatchObject({ updated: 1, created: 0, notListed: 1 });
    expect(await prisma.committeeSitting.findFirstOrThrow({ where: { number: 187 } })).toMatchObject({ room: "sala 118" });
    expect((await prisma.committeeSitting.findFirstOrThrow({ where: { number: 187 } })).agenda).toContain("Zmieniony porządek");
    expect((await prisma.committeeSitting.findFirstOrThrow({ where: { number: 150 } })).status).toBe(NOT_LISTED_STATUS);
    const log = await prisma.ingestionLog.findFirstOrThrow({ where: { connector: "sejm-upcoming" }, orderBy: { startedAt: "desc" } });
    expect(log).toMatchObject({ status: "success", mode: "do 2026-12-23; podkomisje: 0" });
  });
});
