import { describe, expect, it } from "vitest";
import {
  cleanAgenda,
  isRecentOrUpcoming,
  mapCommittee,
  mapSitting,
  type RawCommittee,
  type RawSitting,
} from "./komisje";
import { loadFixture } from "./__fixtures__/load";

// Fixtury: przycięte odpowiedzi API Sejmu (komisje kadencji X) pobrane 07.12.2026.
const committees = loadFixture<RawCommittee[]>("komisje/committees.json");
const sittings = loadFixture<RawSitting[]>("komisje/sittings-ZDR.json");
const now = new Date("2026-12-07T12:00:00Z");

describe("komisje sejmowe", () => {
  it("mapuje komisje i oznacza rozwiązane jako nieaktywne", () => {
    const mapped = committees.map((c) => mapCommittee(c, now)!);
    const zdr = mapped.find((c) => c.code === "ZDR")!;
    expect(zdr.name).toBe("Komisja Zdrowia");
    expect(zdr.type).toBe("STANDING");
    expect(zdr.active).toBe(true);
    const non = mapped.find((c) => c.code === "NON")!;
    expect(non.active).toBe(false); // dismissalDate 2026-09-30
    expect(mapCommittee({ name: "Bez kodu" })).toBeNull();
  });

  it("czyści porządek obrad z HTML (jeden punkt w linii, bez znaczników)", () => {
    const s185 = sittings.find((s) => s.num === 185)!;
    const agenda = cleanAgenda(s185)!;
    expect(agenda).not.toMatch(/<|&nbsp;|&quot;/);
    const lines = agenda.split("\n");
    expect(lines[0]).toMatch(/^I\. Rozpatrzenie uchwały Senatu w sprawie ustawy o zmianie ustawy o refundacji leków/);
    expect(lines[1]).toMatch(/^II\. Zmiany w składzie podkomisji/);
    expect(lines.some((l) => l.startsWith("- przedstawiają: podsekretarz stanu"))).toBe(true);
    expect(lines.at(-1)).toBe("Uwagi: Nastąpiła zmiana porządku posiedzenia");
  });

  it("odnotowuje posiedzenie wspólne", () => {
    const joint = sittings.find((s) => s.jointWith?.length)!;
    expect(cleanAgenda(joint)).toContain("Posiedzenie wspólne z: FPB.");
  });

  it("mapuje posiedzenie: czas warszawski, link do transmisji", () => {
    const planned = mapSitting("ZDR", sittings.find((s) => s.num === 187)!)!;
    expect(planned.number).toBe(187);
    // 14:00 w Warszawie (CET, UTC+1) = 13:00 UTC
    expect(planned.date?.toISOString()).toBe("2026-12-16T13:00:00.000Z");
    expect(planned.remoteUrl).toBe(
      "https://sejm.gov.pl/Sejm10.nsf/transmisje_arch.xsp?unid=2EE1ADDEC7E9D431C1258EC6003863A0",
    );
    const noVideo = mapSitting("ZDR", sittings.find((s) => !s.video?.length)!)!;
    expect(noVideo.remoteUrl).toBeUndefined();
    expect(mapSitting("ZDR", { date: "2026-01-01" })).toBeNull();
  });

  it("ogranicza posiedzenia do ostatnich miesięcy i zaplanowanych", () => {
    const mapped = sittings.map((s) => mapSitting("ZDR", s)!);
    const kept = mapped.filter((s) => isRecentOrUpcoming(s, now, 3)).map((s) => s.number);
    expect(kept).toEqual([184, 185, 186, 187]);
  });
});
