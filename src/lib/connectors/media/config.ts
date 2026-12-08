/**
 * Konfiguracja monitoringu mediów: zweryfikowane kanały RSS (polskie i europejskie),
 * strony gov.pl, kanały Telegram, zapytania wyszukiwania per dziedzina oraz odczyt
 * zmiennych środowiskowych.
 *
 * Kanały RSS zweryfikowano na żywo 7.12.2026 (HTTP 200, poprawny XML, świeże wpisy).
 * Odrzucone (nie działają z serwera): www.pap.pl/rss.xml (Imperva/Incapsula — strona
 * „Not found” z wyzwaniem JS; PAP pokrywamy przez biznes.pap.pl, samorzad.pap.pl,
 * pap-mediaroom.pl, naukawpolsce.pl oraz Google News `site:pap.pl`), bankier.pl (403),
 * politico.eu (403 — pokrywamy przez Google News `site:politico.eu`), euractiv.pl
 * (brak odpowiedzi), sekcje euractiv.com (403; główny kanał działa), gramwzielone.pl
 * (pusta odpowiedź), pulsmedycyny.pl, cire.pl, medexpress.pl (brak RSS),
 * zdrowie.pap.pl (nieaktualizowany od 2025), theparliamentmagazine.eu (404),
 * eureporter.co (403). Business Insider Polska, Puls Biznesu (pb.pl) i Euractiv odpowiadają
 * 200 dla curl, ale 403 dla klienta Node.js (blokada po odcisku TLS) — pokrywamy je przez
 * Google News `site:` (GOOGLE_NEWS_SITES). Onet, TVN24 i Medonet odpowiadały 200 przy
 * pierwszym przebiegu, a 403 przy kolejnych (limit dla klientów Node.js) — Onet i TVN24
 * również przez Google News `site:`.
 */

export type FeedRegion = "pl" | "eu";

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
  /** "pl" = media polskie, "eu" = media/instytucje europejskie (domyślnie "pl"). */
  region?: FeedRegion;
};

const ENERGIA = "energetyka-i-klimat";
const ZDROWIE = "zdrowie-i-farmacja";
const CYFRA = "cyfryzacja-i-telekomunikacja";
const HANDEL = "handel-i-e-commerce";

export const RSS_FEEDS: FeedConfig[] = [
  // --- Agencja PAP (www.pap.pl za Imperva — patrz komentarz wyżej) ---
  { id: "pap-biznes", name: "PAP Biznes", url: "https://biznes.pap.pl/rss", domains: [], filter: true },
  { id: "pap-mediaroom", name: "PAP MediaRoom (komunikaty prasowe)", url: "https://pap-mediaroom.pl/rss.xml", domains: [], filter: true },
  { id: "pap-samorzad", name: "PAP Serwis Samorządowy", url: "https://samorzad.pap.pl/rss.xml", domains: [], filter: true },
  { id: "pap-nauka", name: "PAP Nauka w Polsce", url: "https://naukawpolsce.pl/rss.xml", domains: [], filter: true },
  // --- Media ogólne / biznesowe / prawne — z filtrowaniem po słowach kluczowych ---
  { id: "rp", name: "Rzeczpospolita", url: "https://www.rp.pl/rss_main", domains: [], filter: true },
  { id: "parkiet", name: "Parkiet", url: "https://www.parkiet.com/rss_main", domains: [], filter: true },
  { id: "dgp", name: "Dziennik Gazeta Prawna", url: "https://www.gazetaprawna.pl/.feed", domains: [], filter: true },
  { id: "money", name: "money.pl", url: "https://www.money.pl/rss/rss.xml", domains: [], filter: true },
  { id: "forbes", name: "Forbes Polska", url: "https://www.forbes.pl/.feed", domains: [], filter: true },
  { id: "interia-biznes", name: "Interia Biznes", url: "https://biznes.interia.pl/feed", domains: [], filter: true },
  { id: "polsatnews", name: "Polsat News", url: "https://www.polsatnews.pl/rss/wszystkie.xml", domains: [], filter: true },
  { id: "rmf24", name: "RMF24", url: "https://www.rmf24.pl/feed", domains: [], filter: true },
  { id: "oko-press", name: "OKO.press", url: "https://oko.press/feed", domains: [], filter: true },
  { id: "wnp", name: "wnp.pl", url: "https://www.wnp.pl/rss/serwis_rss.xml", domains: [], filter: true },
  { id: "portalsamorzadowy", name: "Portal Samorządowy – gospodarka", url: "https://www.portalsamorzadowy.pl/rss/gospodarka.xml", domains: [], filter: true },
  { id: "wirtualnemedia", name: "Wirtualnemedia.pl", url: "https://www.wirtualnemedia.pl/rss/aktualnosci", domains: [], filter: true },
  // --- Energetyka i klimat ---
  { id: "wnp-energia", name: "wnp.pl – Energia", url: "https://www.wnp.pl/rss/energia_rss.xml", domains: [ENERGIA], filter: false },
  { id: "wysokienapiecie", name: "WysokieNapiecie.pl", url: "https://wysokienapiecie.pl/feed/", domains: [ENERGIA], filter: false },
  { id: "energetyka24", name: "Energetyka24", url: "https://energetyka24.com/_rss", domains: [ENERGIA], filter: false },
  // --- Zdrowie i farmacja ---
  { id: "rynekzdrowia", name: "Rynek Zdrowia", url: "https://www.rynekzdrowia.pl/Kanal/all.xml", domains: [ZDROWIE], filter: false },
  // --- Cyfryzacja i telekomunikacja ---
  { id: "telko", name: "Telko.in", url: "https://www.telko.in/rss", domains: [CYFRA], filter: false },
  { id: "cyberdefence24", name: "CyberDefence24", url: "https://cyberdefence24.pl/_rss", domains: [CYFRA], filter: false },
  { id: "computerworld", name: "Computerworld", url: "https://www.computerworld.pl/feed/", domains: [CYFRA], filter: false },
  { id: "telepolis", name: "Telepolis.pl", url: "https://www.telepolis.pl/rss", domains: [CYFRA], filter: true },
  // --- Handel i e-commerce ---
  { id: "dlahandlu", name: "dlahandlu.pl – sieci handlowe", url: "https://www.dlahandlu.pl/rss/hn_sieci.xml", domains: [HANDEL], filter: false },
  { id: "wiadomoscihandlowe", name: "Wiadomości Handlowe", url: "https://www.wiadomoscihandlowe.pl/feed", domains: [HANDEL], filter: false },

  // --- Media i instytucje europejskie (filtrowane; dopasowanie także po angielskich terminach dziedzin) ---
  { id: "euobserver", name: "EUobserver", url: "https://euobserver.com/feed", domains: [], filter: true, region: "eu" },
  { id: "euronews", name: "Euronews (EN)", url: "https://www.euronews.com/rss", domains: [], filter: true, region: "eu" },
  { id: "euronews-pl", name: "Euronews (PL)", url: "https://pl.euronews.com/rss", domains: [], filter: true, region: "eu" },
  { id: "eunews", name: "Eunews", url: "https://www.eunews.it/en/feed/", domains: [], filter: true, region: "eu" },
  { id: "ec-presscorner", name: "Komisja Europejska – Press corner", url: "https://ec.europa.eu/commission/presscorner/api/rss?language=en&pagesize=40", domains: [], filter: true, region: "eu" },
  { id: "europarl-press", name: "Parlament Europejski – komunikaty prasowe", url: "https://www.europarl.europa.eu/rss/doc/press-releases/en.xml", domains: [], filter: true, region: "eu" },
  { id: "consilium-press", name: "Rada UE – komunikaty prasowe", url: "https://www.consilium.europa.eu/en/rss/pressreleases.ashx", domains: [], filter: true, region: "eu" },
];

/**
 * Wydawcy niedostępni bezpośrednio przez RSS (blokada botów), monitorowani przez
 * Google News z operatorem `site:` — jedno zapytanie na dziedzinę i region
 * (`(terminy) (site:a OR site:b …)`, zweryfikowane 7.12.2026).
 */
export const GOOGLE_NEWS_SITES: { site: string; name: string; region: FeedRegion }[] = [
  { site: "pap.pl", name: "PAP", region: "pl" },
  { site: "bankier.pl", name: "Bankier.pl", region: "pl" },
  { site: "pb.pl", name: "Puls Biznesu", region: "pl" },
  { site: "businessinsider.com.pl", name: "Business Insider Polska", region: "pl" },
  { site: "tvn24.pl", name: "TVN24", region: "pl" },
  { site: "onet.pl", name: "Onet", region: "pl" },
  { site: "politico.eu", name: "Politico Europe", region: "eu" },
  { site: "euractiv.com", name: "Euractiv", region: "eu" },
];

/**
 * Startowa lista publicznych kanałów Telegram (zweryfikowane 7.12.2026: istnieją i mają
 * publiczny podgląd t.me/s). Polska administracja rządowa NIE prowadzi publicznych
 * kanałów Telegram (sprawdzono m.in. KPRM, MSZ, RCB, MON, ministerstwa — brak), więc
 * lista obejmuje polityków, media i kanały branżowe. Wszystkie domyślnie są filtrowane
 * słowami kluczowymi (format jak TELEGRAM_CHANNELS — patrz telegram.ts).
 * Zmienna TELEGRAM_CHANNELS zastępuje tę listę ("-" = wyłącz Telegram).
 */
export const TELEGRAM_DEFAULT_CHANNELS: string[] = [
  "KrzysztofBosak", // Krzysztof Bosak (Konfederacja), wicemarszałek Sejmu — aktywny
  "SlawomirMentzen", // Sławomir Mentzen (Konfederacja)
  "zaufanatrzeciastrona:cyfryzacja-i-telekomunikacja", // Zaufana Trzecia Strona — cyberbezpieczeństwo
  "nexta_live", // NEXTA Live — Białoruś/Ukraina/region (bezpieczeństwo, sankcje)
  "bezpiecznapolska", // Bezpieczna Polska — kanał o bezpieczeństwie
  "rmf24", // RMF24 (aktywność nieregularna)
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
export const DOMAIN_MEDIA_QUERIES: Record<string, { terms: string[]; hashtags: string[]; euTerms: string[] }> = {
  [ENERGIA]: {
    terms: ["energetyka", "OZE", "ceny energii", "transformacja energetyczna", "Ministerstwo Energii"],
    hashtags: ["energetyka", "OZE", "fotowoltaika", "transformacjaenergetyczna"],
    euTerms: ["EU energy", "renewable energy", "EU ETS", "electricity market", "EU climate"],
  },
  [ZDROWIE]: {
    terms: ["NFZ", "refundacja leków", "ochrona zdrowia", "Ministerstwo Zdrowia"],
    hashtags: ["zdrowie", "NFZ", "ochronazdrowia"],
    euTerms: ["EU pharmaceutical", "EU health", "medical devices regulation", "European Health Data Space"],
  },
  [CYFRA]: {
    terms: ["cyberbezpieczeństwo", "Ministerstwo Cyfryzacji", "telekomunikacja", "mObywatel"],
    hashtags: ["cyberbezpieczeństwo", "cyfryzacja", "AIAct"],
    euTerms: ["Digital Services Act", "Digital Markets Act", "EU cybersecurity", "Digital Networks Act"],
  },
  [HANDEL]: {
    terms: ["handel detaliczny", "e-commerce", "UOKiK", "sieci handlowe"],
    hashtags: ["ecommerce", "handel", "UOKiK"],
    euTerms: ["EU consumer protection", "EU e-commerce", "Digital Fairness Act", "EU retail"],
  },
  technologie: {
    terms: ["sztuczna inteligencja", "centra danych", "AI Act", "półprzewodniki", "nowe technologie"],
    hashtags: ["AI", "sztucznainteligencja", "datacenter", "AIAct"],
    euTerms: ["AI Act", "EU data centres", "EU Chips Act", "AI gigafactories", "EuroHPC"],
  },
  tyton: {
    terms: ["wyroby tytoniowe", "e-papierosy", "saszetki nikotynowe", "akcyza na papierosy", "ustawa antytytoniowa"],
    hashtags: ["epapierosy", "tytoń", "nikotyna"],
    // Kontekst unijny w samym zapytaniu — ogólne "smoking"/"tobacco" przynosi głównie newsy medyczne z USA.
    euTerms: ["Tobacco Products Directive", "Tobacco Excise Directive", "EU tobacco tax", "EU nicotine pouches", "EU e-cigarettes"],
  },
};

export function domainQueryTerms(domain: { slug: string; name: string }): string[] {
  return DOMAIN_MEDIA_QUERIES[domain.slug]?.terms ?? [domain.name];
}

/** Angielskie zapytania dla wariantu unijnego (Google News EN, Serper). */
export function domainEuQueryTerms(domain: { slug: string; name: string; euKeywords?: string[] }): string[] {
  return DOMAIN_MEDIA_QUERIES[domain.slug]?.euTerms ?? (domain.euKeywords?.length ? domain.euKeywords.slice(0, 5) : []);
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
  /** "pl" | "eu" | "all" — które warianty wyszukiwania (polski / unijny-angielski) obejmuje fraza. */
  region: string;
};

/** Czy fraza ma być wyszukiwana w wariancie polskim / unijnym. */
export function phraseInRegion(p: Pick<MediaPhrase, "region">, region: FeedRegion): boolean {
  const r = (p.region || "pl").toLowerCase();
  return r === "all" || r === region;
}

export type MediaDomain = {
  slug: string;
  name: string;
  /** Słowa kluczowe dziedziny (z bazy) — rdzenie polskich słów. */
  keywords: string[];
  /** Angielskie terminy (z `src/lib/domains.ts`) — do klasyfikacji mediów europejskich. */
  euKeywords?: string[];
};

/** Dane wejściowe wspólne dla konektorów (ładowane raz na przebieg z bazy). */
export type MediaContext = {
  domains: MediaDomain[];
  phrases: MediaPhrase[];
  now: Date;
  env: NodeJS.ProcessEnv;
};
