import type { ConnectorOptions, ConnectorResult, NormalizedItem, NormalizedItemKind, NormalizedItemStatus } from "../types";
import { classifyEuTitleToDomainSlugs } from "../domains";
import { envInt, errorMessage, fetchJson } from "./http";
import { parseDateOnly } from "./dates";
import { cleanText } from "./text";

/**
 * Konektor do unijnej bazy aktów prawnych EUR-Lex, poprzez publiczny endpoint SPARQL
 * repozytorium CELLAR (ontologia CDM): https://publications.europa.eu/webapi/rdf/sparql
 *
 * Jedno zapytanie pobiera wszystkie dyrektywy, rozporządzenia (także wykonawcze
 * i delegowane), wnioski ustawodawcze KE (COM/PC) i komunikaty KE (COM/DC) z ostatnich
 * EURLEX_DAYS dni (domyślnie 365) — z tytułem angielskim i, jeśli jest, polskim.
 * Klasyfikacja do dziedzin odbywa się lokalnie na tytule angielskim (`euKeywords`
 * z domains.ts); pozycje bez dziedziny są pomijane. Zapytanie trwa zwykle 1–3 s.
 *
 * Import przyrostowy nie jest potrzebny (jedno tanie zapytanie) — `since` jest ignorowane.
 * W razie niedostępności endpointu zwracane są dane przykładowe (isFallback: true).
 */

const SPARQL_ENDPOINT = "https://publications.europa.eu/webapi/rdf/sparql";
const LANG = "http://publications.europa.eu/resource/authority/language";

/** Typy zasobów CDM, które monitorujemy. */
export const EU_RESOURCE_TYPES = [
  "DIR",
  "DIR_IMPL",
  "DIR_DEL",
  "REG",
  "REG_IMPL",
  "REG_DEL",
  "PROP_REG",
  "PROP_DIR",
  "COMMUNIC",
] as const;

type SparqlValue = { value: string };

export type SparqlBinding = {
  work?: SparqlValue;
  celex?: SparqlValue;
  date?: SparqlValue;
  type?: SparqlValue;
  titleEn?: SparqlValue;
  titlePl?: SparqlValue;
};

export type SparqlResponse = {
  results?: { bindings?: SparqlBinding[] };
};

export function buildEurLexQuery(sinceDate: string, limit = 5000): string {
  const types = EU_RESOURCE_TYPES.map((t) => `rt:${t}`).join(" ");
  return `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
PREFIX rt: <http://publications.europa.eu/resource/authority/resource-type/>
SELECT ?work ?celex ?date ?type ?titleEn ?titlePl WHERE {
  ?work cdm:resource_legal_id_celex ?celex ;
        cdm:work_date_document ?date ;
        cdm:work_has_resource-type ?type .
  FILTER(?date >= "${sinceDate}"^^xsd:date)
  VALUES ?type { ${types} }
  ?expEn cdm:expression_belongs_to_work ?work ;
         cdm:expression_uses_language <${LANG}/ENG> ;
         cdm:expression_title ?titleEn .
  OPTIONAL {
    ?expPl cdm:expression_belongs_to_work ?work ;
           cdm:expression_uses_language <${LANG}/POL> ;
           cdm:expression_title ?titlePl .
  }
}
ORDER BY DESC(?date)
LIMIT ${limit}
`.trim();
}

/** Sprostowania (CELEX z sufiksem „R(nn)”) pomijamy — to nie są nowe akty. */
export function isCorrigendum(celex: string): boolean {
  return /R\(\d+\)$/.test(celex);
}

/** CELEX → rodzaj: 3yyyyL = dyrektywa, 3yyyyR = rozporządzenie, 5yyyyPC = wniosek KE, 5yyyyDC = komunikat KE. */
export function celexToKind(celex: string): NormalizedItemKind {
  if (/^3\d{4}L/.test(celex)) return "DYREKTYWA_UE";
  if (/^3\d{4}R/.test(celex)) return "ROZPORZADZENIE_UE";
  if (/^5\d{4}PC/.test(celex)) return "WNIOSEK_UE";
  if (/^5\d{4}DC/.test(celex)) return "KOMUNIKAT_UE";
  return "INNE";
}

/** Instytucja autorska wyprowadzona z angielskiego tytułu i rodzaju dokumentu. */
export function euInstitution(titleEn: string, kind: NormalizedItemKind): string {
  if (kind === "WNIOSEK_UE" || kind === "KOMUNIKAT_UE") return "Komisja Europejska";
  if (/^Commission\b/i.test(titleEn)) return "Komisja Europejska";
  if (/^Council\b/i.test(titleEn)) return "Rada UE";
  // „Directive (EU) 2026/2649 of the European Parliament and of the Council of …” — tylko na początku tytułu.
  if (/^\S+(?:\s+\(EU(?:, Euratom)?\))?\s+\S+\s+of the European Parliament and of the Council/i.test(titleEn)) {
    return "Parlament Europejski i Rada UE";
  }
  return "Unia Europejska";
}

function euStage(kind: NormalizedItemKind, type: string): { status: NormalizedItemStatus; stage: string } {
  if (kind === "WNIOSEK_UE") return { status: "W_TOKU", stage: "Wniosek Komisji Europejskiej" };
  if (kind === "KOMUNIKAT_UE") return { status: "OPUBLIKOWANY", stage: "Komunikat Komisji Europejskiej" };
  const variant = type.endsWith("_IMPL") ? " wykonawcze" : type.endsWith("_DEL") ? " delegowane" : "";
  const base = kind === "DYREKTYWA_UE" ? "Dyrektywa" : "Rozporządzenie";
  return { status: "OPUBLIKOWANY", stage: `${base}${variant ? ` (akt${variant})` : ""} — przyjęto` };
}

/** Tytuły komunikatów zaczynają się nagłówkiem adresatów — skracamy go. */
export function tidyTitle(title: string): string {
  const m = title.match(
    /^(COMMUNICATION FROM THE COMMISSION|KOMUNIKAT KOMISJI)\s+(?:TO|DO)\s+[\p{Lu}\s,.'’-]+?\s+(?=\p{Lu}\p{Ll})/u,
  );
  if (!m) return title.trim();
  const label = m[1].startsWith("KOMUNIKAT") ? "Komunikat Komisji" : "Communication from the Commission";
  return `${label}: ${title.slice(m[0].length).trim()}`;
}

export function mapBinding(b: SparqlBinding): NormalizedItem | null {
  const celex = cleanText(b.celex?.value);
  const titleEn = cleanText(b.titleEn?.value);
  if (!celex || !titleEn || isCorrigendum(celex)) return null;
  const kind = celexToKind(celex);
  if (kind === "INNE") return null;

  const domainSlugs = classifyEuTitleToDomainSlugs(titleEn);
  if (domainSlugs.length === 0) return null;

  const titlePl = cleanText(b.titlePl?.value);
  const type = b.type?.value.split("/").pop() ?? "";
  const { status, stage } = euStage(kind, type);
  const date = parseDateOnly(b.date?.value);

  return {
    externalId: `eurlex-${celex}`,
    kind,
    status,
    title: tidyTitle(titlePl ?? titleEn),
    summary: titlePl ? `${tidyTitle(titleEn)} (CELEX: ${celex})` : `CELEX: ${celex}`,
    stage,
    institution: euInstitution(titleEn, kind),
    url: `https://eur-lex.europa.eu/legal-content/PL/TXT/?uri=CELEX:${encodeURIComponent(celex)}`,
    textUrl: `https://eur-lex.europa.eu/legal-content/PL/TXT/PDF/?uri=CELEX:${encodeURIComponent(celex)}`,
    documentDate: date,
    publishedAt: date,
    domainSlugs,
    events: date ? [{ label: stage, date }] : undefined,
    raw: { celex, type, work: b.work?.value, date: b.date?.value },
  };
}

/** Mapuje wyniki zapytania: odrzuca sprostowania i pozycje spoza dziedzin, deduplikuje po CELEX. */
export function mapEurLexBindings(bindings: SparqlBinding[]): NormalizedItem[] {
  const byId = new Map<string, NormalizedItem>();
  for (const b of bindings) {
    const item = mapBinding(b);
    if (item && !byId.has(item.externalId)) byId.set(item.externalId, item);
  }
  return [...byId.values()];
}

export async function runSparqlQuery(query: string, timeoutMs = 20_000): Promise<SparqlBinding[]> {
  const json = await fetchJson<SparqlResponse>(SPARQL_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/sparql-results+json",
    },
    body: new URLSearchParams({ query }).toString(),
    timeoutMs,
    retries: 2,
  });
  const bindings = json.results?.bindings;
  if (!Array.isArray(bindings)) throw new Error("Nieoczekiwany format odpowiedzi SPARQL (brak results.bindings)");
  return bindings;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function fetchEurLexItems(_opts: ConnectorOptions = {}): Promise<ConnectorResult> {
  try {
    const days = envInt("EURLEX_DAYS", 365);
    const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
    const bindings = await runSparqlQuery(buildEurLexQuery(since));
    const items = mapEurLexBindings(bindings);

    if (items.length === 0) {
      throw new Error(
        `SPARQL zwrócił ${bindings.length} dokumentów, ale żaden nie pasuje do dziedzin — prawdopodobna zmiana kontraktu`,
      );
    }
    return { items, isFallback: false };
  } catch (err) {
    return {
      items: eurLexFallbackItems(),
      isFallback: true,
      errorMessage: errorMessage(err),
    };
  }
}

/** Dane przykładowe używane, gdy endpoint SPARQL EUR-Lex jest niedostępny. */
export function eurLexFallbackItems(): NormalizedItem[] {
  const now = new Date();
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

  return [
    {
      externalId: "eurlex-demo-32026r0140",
      kind: "ROZPORZADZENIE_UE",
      status: "OPUBLIKOWANY",
      title: "Regulation (EU) 2026/140 on accelerating permitting for renewable energy grid connections",
      institution: "Unia Europejska",
      url: "https://eur-lex.europa.eu/legal-content/PL/TXT/?uri=CELEX:32026R0140",
      documentDate: daysAgo(40),
      domainSlugs: ["energetyka-i-klimat"],
    },
    {
      externalId: "eurlex-demo-32025l0879",
      kind: "DYREKTYWA_UE",
      status: "OPUBLIKOWANY",
      title: "Directive (EU) 2025/879 amending rules on clinical trials transparency for medicinal products",
      institution: "Unia Europejska",
      url: "https://eur-lex.europa.eu/legal-content/PL/TXT/?uri=CELEX:32025L0879",
      documentDate: daysAgo(90),
      domainSlugs: ["zdrowie-i-farmacja"],
    },
    {
      externalId: "eurlex-demo-32026r0055",
      kind: "ROZPORZADZENIE_UE",
      status: "OPUBLIKOWANY",
      title: "Regulation (EU) 2026/55 implementing the Artificial Intelligence Act — high-risk system requirements",
      institution: "Unia Europejska",
      url: "https://eur-lex.europa.eu/legal-content/PL/TXT/?uri=CELEX:32026R0055",
      documentDate: daysAgo(25),
      domainSlugs: ["cyfryzacja-i-telekomunikacja"],
    },
    {
      externalId: "eurlex-demo-32025l0412",
      kind: "DYREKTYWA_UE",
      status: "OPUBLIKOWANY",
      title: "Directive (EU) 2025/412 on consumer protection in online marketplaces and distance selling",
      institution: "Unia Europejska",
      url: "https://eur-lex.europa.eu/legal-content/PL/TXT/?uri=CELEX:32025L0412",
      documentDate: daysAgo(70),
      domainSlugs: ["handel-i-e-commerce"],
    },
  ];
}
