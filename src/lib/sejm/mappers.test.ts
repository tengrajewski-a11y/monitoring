import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildMpMatcher,
  buildSegmentVideoUrl,
  mapClub,
  mapCommittee,
  mapCommitteeSitting,
  mapMp,
  mapProceeding,
  mapStatementMeta,
  parseCommitteeRecord,
  parsePlenaryStatementHtml,
  parseSpeakerLabel,
  pickPlenaryVideo,
  type RawStatementList,
} from "./mappers";
import { parseWarsawDateTime } from "./time";

const fx = (name: string) => readFileSync(path.join(__dirname, "__fixtures__", name), "utf8");
const json = <T,>(name: string) => JSON.parse(fx(name)) as T;

describe("czas warszawski", () => {
  it("zamienia czas lokalny na UTC (zima/lato) i odrzuca błędne daty", () => {
    expect(parseWarsawDateTime("2026-12-04T08:00:00")?.toISOString()).toBe("2026-12-04T07:00:00.000Z");
    expect(parseWarsawDateTime("2026-07-01T12:00:00")?.toISOString()).toBe("2026-07-01T10:00:00.000Z");
    expect(parseWarsawDateTime("1970-10-21T08:16:40")).toBeNull();
    expect(parseWarsawDateTime("bzdura")).toBeNull();
  });
});

describe("posłowie, kluby, komisje", () => {
  it("mapuje posłów (z e-mailem, okręgiem, zdjęciem) i pomija niepełne rekordy", () => {
    const mps = json<unknown[]>("mp-list.json").map((m) => mapMp(m as never, 10));
    const gembicka = mps.find((m) => m?.sejmId === 95)!;
    expect(gembicka).toMatchObject({
      firstLastName: "Anna Gembicka",
      club: "PiS",
      email: "Anna.Gembicka@sejm.pl",
      districtNum: 5,
      active: true,
      photoUrl: "https://api.sejm.gov.pl/sejm/term10/MP/95/photo",
    });
    expect(mps.find((m) => m?.sejmId === 3)?.active).toBe(false);
    expect(mapMp({ id: 5 }, 10)).toBeNull();
  });

  it("mapuje kluby z kontaktami", () => {
    const clubs = json<unknown[]>("clubs.json").map((c) => mapClub(c as never));
    expect(clubs.find((c) => c?.code === "KO")?.email).toContain("kp-ko@kluby.sejm.pl");
    expect(clubs.find((c) => c?.code === "niez.")?.email).toBeNull();
  });

  it("mapuje komisje z telefonem, składem i statusem (rozwiązana = nieaktywna)", () => {
    const [esk, skpg] = json<unknown[]>("committees.json").map((c) => mapCommittee(c as never, new Date("2026-12-07")));
    expect(esk).toMatchObject({ code: "ESK", active: true });
    expect(esk!.phone).toMatch(/^\(22\) 694/);
    expect(esk!.members[0]).toMatchObject({ sejmId: 360, function: "przewodniczący", club: "PiS" });
    expect(skpg).toMatchObject({ code: "SKPG", active: false });
  });
});

describe("posiedzenia plenarne i wypowiedzi", () => {
  it("pomija posiedzenia planowane (numer 0) i czyści porządek dzienny z HTML", () => {
    const list = json<unknown[]>("proceedings.json").map((p) => mapProceeding(p as never));
    expect(list.filter(Boolean).map((p) => p!.number)).toEqual([70, 71, 72]);
    const p71 = list.find((p) => p?.number === 71)!;
    expect(p71.dates.map((d) => d.toISOString().slice(0, 10))).toEqual(["2026-12-04"]);
    expect(p71.agendaText).toContain("Pierwsze czytanie");
    expect(p71.agendaText).not.toContain("<");
  });

  it("mapuje listę wypowiedzi: posłowie po memberID, błędny czas końca → null", () => {
    const list = json<RawStatementList>("transcripts-71-2026-12-04.json");
    const metas = list.statements!.map(mapStatementMeta);
    expect(metas[0]).toMatchObject({ num: 0, speakerName: "Marszałek", sejmMemberId: null });
    expect(metas[1]).toMatchObject({ num: 1, sejmMemberId: 259, secretary: true, endTime: null });
    expect(metas[2]?.startTime?.toISOString()).toBe("2026-12-04T07:03:30.000Z");
    expect(metas[3]?.rapporteur).toBe(true);
  });

  it("wyciąga punkt porządku i czysty tekst wypowiedzi", () => {
    const { agendaItem, text } = parsePlenaryStatementHtml(fx("statement-71-2026-12-04-002.html"));
    expect(agendaItem).toMatch(/^Wniosek o wyrażenie wotum nieufności wobec Ministra Rolnictwa/);
    expect(text.startsWith("Panie Marszałku! Wysoka Izbo!")).toBe(true);
    expect(text).not.toContain("Przebieg posiedzenia");
    expect(text).not.toContain("kadencja");
    expect(text).toContain("przedstawić wniosek"); // twarde łamanie wiersza scalone
  });

  it("w przebiegu posiedzenia zamienia odnośniki na znaczniki wypowiedzi", () => {
    const { text } = parsePlenaryStatementHtml(fx("statement-71-2026-12-04-000.html"));
    expect(text).toContain("[wypowiedź: Sekretarz Poseł Jacek Niedźwiedzki]");
    expect(text).toContain("Wicemarszałek Piotr Zgorzelski:");
  });

  it("wyznacza fragment nagrania HLS dla wypowiedzi", () => {
    const v = pickPlenaryVideo(json("videos-2026-12-04.json"))!;
    expect(v.type).toBe("posiedzenie");
    const start = parseWarsawDateTime("2026-12-04T08:03:30");
    const end = parseWarsawDateTime("2026-12-04T08:18:00");
    const url = new URL(buildSegmentVideoUrl(v.videoLink, start, end)!);
    expect(url.searchParams.get("start")).toBe(String(start!.getTime()));
    expect(url.searchParams.get("stop")).toBe(String(end!.getTime()));
    expect(buildSegmentVideoUrl(v.videoLink, parseWarsawDateTime("2026-12-05T08:00:00"), null)).toBeNull();
    expect(buildSegmentVideoUrl(null, start, end)).toBeNull();
  });
});

describe("komisje: posiedzenia i oficjalne zapisy", () => {
  it("mapuje posiedzenie komisji z linkiem do nagrania", () => {
    const [sub, esk] = json<unknown[]>("committee-sittings-2026-12-03.json").map((s) => mapCommitteeSitting(s as never));
    expect(sub?.code).toBe("ENM05S");
    expect(esk).toMatchObject({ code: "ESK", number: 146, status: "FINISHED", closed: false });
    expect(esk!.videoUrl).toMatch(/^https:\/\/sejm\.gov\.pl\/Sejm10\.nsf\/transmisje_arch\.xsp\?unid=/);
  });

  it("dzieli zapis komisji na wypowiedzi z mówcą, funkcją i klubem", () => {
    const r = parseCommitteeRecord(fx("committee-record-ESK-135.html"));
    expect(r.committees).toHaveLength(2);
    expect(r.speakers).toContain("Poseł Rafał Komarewicz /Centrum/");
    expect(r.utterances[0]).toMatchObject({ num: 0, speakerName: "Wstęp do zapisu" });
    expect(r.utterances[0].text).toMatch(/^Komisje: do Spraw Energii/);
    expect(r.utterances[1]).toMatchObject({ num: 1, speakerName: "Marek Suski", speakerFunction: "Przewodniczący poseł", club: "PiS" });
    expect(r.utterances[1].text).toMatch(/^Otwieram wspólne posiedzenie/);
    const last = r.utterances[r.utterances.length - 1];
    expect(last.text).toBe("Dziękuję państwu, zamykam posiedzenie.");
    expect(r.utterances.map((u) => u.num)).toEqual(r.utterances.map((_, i) => i));
    expect(r.text).toContain("Poseł Stanisław Lamczyk (KO):\nDrodzy państwo");
  });

  it("rozpoznaje etykiety mówców", () => {
    expect(parseSpeakerLabel("Sekretarz stanu w MRiT Michał Jaros:")).toEqual({
      speakerName: "Michał Jaros",
      speakerFunction: "Sekretarz stanu w MRiT",
      club: null,
    });
    expect(parseSpeakerLabel("Poseł Wojciech Michał Zubowski (RozwojPlus)")).toMatchObject({
      speakerName: "Wojciech Michał Zubowski",
      club: "RozwojPlus",
    });
    expect(parseSpeakerLabel("Poseł Sprawozdawca Mirosław Maliszewski").speakerName).toBe("Mirosław Maliszewski");
    expect(parseSpeakerLabel("Zastępca dyrektora Zofia Fryza-Zielińska").speakerName).toBe("Zofia Fryza-Zielińska");
    expect(parseSpeakerLabel("Głos z sali")).toEqual({ speakerName: "Głos z sali", speakerFunction: null, club: null });
  });

  it("dopasowuje mówców do posłów (drugie imię, ogonki, klub przy niejednoznaczności)", () => {
    const match = buildMpMatcher([
      { id: "a", firstName: "Wojciech", lastName: "Zubowski", club: "RozwojPlus" },
      { id: "b", firstName: "Jan", lastName: "Kowalski", club: "KO" },
      { id: "c", firstName: "Jan", lastName: "Kowalski", club: "PiS" },
      { id: "d", firstName: "Stanisław", lastName: "Lamczyk", club: "KO" },
    ]);
    expect(match("Wojciech Michał Zubowski")?.id).toBe("a");
    expect(match("Stanislaw Lamczyk")?.id).toBe("d");
    expect(match("Jan Kowalski", "PiS")?.id).toBe("c");
    expect(match("Jan Kowalski")).toBeNull();
    expect(match("Michał Jaros")).toBeNull();
  });
});
