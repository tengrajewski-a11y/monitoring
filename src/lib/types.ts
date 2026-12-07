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

/** Opcje przekazywane konektorom przez `ingest.ts`. */
export type ConnectorOptions = {
  /**
   * Import przyrostowy: pobierz tylko to, co zmieniło się od tej chwili
   * (zwykle start ostatniego udanego importu danego źródła). Brak = pełny import.
   */
  since?: Date;
};
