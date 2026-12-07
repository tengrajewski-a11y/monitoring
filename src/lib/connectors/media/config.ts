/**
 * Konfiguracja monitoringu mediów: zweryfikowane kanały RSS, strony gov.pl,
 * zapytania wyszukiwania per dziedzina oraz odczyt zmiennych środowiskowych.
 *
 * Kanały RSS zweryfikowano na żywo 7.12.2026 (HTTP 200, poprawny XML, świeże wpisy).
 * Odrzucone (nie działają z serwera): pap.pl/rss.xml (Imperva, "Not found"),
 * bankier.pl (403), tvn24.pl (403), businessinsider.com.pl i komputerswiat.pl
 * (403 dla klientów Node.js), gramwzielone.pl/feed (pusta odpowiedź),
 * pulsmedycyny.pl, cire.pl, medexpress.pl (brak RSS), green-news.pl (nieaktualizowany).
 */

export type FeedConfig = {
  /** Krótki identyfikator; platforma pozycji = `rss:<id>`. */
  id: string;
  name: string;
  url: string;
  /** Dziedziny przypisywane wszystkim wpisom (kanały branżowe). */
  domains: string[];
  /**
   * true = kanał ogólny: wpis trafia do bazy tylko, jeśli pasuje do słów kluczowych
   * którejś dziedziny lub frazy obserwowanej. false = kanał branżowy (wszystkie wpisy).
   */
  filter: boolean;
};

const ENERGIA = "energetyka-i-klimat";
const ZDROWIE = "zdrowie-i-farmacja";
const CYFRA = "cyfryzacja-i-telekomunikacja";
const HANDEL = "handel-i-e-commerce";

export const RSS_FEEDS: FeedConfig[] = [
  // Media ogólne / biznesowe / prawne — z filtrowaniem po słowach kluczowych
  { id: "rp", name: "Rzeczpospolita", url: "https://www.rp.pl/rss_main", domains: [], filter: true },
  { id: "parkiet", name: "Parkiet", url: "https://www.parkiet.com/rss_main", domains: [], filter: true },
  { id: "dgp", name: "Dziennik Gazeta Prawna", url: "https://www.gazetaprawna.pl/.feed", domains: [], filter: true },
  { id: "pap-biznes", name: "PAP Biznes", url: "https://biznes.pap.pl/rss", domains: [], filter: true },
  { id: "pap-mediaroom", name: "PAP MediaRoom (komunikaty prasowe)", url: "https://pap-mediaroom.pl/rss.xml", domains: [], filter: true },
  { id: "money", name: "money.pl", url: "https://www.money.pl/rss/rss.xml", domains: [], filter: true },
  { id: "forbes", name: "Forbes Polska", url: "https://www.forbes.pl/.feed", domains: [], filter: true },
  { id: "wnp", name: "wnp.pl", url: "https://www.wnp.pl/rss/serwis_rss.xml", domains: [], filter: true },
  { id: "portalsamorzadowy", name: "Portal Samorządowy – gospodarka", url: "https://www.portalsamorzadowy.pl/rss/gospodarka.xml", domains: [], filter: true },
  { id: "wirtualnemedia", name: "Wirtualnemedia.pl", url: "https://www.wirtualnemedia.pl/rss/aktualnosci", domains: [], filter: true },
  // Energetyka i klimat
  { id: "wnp-energia", name: "wnp.pl – Energia", url: "https://www.wnp.pl/rss/energia_rss.xml", domains: [ENERGIA], filter: false },
  { id: "wysokienapiecie", name: "WysokieNapiecie.pl", url: "https://wysokienapiecie.pl/feed/", domains: [ENERGIA], filter: false },
  { id: "energetyka24", name: "Energetyka24", url: "https://energetyka24.com/_rss", domains: [ENERGIA], filter: false },
  // Zdrowie i farmacja
  { id: "rynekzdrowia", name: "Rynek Zdrowia", url: "https://www.rynekzdrowia.pl/Kanal/all.xml", domains: [ZDROWIE], filter: false },
  // Cyfryzacja i telekomunikacja
  { id: "telko", name: "Telko.in", url: "https://www.telko.in/rss", domains: [CYFRA], filter: false },
  { id: "cyberdefence24", name: "CyberDefence24", url: "https://cyberdefence24.pl/_rss", domains: [CYFRA], filter: false },
  { id: "computerworld", name: "Computerworld", url: "https://www.computerworld.pl/feed/", domains: [CYFRA], filter: false },
  // Handel i e-commerce
  { id: "dlahandlu", name: "dlahandlu.pl – sieci handlowe", url: "https://www.dlahandlu.pl/rss/hn_sieci.xml", domains: [HANDEL], filter: false },
  { id: "wiadomoscihandlowe", name: "Wiadomości Handlowe", url: "https://www.wiadomoscihandlowe.pl/feed", domains: [HANDEL], filter: false },
];

export type GovPlSite = {
  /** Fragment adresu: https://www.gov.pl/web/<slug>/wiadomosci */
  slug: string;
  name: string;
  domains: string[];
  filter: boolean;
};

/** Aktualności ministerstw z gov.pl (brak RSS — parsowanie listy HTML). */
export const GOVPL_SITES: GovPlSite[] = [
  { slug: "klimat", name: "Ministerstwo Klimatu i Środowiska", domains: [ENERGIA], filter: false },
  { slug: "energia", name: "Ministerstwo Energii", domains: [ENERGIA], filter: false },
  { slug: "zdrowie", name: "Ministerstwo Zdrowia", domains: [ZDROWIE], filter: false },
  { slug: "cyfryzacja", name: "Ministerstwo Cyfryzacji", domains: [CYFRA], filter: false },
  { slug: "rozwoj-technologia", name: "Ministerstwo Rozwoju i Technologii", domains: [], filter: true },
  { slug: "aktywa-panstwowe", name: "Ministerstwo Aktywów Państwowych", domains: [], filter: true },
  { slug: "finanse", name: "Ministerstwo Finansów", domains: [], filter: true },
];

/**
 * Zapytania wyszukiwania per dziedzina (Google News, Bluesky, YouTube, X) i hashtagi
 * (Mastodon). Słowa kluczowe z `src/lib/domains.ts` to rdzenie ("energetyczn"),
 * nieprzydatne jako zapytania — stąd osobna lista pełnych fraz.
 * Dla dziedzin spoza tej listy używana jest nazwa dziedziny.
 */
export const DOMAIN_MEDIA_QUERIES: Record<string, { terms: string[]; hashtags: string[] }> = {
  [ENERGIA]: {
    terms: ["energetyka", "OZE", "ceny energii", "transformacja energetyczna", "Ministerstwo Energii"],
    hashtags: ["energetyka", "OZE", "fotowoltaika", "transformacjaenergetyczna"],
  },
  [ZDROWIE]: {
    terms: ["NFZ", "refundacja leków", "ochrona zdrowia", "Ministerstwo Zdrowia"],
    hashtags: ["zdrowie", "NFZ", "ochronazdrowia"],
  },
  [CYFRA]: {
    terms: ["cyberbezpieczeństwo", "Ministerstwo Cyfryzacji", "sztuczna inteligencja", "telekomunikacja"],
    hashtags: ["cyberbezpieczeństwo", "cyfryzacja", "AIAct"],
  },
  [HANDEL]: {
    terms: ["handel detaliczny", "e-commerce", "UOKiK", "sieci handlowe"],
    hashtags: ["ecommerce", "handel", "UOKiK"],
  },
};

export function domainQueryTerms(domain: { slug: string; name: string }): string[] {
  return DOMAIN_MEDIA_QUERIES[domain.slug]?.terms ?? [domain.name];
}

export function domainHashtags(domain: { slug: string; name: string }): string[] {
  return DOMAIN_MEDIA_QUERIES[domain.slug]?.hashtags ?? [];
}

/** Zapytanie "a OR b OR \"c d\"" (Google News, X). */
export function orQuery(terms: string[]): string {
  return terms.map((t) => (/\s/.test(t) ? `"${t}"` : t)).join(" OR ");
}

// --- Zmienne środowiskowe -----------------------------------------------------

export function envList(name: string, env: NodeJS.ProcessEnv = process.env): string[] {
  return (env[name] ?? "")
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function envInt(name: string, fallback: number, env: NodeJS.ProcessEnv = process.env): number {
  const n = Number.parseInt(env[name] ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Maksymalny wiek wzmianek przyjmowanych do bazy (dni). */
export function maxAgeDays(env: NodeJS.ProcessEnv = process.env): number {
  return envInt("MEDIA_MAX_AGE_DAYS", 14, env);
}

/** Konektory wyłączone ręcznie (MEDIA_CONNECTORS_DISABLED="x,apify"). */
export function disabledConnectors(env: NodeJS.ProcessEnv = process.env): Set<string> {
  return new Set(envList("MEDIA_CONNECTORS_DISABLED", env).map((s) => s.toLowerCase()));
}

// --- Kontekst przebiegu --------------------------------------------------------

export type MediaPhrase = {
  id: string;
  phrase: string;
  domainSlug: string | null;
  clientName: string | null;
};

export type MediaDomain = { slug: string; name: string; keywords: string[] };

/** Dane wejściowe wspólne dla konektorów (ładowane raz na przebieg z bazy). */
export type MediaContext = {
  domains: MediaDomain[];
  phrases: MediaPhrase[];
  now: Date;
  env: NodeJS.ProcessEnv;
};
