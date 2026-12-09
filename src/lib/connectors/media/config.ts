/**
 * Konfiguracja monitoringu mediów: zapytania wyszukiwania per dziedzina, odczyt zmiennych
 * środowiskowych i kontekst przebiegu. Katalog źródeł (RSS, news-sitemap, gov.pl, wydawcy
 * blokujący automaty) — `sources.ts` (re-eksport poniżej).
 */

export type FeedRegion = "pl" | "eu";

import type { MediaSocialWatch } from "./social";

export {
  BLOCKED_SOURCES,
  EU_CONTEXT,
  GOOGLE_NEWS_SITES,
  GOVPL_SITES,
  RSS_FEEDS,
  SOURCE_CATEGORY_LABEL,
  govPlSiteKey,
  type BlockedSource,
  type FeedConfig,
  type GovPlSite,
  type SourceCategory,
} from "./sources";

const ENERGIA = "energetyka-i-klimat";
const ZDROWIE = "zdrowie-i-farmacja";
const CYFRA = "cyfryzacja-i-telekomunikacja";
const HANDEL = "handel-i-e-commerce";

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
  /** Aktywna konfiguracja nasłuchu social media (SocialWatch) — jedyne źródło zapytań social. */
  socialWatches?: MediaSocialWatch[];
  now: Date;
  env: NodeJS.ProcessEnv;
};
