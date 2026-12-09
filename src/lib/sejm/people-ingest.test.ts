import { describe, expect, it } from "vitest";
import { createSejmClient, isRejectionPage, SejmRejectedError } from "./api";
import { findLastExisting } from "./ingest";
import { isPeopleImportDue, shouldStopProbing, skeletonMps } from "./people-ingest";
import { upcomingDays, upcomingSittingFields } from "./upcoming";
import { classifyCommitteeRecord, classifyPlenaryDay, importLabel } from "./data-rules";

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = new Date("2026-12-09T12:00:00Z");
const REJECTED =
  "<html><head><title>Request Rejected</title></head><body>The requested URL was rejected. Please consult with your administrator.<br><br>Your support ID is: <123></body></html>";

describe("klient API Sejmu — strona odrzucenia zapory", () => {
  it("rozpoznaje stronę „Request Rejected”", () => {
    expect(isRejectionPage(REJECTED)).toBe(true);
    expect(isRejectionPage("<html><body><p>Panie Marszałku!</p></body></html>")).toBe(false);
  });

  it("getJson/getText rzucają SejmRejectedError zamiast parsować albo zapisywać HTML (bez ponowień)", async () => {
    let calls = 0;
    const client = createSejmClient({
      retryDelayMs: 0,
      fetchImpl: async () => {
        calls++;
        return new Response(REJECTED, { status: 200, headers: { "content-type": "text/html" } });
      },
    });
    await expect(client.getJson("/MP")).rejects.toBeInstanceOf(SejmRejectedError);
    await expect(client.getText("https://api.sejm.gov.pl/x")).rejects.toBeInstanceOf(SejmRejectedError);
    expect(calls).toBe(2);
  });

  it("pusta odpowiedź 200 → null", async () => {
    const client = createSejmClient({ retryDelayMs: 0, fetchImpl: async () => new Response("", { status: 200 }) });
    expect(await client.getJson("/committees/sittings/2026-12-20")).toBeNull();
  });
});

describe("import posłów — reguły", () => {
  const base = { mpCount: 499, lastSuccessAt: new Date("2026-12-09T08:00:00Z"), lastRunAt: new Date("2026-12-09T08:00:00Z"), lastRunOk: true };

  it("pusta tabela → od razu; po niedawnym błędzie dopiero po 30 min", () => {
    expect(isPeopleImportDue({ mpCount: 0, lastSuccessAt: null, lastRunAt: null, lastRunOk: false }, NOW)).toBe(true);
    const failedAt = new Date(NOW.getTime() - 10 * 60_000);
    expect(isPeopleImportDue({ mpCount: 0, lastSuccessAt: null, lastRunAt: failedAt, lastRunOk: false }, NOW)).toBe(false);
    const failedLongAgo = new Date(NOW.getTime() - 40 * 60_000);
    expect(isPeopleImportDue({ mpCount: 0, lastSuccessAt: null, lastRunAt: failedLongAgo, lastRunOk: false }, NOW)).toBe(true);
  });

  it("dane świeże → pomijamy; starsze niż 20 h → odświeżamy", () => {
    expect(isPeopleImportDue(base, NOW)).toBe(false);
    expect(isPeopleImportDue({ ...base, lastSuccessAt: new Date("2026-12-08T10:00:00Z") }, NOW)).toBe(true);
    expect(isPeopleImportDue({ ...base, lastSuccessAt: null }, NOW)).toBe(true);
  });

  it("przeszukiwanie legitymacji kończy się za oczekiwanym zakresem po serii braków", () => {
    expect(shouldStopProbing(200, 199, 0)).toBe(false);
    expect(shouldStopProbing(441, 400, 0)).toBe(false); // seria braków, ale wciąż w zakresie 1…460
    expect(shouldStopProbing(481, 440, 0)).toBe(true); // za zakresem i > 25 braków
    expect(shouldStopProbing(521, 498, 0)).toBe(false); // za zakresem, ale tylko 23 braki
    expect(shouldStopProbing(525, 498, 0)).toBe(true);
    expect(shouldStopProbing(525, 498, 600)).toBe(false); // w bazie są wyższe numery
  });

  it("szkielety posłów ze składów klubów i komisji (bez duplikatów)", () => {
    const mps = skeletonMps(
      [{ id: "KO", name: "KO", members: [{ id: 1, firstName: "Anna", lastName: "Nowak" }, { id: 2, firstName: "Jan" }] }],
      [{ code: "ZDR", members: [{ id: 1, firstName: "Anna", lastName: "Nowak", club: "KO" }, { id: 3, firstName: "Ewa", lastName: "Lis", club: "PiS" }] }],
    );
    expect(mps).toEqual([
      { id: 1, firstName: "Anna", lastName: "Nowak", club: "KO", active: true },
      { id: 3, firstName: "Ewa", lastName: "Lis", club: "PiS", active: true },
    ]);
  });
});

describe("lista posiedzeń pojedynczo — ostatni numer", () => {
  const existsUpTo = (n: number) => {
    const calls: number[] = [];
    return { calls, exists: async (k: number) => (calls.push(k), k >= 1 && k <= n) };
  };

  it("znajduje ostatni numer z podpowiedzi i bez niej w O(log N) zapytań", async () => {
    for (const [last, hint] of [[72, 70], [72, 30], [72, 0], [72, 90], [1, 5], [0, 5]] as const) {
      const probe = existsUpTo(last);
      expect(await findLastExisting(probe.exists, hint)).toBe(last);
      expect(probe.calls.length).toBeLessThanOrEqual(16);
    }
  });
});

describe("nadchodzące posiedzenia komisji", () => {
  it("dni: od dziś do daysAhead, wydłużone do najdalszego znanego posiedzenia (maks. 180)", () => {
    const today = day("2026-12-09");
    expect(upcomingDays(today, 2, null).map((d) => d.toISOString().slice(0, 10))).toEqual(["2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(upcomingDays(today, 2, day("2026-12-20"))).toHaveLength(12);
    expect(upcomingDays(today, 2, day("2028-01-01"))).toHaveLength(181);
  });

  it("mapuje porządek obrad, godzinę (czas warszawski), salę i transmisję", () => {
    const s = upcomingSittingFields({
      code: "ZDR",
      num: 187,
      date: "2026-12-16",
      startDateTime: "2026-12-16T14:00:00",
      status: "PLANNED",
      room: "sala kolumnowa",
      agenda: "<div class=\"agenda-indent-0\">Rozpatrzenie projektu ustawy</div>",
      video: [{ playerLink: "https://sejm.gov.pl/Sejm10.nsf/transmisje.xsp?unid=X" }],
    });
    expect(s).toMatchObject({
      code: "ZDR",
      number: 187,
      data: { status: "PLANNED", room: "sala kolumnowa", videoUrl: "https://sejm.gov.pl/Sejm10.nsf/transmisje.xsp?unid=X" },
    });
    expect(s?.data.date?.toISOString()).toBe("2026-12-16T13:00:00.000Z");
    expect(s?.data.startTime?.toISOString()).toBe("2026-12-16T13:00:00.000Z");
    expect(s?.data.agenda).toContain("Rozpatrzenie projektu ustawy");
    expect(upcomingSittingFields({ code: "ZDR" })).toBeNull();
  });
});

describe("Stan danych — klasyfikacja luk", () => {
  const dayBase = { checkedAt: day("2026-12-05"), statementsCount: 10, statements: 10, withText: 10, lastError: null };

  it("dzień obrad", () => {
    expect(classifyPlenaryDay(dayBase)).toBe("ok");
    expect(classifyPlenaryDay({ ...dayBase, checkedAt: null })).toBe("not-imported");
    expect(classifyPlenaryDay({ ...dayBase, statementsCount: 0, statements: 0, withText: 0 })).toBe("no-statements");
    expect(classifyPlenaryDay({ ...dayBase, withText: 9 })).toBe("incomplete");
    expect(classifyPlenaryDay({ ...dayBase, lastError: "HTTP 503" })).toBe("error");
  });

  it("zapis komisji: nieopublikowany vs po terminie vs błąd", () => {
    const today = day("2026-12-09");
    const s = { recordFetchedAt: null, recordCheckedAt: day("2026-12-08"), recordError: null, closed: false, date: day("2026-12-01") };
    expect(classifyCommitteeRecord(s, today)).toBe("pending");
    expect(classifyCommitteeRecord({ ...s, date: day("2026-10-20") }, today)).toBe("overdue");
    expect(classifyCommitteeRecord({ ...s, recordError: "HTTP 500" }, today)).toBe("error");
    expect(classifyCommitteeRecord({ ...s, recordCheckedAt: null }, today)).toBe("unchecked");
    expect(classifyCommitteeRecord({ ...s, closed: true }, today)).toBe("closed");
    expect(classifyCommitteeRecord({ ...s, recordFetchedAt: day("2026-12-08") }, today)).toBe("ok");
  });

  it("nazwy importów", () => {
    expect(importLabel("SEJM", "sejm-people", null)).toMatch(/posłowie/);
    expect(importLabel("SEJM", null, null)).toMatch(/procesy legislacyjne/);
    expect(importLabel("SOCIAL", null, "mastodon")).toBe("Social media — mastodon");
  });
});
