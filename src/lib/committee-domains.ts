/**
 * Komisje sejmowe właściwe dla dziedzin (branż) monitoringu.
 *
 * Komisje nie są tagowane dziedzinami w bazie (to publiczne dane Sejmu), więc
 * globalny filtr branż stosuje do nich to statyczne przypisanie: na /komisje
 * komisje właściwe dla wybranych branż są wyróżnione, a na pulpicie
 * posiedzenia zawężone do nich. Klucz — kod komisji z API Sejmu.
 */
export const COMMITTEE_DOMAINS: Record<string, readonly string[]> = {
  ESK: ["energetyka-i-klimat"], // Energii, Klimatu i Aktywów Państwowych
  OSZ: ["energetyka-i-klimat"], // Ochrony Środowiska, Zasobów Naturalnych i Leśnictwa
  GMZ: ["energetyka-i-klimat"], // Gospodarki Morskiej (morska energetyka wiatrowa)
  ZDR: ["zdrowie-i-farmacja", "tyton"], // Zdrowia (także wyroby tytoniowe i nikotynowe)
  CNT: ["cyfryzacja-i-telekomunikacja", "technologie"], // Cyfryzacji, Innowacyjności i Nowoczesnych Technologii
  INF: ["cyfryzacja-i-telekomunikacja"], // Infrastruktury (łączność, telekomunikacja)
  GOR: ["handel-i-e-commerce", "technologie", "energetyka-i-klimat"], // Gospodarki i Rozwoju
  DER: ["handel-i-e-commerce"], // do Spraw Deregulacji
  FPB: ["tyton", "handel-i-e-commerce"], // Finansów Publicznych (akcyza, podatki)
  SUE: ["energetyka-i-klimat", "technologie", "handel-i-e-commerce"], // do Spraw Unii Europejskiej
};

/** Dziedziny właściwe dla komisji (pusta lista = komisja ogólna). */
export function committeeDomains(code: string): readonly string[] {
  return COMMITTEE_DOMAINS[code.toUpperCase()] ?? [];
}

/** Kody komisji właściwych dla którejkolwiek z podanych dziedzin. */
export function committeeCodesForDomains(slugs: readonly string[]): string[] {
  if (slugs.length === 0) return [];
  return Object.entries(COMMITTEE_DOMAINS)
    .filter(([, domains]) => domains.some((d) => slugs.includes(d)))
    .map(([code]) => code);
}
