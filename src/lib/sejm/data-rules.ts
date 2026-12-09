/**
 * Czyste reguły strony Stan danych (bez I/O — testowane jednostkowo).
 */

const DAY_MS = 86_400_000;
/** Okno sprawdzania stenogramów i zapisów komisji (dni wstecz). */
export const STATUS_WINDOW_DAYS = 60;
/** Zapis komisji publikowany jest zwykle po 2–4 tygodniach — młodszy brak to „jeszcze nie opublikowano”. */
export const RECORD_EXPECTED_AFTER_DAYS = 30;

/** Przyjazne nazwy importów (source + connector/platform). */
export function importLabel(source: string, connector: string | null, platform: string | null): string {
  if (source === "SEJM") {
    switch (connector) {
      case null:
        return "Sejm — procesy legislacyjne, Dz.U., M.P.";
      case "sejm-people":
        return "Sejm — posłowie, kluby, składy komisji";
      case "sejm-upcoming":
        return "Komisje — nadchodzące posiedzenia";
      case "sejm-records":
        return "Sejm — stenogramy i zapisy komisji";
      case "komisje":
        return "Komisje — lista i posiedzenia";
      default:
        return `Sejm — ${connector}`;
    }
  }
  if (source === "RCL") return "RCL — projekty rządowe";
  if (source === "EUR_LEX") return "EUR-Lex";
  return `${source === "SOCIAL" ? "Social media" : "Media"}${platform ? ` — ${platform}` : ""}`;
}

export type PlenaryDayStatus = "ok" | "not-imported" | "no-statements" | "incomplete" | "error";

/** Klasyfikacja dnia obrad (czysta, testowana jednostkowo). */
export function classifyPlenaryDay(d: {
  checkedAt: Date | null;
  statementsCount: number;
  statements: number;
  withText: number;
  lastError: string | null;
}): PlenaryDayStatus {
  if (!d.checkedAt) return d.lastError ? "error" : "not-imported";
  if (d.lastError) return "error";
  if (d.statementsCount === 0) return "no-statements";
  if (d.withText < d.statementsCount || d.statements < d.statementsCount) return "incomplete";
  return "ok";
}

export type RecordStatus = "ok" | "closed" | "error" | "pending" | "overdue" | "unchecked";

/** Dlaczego posiedzenie komisji nie ma (jeszcze) oficjalnego zapisu? */
export function classifyCommitteeRecord(
  s: { recordFetchedAt: Date | null; recordCheckedAt: Date | null; recordError: string | null; closed: boolean; date: Date | null },
  today: Date,
): RecordStatus {
  if (s.recordFetchedAt) return "ok";
  if (s.closed) return "closed";
  if (s.recordError) return "error";
  if (!s.recordCheckedAt) return "unchecked";
  const age = s.date ? (today.getTime() - s.date.getTime()) / DAY_MS : 0;
  return age > RECORD_EXPECTED_AFTER_DAYS ? "overdue" : "pending";
}
