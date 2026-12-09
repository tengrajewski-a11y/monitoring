/**
 * Etykiety dziennika agencji, interesariuszy spoza Sejmu i procesów śledzonych
 * ręcznie (czyste dane — wspólne dla stron, formularzy, indeksu i testów).
 */
import type {
  JournalEntryType,
  MilestoneStatus,
  RecordVisibility,
  StakeholderType,
  TrackedProcessStatus,
} from "../../generated/prisma/enums";
import type { Tone } from "../../components/ui/Badge";

export const JOURNAL_TYPES: readonly JournalEntryType[] = [
  "NOTATKA",
  "SPOTKANIE",
  "WYDARZENIE",
  "PROTEST",
  "INFORMACJA",
  "ZDJECIE",
];

export const JOURNAL_TYPE_LABEL: Record<JournalEntryType, string> = {
  NOTATKA: "Notatka",
  SPOTKANIE: "Spotkanie",
  WYDARZENIE: "Wydarzenie",
  PROTEST: "Protest / akcja",
  INFORMACJA: "Informacja",
  ZDJECIE: "Zdjęcie",
};

/** Kody w URL (?typ=spotkanie). */
export const JOURNAL_TYPE_SLUG: Record<JournalEntryType, string> = {
  NOTATKA: "notatka",
  SPOTKANIE: "spotkanie",
  WYDARZENIE: "wydarzenie",
  PROTEST: "protest",
  INFORMACJA: "informacja",
  ZDJECIE: "zdjecie",
};

export function journalTypeFromSlug(slug: string | undefined | null): JournalEntryType | undefined {
  if (!slug) return undefined;
  const lower = slug.toLowerCase();
  return JOURNAL_TYPES.find((t) => JOURNAL_TYPE_SLUG[t] === lower || t === slug.toUpperCase());
}

export const JOURNAL_TYPE_TONE: Record<JournalEntryType, Tone> = {
  NOTATKA: "neutral",
  SPOTKANIE: "accent",
  WYDARZENIE: "success",
  PROTEST: "danger",
  INFORMACJA: "neutral",
  ZDJECIE: "warning",
};

export const VISIBILITY_LABEL: Record<RecordVisibility, string> = {
  AGENCY: "Tylko agencja",
  SHARED: "Udostępnione klientowi",
};

export const STAKEHOLDER_TYPES: readonly StakeholderType[] = [
  "POLITYK",
  "PARTIA",
  "ORGANIZACJA",
  "FIRMA",
  "URZAD",
  "RUCH",
  "EKSPERT",
  "MEDIA",
];

export const STAKEHOLDER_TYPE_LABEL: Record<StakeholderType, string> = {
  POLITYK: "Polityk",
  PARTIA: "Partia",
  ORGANIZACJA: "Organizacja",
  FIRMA: "Firma",
  URZAD: "Ministerstwo / urząd",
  RUCH: "Ruch / protest",
  EKSPERT: "Ekspert",
  MEDIA: "Media",
};

export const PROCESS_STATUSES: readonly TrackedProcessStatus[] = ["PLANOWANY", "W_TOKU", "ZAKONCZONY", "WSTRZYMANY"];

export const PROCESS_STATUS_LABEL: Record<TrackedProcessStatus, string> = {
  PLANOWANY: "Planowany",
  W_TOKU: "W toku",
  ZAKONCZONY: "Zakończony",
  WSTRZYMANY: "Wstrzymany",
};

export const PROCESS_STATUS_TONE: Record<TrackedProcessStatus, Tone> = {
  PLANOWANY: "neutral",
  W_TOKU: "accent",
  ZAKONCZONY: "success",
  WSTRZYMANY: "warning",
};

export const MILESTONE_STATUSES: readonly MilestoneStatus[] = ["PLANOWANY", "ZREALIZOWANY", "OPOZNIONY", "ODWOLANY"];

export const MILESTONE_STATUS_LABEL: Record<MilestoneStatus, string> = {
  PLANOWANY: "Planowany",
  ZREALIZOWANY: "Zrealizowany",
  OPOZNIONY: "Opóźniony",
  ODWOLANY: "Odwołany",
};

export const MILESTONE_STATUS_TONE: Record<MilestoneStatus, Tone> = {
  PLANOWANY: "neutral",
  ZREALIZOWANY: "success",
  OPOZNIONY: "warning",
  ODWOLANY: "danger",
};

/** Podpowiedzi obszaru procesu (pole jest wolnym tekstem). */
export const PROCESS_REGIONS = ["PL", "UE", "USA", "Inne"] as const;
