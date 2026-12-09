export type NormalizedItemKind =
  | "USTAWA"
  | "ROZPORZADZENIE"
  | "PROJEKT"
  | "AKT_MP"
  | "DYREKTYWA_UE"
  | "ROZPORZADZENIE_UE"
  | "KOMUNIKAT_UE"
  | "WNIOSEK_UE"
  | "ARTYKUL_MEDIALNY"
  | "WPIS_SOCIAL"
  | "INNE";

export type NormalizedItemStatus =
  | "NOWY"
  | "W_TOKU"
  | "PRZYJETY"
  | "ODRZUCONY"
  | "OPUBLIKOWANY"
  | "WYCOFANY"
  | "NIEZNANY";

/** Pojedynczy etap z historii procesu (np. „I czytanie na posiedzeniu Sejmu”). */
export type NormalizedEvent = {
  label: string;
  date?: Date;
};

/** Wspólny kształt dokumentu produkowany przez każdy konektor źródłowy. */
export type NormalizedItem = {
  externalId: string;
  kind: NormalizedItemKind;
  status: NormalizedItemStatus;
  title: string;
  summary?: string;
  stage?: string;
  institution?: string;
  url: string;
  documentDate?: Date;
  publishedAt?: Date;
  domainSlugs: string[];
  raw?: unknown;
  /**
   * Historia etapów ze źródła (Sejm: etapy procesu, RCL: oś czasu, ELI: ogłoszenie).
   * `ingest.ts` zapisuje je idempotentnie jako `ItemEvent` (klucz: etykieta + dzień).
   */
  events?: NormalizedEvent[];
  /** Bezpośredni link do tekstu aktu (PDF/HTML), jeśli źródło go udostępnia. */
  textUrl?: string;
  /**
   * true = pozycja zbudowana wyłącznie z listy (bez pobrania szczegółów).
   * Ingest nie nadpisuje wtedy statusu ani etapu pozycji już zapisanej w bazie.
   */
  partial?: boolean;
};

export type ConnectorResult = {
  items: NormalizedItem[];
  isFallback: boolean;
  errorMessage?: string;
};

// --- Monitoring mediów i social media ---------------------------------------

/** MEDIA = artykuły/komunikaty (portale, agencje, gov.pl); SOCIAL = wpisy w mediach społecznościowych. */
export type MediaSourceType = "MEDIA" | "SOCIAL";

/** Liczniki zaangażowania (tylko te, które platforma podaje). */
export type MediaMetrics = Partial<
  Record<"likes" | "shares" | "replies" | "quotes" | "views" | "comments" | "reactions" | "bookmarks", number>
>;

/** Wspólny kształt wzmianki produkowany przez konektory mediów / social media. */
export type MediaItem = {
  /** Identyfikator platformy, np. "google-news", "rss:rp", "mastodon", "bluesky", "apify:facebook". */
  platform: string;
  sourceType: MediaSourceType;
  /** Stabilny identyfikator w obrębie źródła (np. "url:<hash>", "bluesky:at://…"). */
  externalId: string;
  url: string;
  title: string;
  summary?: string;
  author?: string;
  /** Wydawca / medium / kanał (zapisywany w MonitoringItem.institution). */
  publisher?: string;
  publishedAt?: Date;
  metrics?: MediaMetrics;
  /** Dziedziny przypisane z góry (np. branżowy kanał RSS, zapytanie dziedzinowe). */
  domainSlugs?: string[];
  /** Frazy obserwowane, dla których konektor znalazł tę pozycję (zapytanie wyszukiwania). */
  matchedPhrases?: string[];
  /**
   * true = pozycja trafia do bazy tylko, jeśli pasuje do słów kluczowych dziedzin
   * lub fraz obserwowanych (np. ogólne kanały RSS). false = źródło jest już tematyczne.
   */
  requireRelevance?: boolean;
  lang?: string;
  /** "pl" = media polskie / nasłuch PL (domyślnie), "eu" = media unijne (zwykle po angielsku). */
  region?: "pl" | "eu";
  /**
   * Czy nowa wzmianka z trafioną frazą ma utworzyć zdarzenie (Alerty). Domyślnie tak;
   * nasłuch social bez klienta ustawia false, żeby wpisy nie zalewały alertów.
   */
  alert?: boolean;
  raw?: unknown;
};

export type MediaConnectorResult = {
  items: MediaItem[];
  /** Konektory mediów nigdy nie podstawiają danych przykładowych — zawsze false. */
  isFallback: boolean;
  errorMessage?: string;
  /** Konektor pominięty (brak klucza/konfiguracji) — to nie jest błąd. */
  skipped?: boolean;
  skipReason?: string;
  /** Informacja dodatkowa do logu (np. liczba płatnych wywołań i koszt). */
  note?: string;
};

/** Opcje przekazywane konektorom przez `ingest.ts`. */
export type ConnectorOptions = {
  /**
   * Import przyrostowy: pobierz tylko to, co zmieniło się od tej chwili
   * (zwykle start ostatniego udanego importu danego źródła). Brak = pełny import.
   */
  since?: Date;
};
