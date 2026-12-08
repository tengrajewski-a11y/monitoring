/**
 * Definicja dziedzin monitoringu i słów kluczowych używanych do automatycznej
 * klasyfikacji dokumentów pobranych z Sejmu, RCL i EUR-Lex.
 *
 * Dodanie nowej dziedziny: dopisz wpis tutaj, uruchom `npm run db:seed`.
 *
 * Zasady dopasowania słów kluczowych (`keywords`, polskie):
 *  - słowo kluczowe to RDZEŃ dopasowywany od POCZĄTKU wyrazu, bez względu na
 *    wielkość liter („refundac” pasuje do „refundacji”, ale nie do „przyrefundac…”),
 *  - frazy wielowyrazowe dopasowywane są wyraz po wyrazie, każdy jako rdzeń
 *    („wyrob medyczn” pasuje do „wyrobów medycznych”),
 *  - słowa krótkie (≤ 4 znaki, np. „OZE”, „NFZ”, „lek”, „leki”) oraz skrótowce
 *    pisane wielkimi literami muszą wystąpić jako CAŁY wyraz — dzięki temu
 *    „lek” nie łapie „elektronicznej” ani „lekcyjnego”, a „OZE” nie łapie „może”.
 *
 * `euKeywords` (angielskie) służą do zapytań SPARQL do EUR-Lex i są
 * dopasowywane jako wyrażenie regularne bez rozróżniania wielkości liter;
 * `euExclude` wycina typowe fałszywe trafienia.
 */

export type DomainDefinition = {
  slug: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  order: number;
  keywords: string[];
  /** Angielskie terminy używane do wyszukiwania w EUR-Lex/CELLAR (tytuły angielskie). */
  euKeywords: string[];
  /** Angielskie frazy wykluczające (fałszywe trafienia w tytułach EUR-Lex). */
  euExclude?: string[];
  /** Polskie frazy usuwane z tekstu przed dopasowaniem (np. „handel ludźmi” ≠ handel). */
  keywordExclusions?: string[];
};

export const DOMAINS: DomainDefinition[] = [
  {
    slug: "energetyka-i-klimat",
    name: "Energetyka i klimat",
    description:
      "Prawo energetyczne, odnawialne źródła energii, transformacja energetyczna, ETS, polityka klimatyczna.",
    color: "#1E6F5C",
    icon: "bolt",
    order: 1,
    keywords: [
      "energi", "energetyk", "energetyczn", "elektroenergetyczn", "energochłonn", "OZE", "odnawialn",
      "fotowoltai", "wiatrow", "wiatrak", "elektrowni", "elektrociepłowni", "ciepłownic",
      "ciepła systemow", "gaz ziemn", "gazow", "biogaz", "biometan", "wodór", "wodor",
      "paliw", "klimat", "emisji gaz", "emisji CO2", "emisji zanieczyszcz", "emisjami gaz",
      "niskoemisyjn", "zeroemisyjn", "bezemisyjn", "ETS", "uprawnie do emisji",
      "dekarbonizac", "magazyn energii", "magazynowani energii", "efektywnoś energetyczn",
      "węgiel", "węgla", "węglow", "elektromobilnoś", "pomp ciepła",
      "sieci przesyłow", "sieci dystrybucyjn", "Urzęd Regulacji Energetyki",
    ],
    euKeywords: [
      "energy", "renewable", "electricity", "natural gas", "gas market", "emission allowance",
      "emissions trading", "greenhouse gas", "climate", "decarbonis", "decarboniz", "hydrogen",
      "methane", "carbon border", "carbon removal", "CO2 emission", "nuclear", "biofuel",
      "heat pump",
    ],
    euExclude: ["hydrogen peroxide", "biocidal product family", "animal by-products"],
    // Sama nazwa resortu („Ministra Klimatu i Środowiska”) ani płatności rolno-
    // środowiskowo-klimatyczne nie przesądzają o temacie energetyczno-klimatycznym.
    keywordExclusions: [
      "Ministr Klimatu", "Ministerstw Klimatu", "na rzecz klimatu", "rolno-środowiskowo-klimatyczn",
      "zjawisk klimatyczn", "lecznicze klimatu",
    ],
  },
  {
    slug: "zdrowie-i-farmacja",
    name: "Zdrowie i farmacja",
    description:
      "Prawo farmaceutyczne, refundacja leków, wyroby medyczne, ochrona zdrowia, badania kliniczne.",
    color: "#8E3B46",
    icon: "cross",
    order: 2,
    keywords: [
      "zdrowi", "zdrowotn", "farmaceut", "farmacj", "lek", "leki", "leków", "lekami", "lekom",
      "lecznic", "leczeni", "refundac", "wyrob medyczn", "aptek", "badani klinicz", "NFZ",
      "szpital", "pacjent", "epidemi", "sanitarn", "medyczn", "psychoaktywn", "lekarz",
      "lekarsk", "pielęgniar", "szczepi", "zakaże", "zakaźn", "psychiatr", "psychoterap",
      "onkolog", "nowotwor", "transplant", "ratownictw medyczn", "Rzecznik Praw Pacjenta",
    ],
    euKeywords: [
      "medicinal product", "medicines", "pharmaceutical", "medical device", "in vitro diagnostic",
      "clinical trial", "public health", "health data", "health technology", "healthcare",
      "patient", "tobacco", "cancer", "vaccin", "European Medicines Agency",
      "communicable disease", "epidemiological surveillance",
    ],
    euExclude: ["animal health", "plant health", "veterinary"],
    // Weterynaria (zdrowie zwierząt, lekarze weterynarii) to nie ochrona zdrowia ludzi.
    keywordExclusions: [
      "zdrow zwierząt", "lekarz weterynari", "lekarsko-weterynaryjn", "leczniczych weterynaryjn",
      "leczniczymi weterynaryjn", "weterynaryjn produktów leczniczych",
    ],
  },
  {
    slug: "cyfryzacja-i-telekomunikacja",
    name: "Cyfryzacja i telekomunikacja",
    description:
      "AI Act, prawo telekomunikacyjne, cyberbezpieczeństwo, ochrona danych osobowych, usługi cyfrowe.",
    color: "#2A4B8D",
    icon: "cpu",
    order: 3,
    keywords: [
      "cyfryzac", "cyfrow", "telekomunikac", "cyber",
      "dan osobow", "RODO", "usług cyfrow", "sieci telekomunikac", "komunikacj elektroniczn",
      "łącznoś elektroniczn", "informatyzac", "teleinformatyczn", "e-usług", "domen internetow",
      "internet", "internec", "drog elektroniczn", "przetwarzani danych", "platform cyfrow", "platform internetow", "DSA", "DMA", "NIS2",
      "krajow system cyberbezpieczeństwa", "podpis elektroniczn", "doręcze elektroniczn",
      "identyfikacj elektroniczn", "usług zaufania", "mObywatel", "5G", "radiokomunikac", "Przeznaczeń Częstotliwości",
      "rezerwacj częstotliwoś", "częstotliwości radiow", "urządze radiow",
    ],
    euKeywords: [
      "cybersecurity", "cyber resilience", "digital", "personal data",
      "electronic communications", "telecommunications", "gigabit", "online platform",
      "data act", "data governance", "electronic identification", "trust services",
      "5G", "radio spectrum", "ENISA", "online", "internet", "cyber",
    ],
    euExclude: ["digitalisation of case management", "restrictive measures against cyber-attacks"],
  },
  {
    slug: "handel-i-e-commerce",
    name: "Handel i e-commerce",
    description:
      "Prawo konsumenckie, handel elektroniczny, platformy sprzedażowe, płatności, logistyka handlowa.",
    color: "#B8722A",
    icon: "shopping-bag",
    order: 5,
    keywords: [
      "handel", "handlu", "e-commerce", "konsument", "konsumenck", "wysyłkow",
      "sprzedaż na odległoś", "sprzedaży na odległoś", "sprzedaż internetow",
      "sprzedaży internetow", "kas rejestrując", "drog elektroniczn", "jakoś handlow",
      "platform sprzedażow", "płatnicz", "reklam", "zawieran na odległoś", "detaliczn",
      "sprzedaż hurtow", "sprzedaży hurtow", "hurtowni", "marketplace", "opakowa", "kaucyjn", "logistyk", "sieci handlow",
      "praktyk handlow", "nieuczciw konkurenc", "pocztow", "przesył kurierski",
      "Urzęd Ochrony Konkurencji i Konsumentów", "UOKiK", "ochron konkurencj",
      "bezpieczeństw produkt", "nadzor rynk",
    ],
    euKeywords: [
      "consumer", "e-commerce", "electronic commerce", "online marketplace", "distance contract",
      "retail", "payment services", "instant payment", "late payment", "packaging",
      "product safety", "unfair commercial", "customs code", "customs duty relief",
      "low-value consignment", "market surveillance", "parcel delivery",
    ],
    euExclude: ["final consumers of fuels"],
    keywordExclusions: ["handl ludźmi", "handel ludźmi"],
  },
  {
    slug: "technologie",
    name: "Technologie i AI",
    description:
      "Sztuczna inteligencja i AI Act, centra danych, chmura obliczeniowa, półprzewodniki, superkomputery i technologie kwantowe, robotyka i drony, nowe technologie.",
    color: "#6B3FA0",
    icon: "sparkles",
    order: 4,
    keywords: [
      "sztuczn inteligencj", "AI Act", "akt w sprawie sztucznej inteligencji", "AI",
      "centr danych", "centrum danych", "centrów danych", "data center", "data centre",
      "chmur obliczeniow", "usług chmurow", "półprzewodnik", "mikroprocesor", "chipów", "chipy", "chipach",
      "superkomputer", "obliczeń dużej mocy", "kwantow", "robotyk", "robotyzac", "robot przemysłow",
      "drony", "dronów", "dronami", "dronach",
      "bezzałogow statk powietrzn", "nowych technologi", "nowe technologie", "nowoczesnych technologi",
      "uczeni maszynow", "model językow", "blockchain", "kryptoaktyw",
      "gigafabryk", "fabryk AI", "Big Tech",
    ],
    euKeywords: [
      "artificial intelligence", "AI Act", "data centre", "data center", "semiconductor", "Chips Act",
      "quantum", "high-performance computing", "EuroHPC", "cloud", "robotics", "crypto-asset",
      "AI gigafactor", "unmanned aircraft",
    ],
    euExclude: ["quantum of", "point cloud"],
  },
  {
    slug: "tyton",
    name: "Tytoń i wyroby nikotynowe",
    description:
      "Wyroby tytoniowe, e-papierosy, saszetki i inne wyroby nikotynowe, akcyza na tytoń, ograniczenia sprzedaży i reklamy, ochrona zdrowia przed skutkami palenia.",
    color: "#6E6A2F",
    icon: "leaf",
    order: 6,
    keywords: [
      "tytoń", "tytoni", "tytoniow", "wyrob tytoniow", "papieros", "e-papieros",
      "papierosów elektroniczn", "papierosy elektroniczn", "nikotyn",
      "wyrob nowatorsk", "podgrzewacz tytoniu", "susz tytoniow", "palenia tytoniu",
      "palenie tytoniu", "płyn do papierosów", "akcyz na wyrob tytoniow",
      "akcyzy na wyroby tytoniowe", "tobacco",
    ],
    euKeywords: [
      "tobacco", "nicotine", "cigarette", "e-cigarette", "smoking", "smoke-free",
      "heated tobacco", "excise duty on manufactured tobacco",
    ],
    euExclude: ["smoke detector"],
  },
];

/* ------------------------------------------------------------------------ */
/* Klasyfikacja tekstów polskich                                             */
/* ------------------------------------------------------------------------ */

const LETTER = "\\p{L}\\p{N}";

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isWholeWordKeyword(kw: string): boolean {
  const word = kw.trim();
  if (word.includes(" ")) return false;
  if (word.length <= 4) return true;
  // Skrótowce: OZE, NFZ, RODO, UOKiK, NIS2 — całe wyrazy, z rozróżnieniem prefiksu.
  return /^[A-ZĄĆĘŁŃÓŚŹŻ0-9][A-ZĄĆĘŁŃÓŚŹŻ0-9a-z]*$/.test(word) && /[A-Z].*[A-Z]/.test(word);
}

/** Buduje wyrażenie regularne dla jednego słowa kluczowego (patrz zasady na górze pliku). */
export function keywordToRegex(kw: string): RegExp {
  const trimmed = kw.trim();
  if (isWholeWordKeyword(trimmed)) {
    return new RegExp(`(?<![${LETTER}])${escapeRegex(trimmed)}(?![${LETTER}])`, "iu");
  }
  const words = trimmed.split(/\s+/).map((w) => `${escapeRegex(w)}[${LETTER}-]*`);
  return new RegExp(`(?<![${LETTER}])${words.join("[\\s\\u00a0]+")}`, "iu");
}

type CompiledDomain = {
  slug: string;
  keywords: Array<{ term: string; re: RegExp }>;
  exclusions: RegExp[];
};

const COMPILED: CompiledDomain[] = DOMAINS.map((d) => ({
  slug: d.slug,
  keywords: d.keywords.map((term) => ({ term, re: keywordToRegex(term) })),
  exclusions: (d.keywordExclusions ?? []).map(
    (phrase) => new RegExp(keywordToRegex(phrase).source, "giu"),
  ),
}));

function prepare(text: string, domain: CompiledDomain): string {
  let out = text.replace(/\s+/g, " ");
  for (const re of domain.exclusions) out = out.replace(re, " ");
  return out;
}

/** Zwraca slugi dziedzin, których słowa kluczowe występują w tekście. */
export function classifyTextToDomainSlugs(text: string): string[] {
  if (!text) return [];
  return COMPILED.filter((d) => {
    const prepared = prepare(text, d);
    return d.keywords.some(({ re }) => re.test(prepared));
  }).map((d) => d.slug);
}

/** Do diagnostyki/testów: które słowa kluczowe zadziałały dla danego tekstu. */
export function explainClassification(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const d of COMPILED) {
    const prepared = prepare(text, d);
    const hits = d.keywords.filter(({ re }) => re.test(prepared)).map(({ term }) => term);
    if (hits.length > 0) out[d.slug] = hits;
  }
  return out;
}

/* ------------------------------------------------------------------------ */
/* Klasyfikacja tytułów angielskich (EUR-Lex)                                */
/* ------------------------------------------------------------------------ */

function euTermRegex(term: string): RegExp {
  const words = term.trim().split(/\s+/).map(escapeRegex);
  // Początek wyrazu, dowolna końcówka ostatniego słowa („vaccin” → „vaccines”).
  return new RegExp(`(?<![${LETTER}])${words.join("[\\s-]+")}`, "iu");
}

const COMPILED_EU = DOMAINS.map((d) => ({
  slug: d.slug,
  include: d.euKeywords.map(euTermRegex),
  exclude: (d.euExclude ?? []).map((t) => new RegExp(euTermRegex(t).source, "giu")),
}));

/** Slugi dziedzin dla angielskiego tytułu aktu UE (euKeywords minus euExclude). */
export function classifyEuTitleToDomainSlugs(title: string): string[] {
  if (!title) return [];
  return COMPILED_EU.filter((d) => {
    let text = title.replace(/\s+/g, " ");
    for (const re of d.exclude) text = text.replace(re, " ");
    return d.include.some((re) => re.test(text));
  }).map((d) => d.slug);
}
