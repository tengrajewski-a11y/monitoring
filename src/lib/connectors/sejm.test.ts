import { describe, expect, it } from "vitest";
import {
  deriveProcessStatus,
  eliYears,
  isTrackedAct,
  isTrackedProcess,
  issuerFromTitle,
  mapEliAct,
  mapProcess,
  selectProcessesForDetails,
  type RawEliAct,
  type RawProcessDetails,
  type RawProcessHeader,
} from "./sejm";
import { loadFixture } from "./__fixtures__/load";

// Fixtury: przycięte odpowiedzi API Sejmu pobrane 07.12.2026.
const headers = loadFixture<RawProcessHeader[]>("sejm/processes-list.json");
const header = (num: string) => headers.find((h) => h.number === num)!;
const details = (num: string) => loadFixture<RawProcessDetails>(`sejm/process-${num}.json`);
const mapped = (num: string) => mapProcess(header(num), 10, details(num))!;

describe("Sejm — procesy legislacyjne", () => {
  it("śledzi projekty ustaw/uchwał i informacje rządowe, pomija wnioski i listy kandydatów", () => {
    const tracked = headers.filter(isTrackedProcess).map((h) => h.number);
    expect(tracked).toContain("3144");
    expect(tracked).toContain("3417"); // informacja rządowa
    expect(tracked).not.toContain("3431"); // wniosek
    expect(tracked).not.toContain("3078"); // lista kandydatów
  });

  it("mapuje proces zakończony publikacją w Dz.U. (pola, linki, daty, instytucja)", () => {
    const item = mapped("3144");
    expect(item.externalId).toBe("sejm-process-10-3144");
    expect(item.kind).toBe("PROJEKT");
    expect(item.status).toBe("OPUBLIKOWANY");
    expect(item.stage).toBe("Opublikowano: Dz.U. 2026 poz. 1607");
    expect(item.institution).toBe("Sejm RP (projekt rządowy)");
    expect(item.url).toBe("https://www.sejm.gov.pl/Sejm10.nsf/PrzebiegProc.xsp?nr=3144");
    expect(item.textUrl).toBe("https://api.sejm.gov.pl/eli/acts/DU/2026/1607/text.pdf");
    expect(item.documentDate?.toISOString()).toBe("2026-09-23T00:00:00.000Z");
    expect(item.summary).toMatch(/^Projekt dotyczy wprowadzenia większej jawności/);
    expect(item.summary).toContain("Druk nr 3144.");
    expect(item.summary).toContain("RM-0610-161-26");
    expect(item.domainSlugs).toContain("zdrowie-i-farmacja");
    expect(item.partial).toBe(false);
  });

  it("buduje historię etapów (skierowania, sprawozdania z drukami, głosowania)", () => {
    const labels = mapped("3144").events!.map((e) => e.label);
    expect(labels[0]).toBe("Projekt wpłynął do Sejmu");
    expect(labels).toContain("Skierowano do I czytania w komisjach: skierowano do komisji ZDR");
    expect(labels).toContain("Sprawozdanie komisji (druk nr 3191)");
    expect(labels).toContain("III czytanie na posiedzeniu Sejmu: uchwalono");
    expect(labels).toContain("Głosowanie (całość projektu ustawy): za 291, przeciw 142, wstrzymało się 2");
    expect(labels).toContain("Prezydent podpisał ustawę");
    const events = mapped("3144").events!;
    expect(events.every((e) => e.date instanceof Date)).toBe(true);
  });

  it("rozpoznaje statusy: uchwalony przez Sejm, odrzucony, wycofany, weto, w toku", () => {
    expect(mapped("3407").status).toBe("PRZYJETY");
    expect(mapped("3407").stage).toBe("III czytanie na posiedzeniu Sejmu: uchwalono (04.12.2026)");
    expect(mapped("3407").textUrl).toBe("https://api.sejm.gov.pl/sejm/term10/processes/3407/attachment/3407_u3.pdf");

    expect(mapped("3184").status).toBe("ODRZUCONY");
    expect(mapped("3184").stage).toBe("Odrzucono (03.12.2026)");

    expect(mapped("2527").status).toBe("WYCOFANY");
    expect(mapped("608").status).toBe("ODRZUCONY"); // weto nieodrzucone

    // Weto bez ponownego głosowania — ustawa nie weszła w życie.
    expect(mapped("1807").status).toBe("W_TOKU");
    expect(mapped("1807").stage).toMatch(/^Wniosek Prezydenta \(weto\)/);

    const open = mapped("3363");
    expect(open.status).toBe("W_TOKU");
    expect(open.textUrl).toBe("https://api.sejm.gov.pl/sejm/term10/prints/3363/3363.pdf");
  });

  it("bez szczegółów oznacza pozycję jako częściową i wylicza status z nagłówka", () => {
    const item = mapProcess(header("3407"), 10)!;
    expect(item.partial).toBe(true);
    expect(item.events).toBeUndefined();
    expect(item.status).toBe("PRZYJETY");
    expect(deriveProcessStatus({ passed: false })).toBe("W_TOKU");
    expect(deriveProcessStatus({ passed: false, closureDate: "2026-01-01" })).toBe("NIEZNANY");
    expect(deriveProcessStatus({}, [{ stageType: "Start", stageName: "Projekt wpłynął do Sejmu" }])).toBe("NOWY");
  });

  it("procesy bez numeru lub tytułu są pomijane", () => {
    expect(mapProcess({ title: "x" }, 10)).toBeNull();
    expect(mapProcess({ number: "1", title: "  " }, 10)).toBeNull();
  });

  it("wybiera procesy do pobrania szczegółów: otwarte, odrzucone/wycofane, świeżo zmienione", () => {
    const now = new Date("2026-12-07T12:00:00Z");
    const sample: RawProcessHeader[] = [
      { number: "1", changeDate: "2026-12-01T10:00:00" }, // otwarty
      { number: "2", closureDate: "2024-01-01", passed: true, changeDate: "2024-02-01T10:00:00" }, // stary, uchwalony
      { number: "3", closureDate: "2026-11-01", passed: true, changeDate: "2026-11-20T10:00:00" }, // świeży
      { number: "4", closureDate: "2024-01-01", passed: false, changeDate: "2024-01-02T10:00:00" }, // odrzucony
    ];
    const full = selectProcessesForDetails(sample, { now, detailsDays: 90, maxDetails: 10 });
    expect(full.map((p) => p.number)).toEqual(["1", "3", "4"]);
    const incremental = selectProcessesForDetails(sample, { now, since: now, detailsDays: 90, maxDetails: 2 });
    expect(incremental.map((p) => p.number)).toEqual(["1", "3"]);
  });
});

describe("Sejm — akty ELI (Dz.U., M.P.)", () => {
  const du = loadFixture<{ items: RawEliAct[] }>("eli/DU-2026.json").items;
  const mp = loadFixture<{ items: RawEliAct[] }>("eli/MP-2026.json").items;

  it("mapuje ustawę z Dziennika Ustaw", () => {
    const act = du.find((a) => a.ELI === "DU/2026/1621")!;
    const item = mapEliAct(act)!;
    expect(item.externalId).toBe("sejm-eli-DU/2026/1621");
    expect(item.kind).toBe("USTAWA");
    expect(item.status).toBe("OPUBLIKOWANY");
    expect(item.institution).toBe("Sejm RP");
    expect(item.url).toBe("https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=WDU20260001621");
    expect(item.textUrl).toBe("https://api.sejm.gov.pl/eli/acts/DU/2026/1621/text.pdf");
    expect(item.documentDate?.toISOString()).toBe("2026-10-08T00:00:00.000Z"); // data aktu
    expect(item.publishedAt?.toISOString()).toBe("2026-12-04T00:00:00.000Z"); // data ogłoszenia
    expect(item.stage).toBe("Ogłoszono: Dz.U. 2026 poz. 1621 (obowiązujący)");
    expect(item.events).toEqual([{ label: "Ogłoszono: Dz.U. 2026 poz. 1621", date: item.publishedAt }]);
  });

  it("rozpoznaje rodzaje aktów i organ wydający", () => {
    const kinds = new Map(du.map((a) => [a.type, mapEliAct(a)!.kind]));
    expect(kinds.get("Rozporządzenie")).toBe("ROZPORZADZENIE");
    expect(kinds.get("Obwieszczenie")).toBe("INNE");
    expect(mp.map((a) => mapEliAct(a)!.kind).every((k) => k === "AKT_MP")).toBe(true);

    const energy = mapEliAct(mp.find((a) => a.ELI === "MP/2026/1203")!)!;
    expect(energy.institution).toBe("Minister Energii");
    expect(energy.domainSlugs).toEqual(["energetyka-i-klimat"]);
  });

  it("pomija akty indywidualne (odznaczenia, powołania)", () => {
    const skipped = mp.filter((a) => !isTrackedAct(a));
    expect(skipped.length).toBeGreaterThan(0);
    expect(skipped.every((a) => a.status === "akt indywidualny")).toBe(true);
  });

  it("wyprowadza organ z tytułu (dopełniacz → mianownik)", () => {
    expect(issuerFromTitle("Rozporządzenie Ministra Zdrowia z dnia 1 grudnia 2026 r. w sprawie")).toBe("Minister Zdrowia");
    expect(issuerFromTitle("Uchwała nr 237 Rady Ministrów z dnia 26 listopada 2026 r.")).toBe("Rada Ministrów");
    expect(issuerFromTitle("Zarządzenie nr 21/2026 Prezesa Narodowego Banku Polskiego z dnia 1 grudnia")).toBe(
      "Prezes Narodowego Banku Polskiego",
    );
    expect(issuerFromTitle("Oświadczenie rządowe z dnia 30 września 2026 r.")).toBeUndefined();
  });

  it("lata ELI: bieżący i poprzedni (konfigurowalne)", () => {
    expect(eliYears(new Date("2026-12-07"), 2)).toEqual([2026, 2025]);
    expect(eliYears(new Date("2026-12-07"), 1)).toEqual([2026]);
  });
});
