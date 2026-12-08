import { describe, expect, it } from "vitest";
import { classifyEuTitleToDomainSlugs, classifyTextToDomainSlugs, keywordToRegex } from "./domains";

// Prawdziwe tytuły z API Sejmu (procesy, ELI) i wykazu prac RM (12.2026).
const cases: Array<[string, string[]]> = [
  ["Rządowy projekt ustawy o zmianie ustawy o odnawialnych źródłach energii oraz niektórych innych ustaw", ["energetyka-i-klimat"]],
  ["Rządowy projekt ustawy o zmianie ustawy o promowaniu wytwarzania energii elektrycznej w morskich farmach wiatrowych", ["energetyka-i-klimat"]],
  ["Obwieszczenie Ministra Energii z dnia 4 grudnia 2026 r. w sprawie maksymalnej ceny paliw ciekłych na stacji paliw", ["energetyka-i-klimat"]],
  ["Rządowy projekt ustawy o zmianie ustawy o funkcjonowaniu górnictwa węgla kamiennego", ["energetyka-i-klimat"]],
  ["Rządowy projekt ustawy o zmianie ustawy o działalności leczniczej oraz ustawy o systemie informacji w ochronie zdrowia", ["zdrowie-i-farmacja"]],
  ["Rozporządzenie Ministra Zdrowia z dnia 30 czerwca 2025 r. zmieniające rozporządzenie w sprawie wysyłkowej sprzedaży produktów leczniczych", ["zdrowie-i-farmacja", "handel-i-e-commerce"]],
  ["Rządowy projekt ustawy o zmianie ustawy o krajowym systemie cyberbezpieczeństwa oraz niektórych innych ustaw", ["cyfryzacja-i-telekomunikacja"]],
  ["Rządowy projekt ustawy o systemach sztucznej inteligencji", ["technologie"]],
  ["Microsoft zbuduje centrum danych pod Warszawą", ["technologie"]],
  ["Robotnicy w fabryce", []],
  ["Rządowy projekt ustawy - Prawo komunikacji elektronicznej", ["cyfryzacja-i-telekomunikacja"]],
  ["Rządowy projekt ustawy o zmianie ustawy o ograniczeniu handlu w niedziele i święta oraz w niektóre inne dni", ["handel-i-e-commerce"]],
  ["Rządowy projekt ustawy o zmianie ustawy o gospodarce opakowaniami i odpadami opakowaniowymi oraz niektórych innych ustaw", ["handel-i-e-commerce"]],
  ["Poselski projekt ustawy o zmianie ustawy o ochronie konkurencji i konsumentów", ["handel-i-e-commerce"]],
];

// Fałszywe trafienia, które wyeliminowano (krótkie podciągi, nazwy resortów, weterynaria).
const negatives: string[] = [
  "Rządowy projekt ustawy o zdrowiu zwierząt",
  "Poselski projekt ustawy o zmianie ustawy o zawodzie lekarza weterynarii i izbach lekarsko-weterynaryjnych",
  "Rozporządzenie Ministra Rolnictwa i Rozwoju Wsi z dnia 11 marca 2026 r. w sprawie przyznawania płatności rolno-środowiskowo-klimatycznych",
  "Zarządzenie Prezesa Rady Ministrów w sprawie nadania statutu Ministerstwu Klimatu i Środowiska",
  "Rozporządzenie Ministra Rolnictwa i Rozwoju Wsi z dnia 28 lutego 2026 r. w sprawie wykształcenia osób przeprowadzających badania z określoną częstotliwością",
  "Ustawa o zmianie ustawy o systemie oświaty — godziny lekcyjne",
  "Poselski projekt ustawy o przeciwdziałaniu handlowi ludźmi",
  "Uchwała Sejmu w sprawie upamiętnienia — może to być ważne",
];

describe("klasyfikacja dziedzin (polskie tytuły)", () => {
  it.each(cases)("%s", (title, expected) => {
    expect(classifyTextToDomainSlugs(title).sort()).toEqual([...expected].sort());
  });

  it.each(negatives)("bez dziedziny: %s", (title) => {
    expect(classifyTextToDomainSlugs(title)).toEqual([]);
  });

  it("krótkie słowa kluczowe dopasowują się tylko jako całe wyrazy", () => {
    expect(keywordToRegex("lek").test("elektronicznej")).toBe(false);
    expect(keywordToRegex("lek").test("nowy lek na receptę")).toBe(true);
    expect(keywordToRegex("OZE").test("może")).toBe(false);
    expect(keywordToRegex("OZE").test("instalacje OZE")).toBe(true);
    // rdzeń od początku wyrazu, nie w środku
    expect(keywordToRegex("refundac").test("refundacji")).toBe(true);
    expect(keywordToRegex("cyber").test("supercyberowy")).toBe(false);
  });
});

describe("klasyfikacja dziedzin (EUR-Lex, tytuły angielskie)", () => {
  it("dopasowuje angielskie terminy i stosuje wykluczenia", () => {
    expect(classifyEuTitleToDomainSlugs("Proposal for a REGULATION on strengthening energy security in the electricity and gas sectors")).toEqual(["energetyka-i-klimat"]);
    expect(classifyEuTitleToDomainSlugs("Directive (EU) 2026/2649 on the Union code relating to medicinal products for human use")).toEqual(["zdrowie-i-farmacja"]);
    expect(classifyEuTitleToDomainSlugs("granting a Union authorisation for the biocidal product family Hydrogen Peroxide")).toEqual([]);
    expect(classifyEuTitleToDomainSlugs("implementing Regulation (EU) 2019/796 concerning restrictive measures against cyber-attacks")).toEqual([]);
    expect(classifyEuTitleToDomainSlugs("on animal health requirements for movements of dogs")).toEqual([]);
  });
});
