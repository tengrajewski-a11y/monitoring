import type { MediaConnectorResult, MediaSourceType } from "../../types";
import type { MediaContext } from "./config";

export type MediaConnector = {
  /** Identyfikator konektora (zapisywany w IngestionLog.platform). */
  id: string;
  label: string;
  /** Źródło w IngestionLog: MEDIA (artykuły) albo SOCIAL (wpisy). */
  sourceType: MediaSourceType;
  /** null = skonfigurowany; tekst = powód pominięcia (np. brak klucza API). */
  checkConfig(env: NodeJS.ProcessEnv): string | null;
  run(ctx: MediaContext): Promise<MediaConnectorResult>;
};

export function skipped(reason: string): MediaConnectorResult {
  return { items: [], isFallback: false, skipped: true, skipReason: reason };
}

/**
 * Odsiewa wzmianki starsze niż `maxAgeDays` (pozycje bez daty zostają) oraz z datą
 * w przyszłości (> 2 dni — błędne daty, np. przypięte wpisy z literówką w roku).
 */
export function isFresh(date: Date | undefined, now: Date, maxAgeDays: number): boolean {
  if (!date) return true;
  const age = now.getTime() - date.getTime();
  return age <= maxAgeDays * 86_400_000 && age >= -2 * 86_400_000;
}
