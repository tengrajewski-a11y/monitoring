/** Formatowanie dat/godzin na stronach Sejmu (daty dni obrad są zapisane jako północ UTC). */

export function formatDayPL(d: Date | string | null | undefined): string {
  if (!d) return "";
  return new Date(d).toLocaleDateString("pl-PL", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
}

export function formatDayShort(d: Date | string | null | undefined): string {
  if (!d) return "";
  return new Date(d).toLocaleDateString("pl-PL", { timeZone: "UTC" });
}

export function formatTimePL(d: Date | string | null | undefined): string {
  if (!d) return "";
  return new Date(d).toLocaleTimeString("pl-PL", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit" });
}

export function isoDay(d: Date | string): string {
  return new Date(d).toISOString().slice(0, 10);
}

export const SOURCE_LABEL_PL = { PLENARY: "Posiedzenie Sejmu", COMMITTEE: "Komisja" } as const;
