import { describe, expect, it } from "vitest";
import {
  buildEurLexQuery,
  celexToKind,
  euInstitution,
  isCorrigendum,
  mapEurLexBindings,
  tidyTitle,
  type SparqlResponse,
} from "./eurlex";
import { loadFixture } from "./__fixtures__/load";

// Fixtura: przycięta odpowiedź endpointu SPARQL CELLAR (zapytanie z buildEurLexQuery), 07.12.2026.
const bindings = loadFixture<SparqlResponse>("eurlex/sparql-results.json").results!.bindings!;
const items = mapEurLexBindings(bindings);
const byCelex = (celex: string) => items.find((i) => i.externalId === `eurlex-${celex}`);

describe("EUR-Lex (SPARQL/CDM)", () => {
  it("zapytanie obejmuje dyrektywy, rozporządzenia, wnioski i komunikaty KE od podanej daty", () => {
    const q = buildEurLexQuery("2026-06-10");
    expect(q).toContain('FILTER(?date >= "2026-06-10"^^xsd:date)');
    for (const t of ["rt:DIR", "rt:REG_IMPL", "rt:REG_DEL", "rt:PROP_REG", "rt:PROP_DIR", "rt:COMMUNIC"]) {
      expect(q).toContain(t);
    }
    expect(q).toContain("language/POL");
  });

  it("CELEX → rodzaj dokumentu", () => {
    expect(celexToKind("32026L2649")).toBe("DYREKTYWA_UE");
    expect(celexToKind("32026R2648")).toBe("ROZPORZADZENIE_UE");
    expect(celexToKind("52026PC1150")).toBe("WNIOSEK_UE");
    expect(celexToKind("52026DC0680")).toBe("KOMUNIKAT_UE");
    expect(celexToKind("62026CJ0001")).toBe("INNE");
    expect(isCorrigendum("32018R0858R(10)")).toBe(true);
    expect(isCorrigendum("32026R2648")).toBe(false);
  });

  it("pomija sprostowania i akty spoza monitorowanych dziedzin", () => {
    expect(byCelex("32018R0858R(10)")).toBeUndefined();
    expect(byCelex("32026R2656")).toBeUndefined(); // cło wyrównawcze
    expect(byCelex("32026R2550")).toBeUndefined(); // sankcje za cyberataki (wykluczenie)
    expect(byCelex("32026R2511")).toBeUndefined(); // biocyd „hydrogen peroxide” ≠ wodór
    expect(byCelex("32026L2653")).toBeUndefined(); // VAT
  });

  it("mapuje dyrektywę z polskim tytułem, linkami EUR-Lex PL i datą", () => {
    const dir = byCelex("32026L2649")!;
    expect(dir.kind).toBe("DYREKTYWA_UE");
    expect(dir.status).toBe("OPUBLIKOWANY");
    expect(dir.title).toMatch(/^Dyrektywa Parlamentu Europejskiego i Rady \(UE\) 2026\/2649/);
    expect(dir.summary).toMatch(/^Directive \(EU\) 2026\/2649 .* \(CELEX: 32026L2649\)$/);
    expect(dir.institution).toBe("Parlament Europejski i Rada UE");
    expect(dir.url).toBe("https://eur-lex.europa.eu/legal-content/PL/TXT/?uri=CELEX:32026L2649");
    expect(dir.textUrl).toBe("https://eur-lex.europa.eu/legal-content/PL/TXT/PDF/?uri=CELEX:32026L2649");
    expect(dir.documentDate?.toISOString()).toBe("2026-11-25T00:00:00.000Z");
    expect(dir.domainSlugs).toEqual(["zdrowie-i-farmacja"]);
  });

  it("wniosek KE bez polskiego tytułu: tytuł angielski, status w toku", () => {
    const prop = byCelex("52026PC1150")!;
    expect(prop.kind).toBe("WNIOSEK_UE");
    expect(prop.status).toBe("W_TOKU");
    expect(prop.institution).toBe("Komisja Europejska");
    expect(prop.title).toMatch(/^Proposal for a REGULATION .* energy security/);
    expect(prop.domainSlugs).toEqual(["energetyka-i-klimat"]);
  });

  it("komunikat KE: skraca nagłówek adresatów", () => {
    expect(byCelex("52026DC0680")!.title).toBe("Komunikat Komisji: Podejście UE do bezpieczeństwa dzieci w internecie");
    expect(byCelex("52026DC1170")!.title).toBe(
      "Communication from the Commission: European Union strategy for fusion energy leadership",
    );
    expect(tidyTitle("Regulation (EU) 2026/1")).toBe("Regulation (EU) 2026/1");
  });

  it("instytucja z tytułu: Komisja, Rada, PE i Rada", () => {
    expect(byCelex("32026R1470")!.institution).toBe("Komisja Europejska");
    expect(byCelex("32026R2099")!.institution).toBe("Komisja Europejska");
    expect(euInstitution("Council Directive (EU) 2026/2653 of 30 November 2026", "DYREKTYWA_UE")).toBe("Rada UE");
    expect(
      euInstitution(
        "Commission Implementing Regulation (EU) 2026/2520 pursuant to Regulation (EU) 2024/573 of the European Parliament and of the Council",
        "ROZPORZADZENIE_UE",
      ),
    ).toBe("Komisja Europejska");
  });

  it("klasyfikuje dziedziny po angielskich słowach kluczowych", () => {
    expect(byCelex("52026PC1100")!.domainSlugs).toContain("handel-i-e-commerce");
    expect(byCelex("32026R2108")!.domainSlugs).toEqual(["handel-i-e-commerce"]); // kodeks celny
    expect(byCelex("52026PC0616")!.domainSlugs).toEqual(["energetyka-i-klimat"]); // ETS
  });
});
