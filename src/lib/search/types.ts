/**
 * Typy wspólne silnika wyszukiwania (bez I/O).
 */

/** Typ dokumentu prezentowany użytkownikowi (etykiety w `DOC_TYPE_LABEL`). */
export type DocType =
  | "ustawa"
  | "projekt"
  | "rozporzadzenie"
  | "akt"
  | "ue"
  | "posiedzenie"
  | "transkrypcja"
  | "wypowiedz"
  | "artykul"
  | "post"
  | "wpis"
  | "interesariusz"
  | "proces"
  | "inne";

export const DOC_TYPES: readonly DocType[] = [
  "ustawa",
  "projekt",
  "rozporzadzenie",
  "akt",
  "ue",
  "posiedzenie",
  "transkrypcja",
  "wypowiedz",
  "artykul",
  "post",
  "wpis",
  "interesariusz",
  "proces",
  "inne",
];

export const DOC_TYPE_LABEL: Record<DocType, string> = {
  ustawa: "Ustawa",
  projekt: "Projekt",
  rozporzadzenie: "Rozporządzenie",
  akt: "Akt (MP / Dz.U.)",
  ue: "Akt UE",
  posiedzenie: "Posiedzenie komisji",
  transkrypcja: "Transkrypcja",
  wypowiedz: "Wypowiedź",
  artykul: "Artykuł",
  post: "Post",
  wpis: "Wpis dziennika",
  interesariusz: "Interesariusz",
  proces: "Proces śledzony",
  inne: "Inne",
};

export function isDocType(v: string): v is DocType {
  return (DOC_TYPES as readonly string[]).includes(v);
}

/**
 * Widoczność dokumentu w indeksie:
 *  - `domain` — klient widzi, gdy dokument ma co najmniej jedną z jego dziedzin (jak MonitoringItem w DAL),
 *  - `public` — każdy zalogowany (np. porządek obrad komisji — dane publiczne, jak `getCommittees`),
 *  - `staff`  — tylko zespół agencji (np. transkrypcje — materiał roboczy),
 *  - `client` — tylko klienci wymienieni w `clientIds` (np. wpis dziennika udostępniony klientowi).
 */
export type Visibility = "domain" | "public" | "staff" | "client";

/**
 * Dokument do zindeksowania — wspólny kształt produkowany przez adaptery
 * (pozycje monitoringu, posiedzenia, wypowiedzi, media...).
 */
export type IndexableDocument = {
  /** Rodzaj rekordu źródłowego, np. "item", "sitting", "statement". */
  kind: string;
  /** Id rekordu źródłowego. Para (kind, refId) jest unikalna. */
  refId: string;
  docType: DocType;
  /** Kanał/źródło (SEJM, RCL, EUR_LEX, MEDIA, SOCIAL, KOMISJE...). */
  source?: string | null;
  title: string;
  /** Pełny tekst (może być długi — zostanie pocięty na fragmenty). */
  text: string;
  /**
   * Dodatkowe słowa tylko dla wyszukiwania pełnotekstowego (waga C), bez osadzeń
   * i bez snippetów — np. etykiety rodzaju/statusu/instytucji, które w wektorze
   * zagłuszyłyby treść krótkich dokumentów.
   */
  keywords?: string;
  /** Link w aplikacji (preferowany) albo zewnętrzny. */
  url: string;
  date?: Date | null;
  domainIds: string[];
  visibility?: Visibility;
  /** Klienci, którym udostępniono dokument (dla `visibility: "client"`). */
  clientIds?: string[];
  /** Dowolne metadane (np. externalUrl, mówca, klub) — serializowane do JSON. */
  meta?: Record<string, unknown>;
};

/** Fragment podświetlonego tekstu (bez HTML — bezpieczne do renderowania w React). */
export type SnippetSegment = { text: string; hit: boolean };
