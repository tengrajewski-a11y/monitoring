import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { mergeWithRcl, organName, parseRclListPage, parseWykazCsv } from "./rcl";
import { loadFixtureText } from "./__fixtures__/load";

// Fixtura: 10 wierszy prawdziwego CSV „Wykazu prac legislacyjnych i programowych RM”
// (gov.pl, pobrane 07.12.2026; długie pola przycięte do 500 znaków).
const csv = loadFixtureText("rcl/wykaz-prac-rm.csv");
const now = new Date("2026-12-07T18:00:00Z");
const items = parseWykazCsv(csv, now);
const byNumber = (n: string) => items.find((i) => i.externalId === `rcl-wykaz-${n}`)!;

describe("parser CSV", () => {
  it("obsługuje cudzysłowy, podwojone cudzysłowy, nowe linie w polach i BOM", () => {
    const rows = parseCsv('﻿"a";"b"\r\n"x ""y""";"wiersz\nnowy"\r\n', ";");
    expect(rows).toEqual([
      ["a", "b"],
      ['x "y"', "wiersz\nnowy"],
    ]);
  });
});

describe("wykaz prac legislacyjnych RM (KPRM)", () => {
  it("wczytuje wszystkie projekty z fixtury", () => {
    expect(items).toHaveLength(10);
  });

  it("projekt przyjęty przez RM: status, data przyjęcia, bieżący tytuł bez „POPRZEDNI TYTUŁ”", () => {
    const uc2 = byNumber("UC2");
    expect(uc2.title).toBe("Projekt ustawy o rynku kryptoaktywów");
    expect(uc2.summary).toContain("Poprzedni tytuł: Projekt ustawy o kryptoaktywach.");
    expect(uc2.summary).toContain("Typ: C – projekty implementujące UE.");
    expect(uc2.status).toBe("PRZYJETY");
    expect(uc2.stage).toBe("Przyjęty przez Radę Ministrów (24.06.2025)");
    expect(uc2.institution).toBe("Minister Finansów");
    expect(uc2.kind).toBe("PROJEKT");
    expect(uc2.url).toBe("https://www.gov.pl/web/premier/projekt-ustawy-o-kryptoaktywach");
    expect(uc2.events?.map((e) => e.label)).toEqual([
      "Projekt w wykazie prac Rady Ministrów (UC2)",
      "Przyjęty przez Radę Ministrów (24.06.2025)",
    ]);
    // „2024-01-12 07:28” czasu warszawskiego (CET) = 06:28 UTC
    expect(uc2.documentDate?.toISOString()).toBe("2024-01-12T06:28:00.000Z");
  });

  it("tryb obiegowy i rozporządzenie RM", () => {
    expect(byNumber("RD199").stage).toBe("Przyjęty przez Radę Ministrów w trybie obiegowym (03.10.2025)");
    expect(byNumber("RD199").institution).toBe("Minister Rozwoju i Technologii");
  });

  it("projekty wycofane", () => {
    expect(byNumber("UC31").status).toBe("WYCOFANY");
    expect(byNumber("UC82").status).toBe("WYCOFANY");
    expect(byNumber("UC82").institution).toBe("Prezes UOKiK");
  });

  it("projekty w przygotowaniu: planowany termin, świeże jako NOWY", () => {
    const rd363 = byNumber("RD363");
    expect(rd363.status).toBe("NOWY");
    expect(rd363.stage).toBe("W przygotowaniu — planowane przyjęcie przez RM: II kwartał 2027 r.");
    expect(byNumber("UC165").status).toBe("W_TOKU");
  });

  it("inne dokumenty rządowe (uchwały, programy) mają rodzaj INNE", () => {
    expect(byNumber("ID308").kind).toBe("INNE");
  });

  it("klasyfikuje dziedziny na podstawie tytułu i celu projektu", () => {
    expect(byNumber("UD513").domainSlugs).toContain("zdrowie-i-farmacja");
    expect(byNumber("UC31").domainSlugs).toContain("cyfryzacja-i-telekomunikacja");
    expect(byNumber("UC82").domainSlugs).toContain("handel-i-e-commerce");
    expect(byNumber("UC165").domainSlugs).toContain("handel-i-e-commerce");
  });

  it("odrzuca CSV o nieoczekiwanych kolumnach", () => {
    expect(() => parseWykazCsv('"a";"b"\n"1";"2"\n')).toThrow(/nieoczekiwane kolumny/);
  });

  it("skróty organów: rozwija jednoznaczne, nieznane zostawia", () => {
    expect(organName("MZ")).toBe("Minister Zdrowia");
    expect(organName("Dyrektor RCB")).toBe("Dyrektor RCB");
  });
});

describe("RCL (legislacja.rcl.gov.pl) — parser listy", () => {
  // UWAGA: serwis RCL był niedostępny z sandboxa i dla zewnętrznych narzędzi (HTTP 503),
  // więc to minimalny HTML syntetyczny; parser korzysta tylko z linków /projekt/{id}
  // i tekstu wiersza, a nie z klas CSS.
  const html = `
    <table><tbody>
      <tr><td><a href="/projekt/12401234">Projekt ustawy o zmianie ustawy o krajowym systemie cyberbezpieczeństwa</a></td>
          <td>Minister Cyfryzacji</td><td>UC31</td><td>02-12-2026</td></tr>
      <tr><td><a href="https://legislacja.rcl.gov.pl/projekt/12405555">Projekt rozporządzenia Ministra Zdrowia w sprawie wykazu leków</a></td>
          <td>Minister Zdrowia</td><td></td><td>01-12-2026</td></tr>
      <tr><td><a href="/projekt/12405555">duplikat</a></td></tr>
    </tbody></table>`;

  it("wyciąga id, tytuł, numer z wykazu i datę", () => {
    const entries = parseRclListPage(html);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      id: "12401234",
      url: "https://legislacja.rcl.gov.pl/projekt/12401234",
      number: "UC31",
    });
    expect(entries[0].date?.toISOString()).toBe("2026-12-02T00:00:00.000Z");
    expect(entries[1].number).toBeUndefined();
  });

  it("łączy z wykazem po numerze, niedopasowane dodaje jako osobne pozycje", () => {
    const merged = mergeWithRcl(parseWykazCsv(csv, now), parseRclListPage(html));
    expect(merged).toHaveLength(11);
    const uc31 = merged.find((i) => i.externalId === "rcl-wykaz-UC31")!;
    expect(uc31.url).toBe("https://legislacja.rcl.gov.pl/projekt/12401234");
    const extra = merged.find((i) => i.externalId === "rcl-12405555")!;
    expect(extra.domainSlugs).toEqual(["zdrowie-i-farmacja"]);
  });
});
