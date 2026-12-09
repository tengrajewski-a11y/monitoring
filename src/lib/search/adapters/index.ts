/**
 * Rejestr adapterów indeksu. Kolejność = kolejność indeksowania.
 *
 * ─── PUNKT INTEGRACJI dla innych modułów ──────────────────────────────────────
 * • Media / social media (MonitoringItem z source MEDIA/SOCIAL) — obsługiwane już
 *   przez `itemsAdapter` (typ „artykul”/„post”); nic nie trzeba dopisywać.
 * • Wypowiedzi z posiedzeń Sejmu (model Statement) — po scaleniu dodaj adapter
 *   wzorowany na adapters/sittings.ts, np.:
 *
 *     export const statementsAdapter: SearchAdapter = {
 *       kind: "statement",
 *       async loadPage({ db, afterId, take }) {
 *         const rows = await db.statement.findMany({ where: afterId ? { id: { gt: afterId } } : undefined,
 *           orderBy: { id: "asc" }, take, include: { mp: true } });
 *         return { lastId: rows.at(-1)?.id, docs: rows.map((s) => ({
 *           kind: "statement", refId: s.id, docType: "wypowiedz", source: "SEJM",
 *           title: `${s.speaker} (${s.club ?? "—"}): wypowiedź ${s.date.toISOString().slice(0, 10)}`,
 *           text: s.text, url: `/sejm/wypowiedzi/${s.id}`, date: s.date,
 *           domainIds: classifyDomains(s.text, keywords), visibility: "public",
 *           meta: { speaker: s.speaker, club: s.club } })) };
 *       },
 *     };
 *
 *   i dopisz go poniżej. Alternatywnie moduł może sam wołać `indexDocument()` po zapisie.
 * ──────────────────────────────────────────────────────────────────────────────
 */
import { itemsAdapter } from "./items";
import { journalAdapter, processesAdapter, stakeholdersAdapter } from "./journal";
import { sittingsAdapter, transcriptsAdapter } from "./sittings";
import { statementsAdapter } from "./statements";
import type { SearchAdapter } from "./types";

export type { SearchAdapter } from "./types";

export const SEARCH_ADAPTERS: SearchAdapter[] = [
  itemsAdapter,
  sittingsAdapter,
  transcriptsAdapter,
  statementsAdapter,
  // Dziennik agencji (ekspert N) — wpisy, interesariusze spoza Sejmu, procesy śledzone ręcznie.
  journalAdapter,
  stakeholdersAdapter,
  processesAdapter,
];
