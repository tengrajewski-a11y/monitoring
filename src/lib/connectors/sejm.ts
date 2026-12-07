import type {
  ConnectorOptions,
  ConnectorResult,
  NormalizedEvent,
  NormalizedItem,
  NormalizedItemKind,
  NormalizedItemStatus,
} from "../types";
import { classifyTextToDomainSlugs } from "../domains";
import { HttpError, envInt, errorMessage, fetchJson, mapWithConcurrency } from "./http";
import { dayKey, formatDatePL, parseDateOnly, parseWarsawDateTime, toWarsawLocalIso } from "./dates";
import { capitalizeFirst, cleanText } from "./text";

/**
 * Konektor do oficjalnego API Sejmu RP (https://api.sejm.gov.pl/, specyfikacja:
 * /sejm/openapi/ i /eli/openapi/).
 *
 * Wykorzystywane endpointy:
 *  - GET /sejm/term                              — bieżąca kadencja (`current: true`)
 *  - GET /sejm/term{t}/processes?limit=&offset=  — lista procesów (nagłówki; parametr
 *                                                  `modifiedSince` przy imporcie przyrostowym)
 *  - GET /sejm/term{t}/processes/{num}           — szczegóły procesu z drzewem etapów (`stages`)
 *  - GET /eli/acts/{DU|MP}/{rok}                 — akty ogłoszone w Dz.U. / M.P. (obiekt `{items}`)
 *
 * Tryby:
 *  - pełny (brak `since`): wszystkie śledzone procesy kadencji (projekty ustaw, uchwał,
 *    informacje rządowe); szczegóły (etapy) tylko dla procesów otwartych, zmienionych
 *    w ostatnich SEJM_DETAILS_DAYS dniach lub zamkniętych bez uchwalenia; akty ELI
 *    z bieżącego i poprzednich lat (SEJM_ELI_YEARS),
 *  - przyrostowy (`since`): tylko procesy/akty zmienione od `since` (z zapasem),
 *    szczegóły dla każdego zmienionego procesu.
 *
 * Gdy oba strumienie (procesy i akty) zawiodą, konektor zwraca dane przykładowe
 * (isFallback: true). Częściowa awaria daje dane na żywo + errorMessage.
 */

const API_BASE = "https://api.sejm.gov.pl";
export const DEFAULT_SEJM_TERM = 10;
const SEJM_CONCURRENCY = 4;
/** Zapas czasu dla importu przyrostowego (strefy czasowe, opóźnienia indeksowania API). */
const SINCE_MARGIN_MS = 36 * 3_600_000;

/* ------------------------------------------------------------------------ */
/* Typy surowych odpowiedzi                                                  */
/* ------------------------------------------------------------------------ */

export type RawLink = { href?: string; rel?: string };

export type RawProcessHeader = {
  term?: number;
  number?: string | number;
  title?: string;
  titleFinal?: string;
  description?: string;
  documentDate?: string;
  processStartDate?: string;
  changeDate?: string;
  closureDate?: string;
  documentType?: string;
  documentTypeEnum?: string;
  UE?: string;
  ELI?: string;
  address?: string;
  displayAddress?: string;
  passed?: boolean;
  urgencyStatus?: string;
  comments?: string;
  links?: RawLink[];
};

export type RawVoting = {
  description?: string;
  topic?: string;
  yes?: number;
  no?: number;
  abstain?: number;
  date?: string;
};

export type RawProcessStage = {
  stageName?: string;
  stageType?: string;
  date?: string;
  children?: RawProcessStage[];
  decision?: string;
  comment?: string;
  position?: string;
  printNumber?: string;
  organ?: string;
  committeeCode?: string;
  sittingNum?: number;
  /** Tekst ustawy uchwalonej w III czytaniu (PDF). */
  textAfter3?: string;
  reportFile?: string;
  voting?: RawVoting;
};

export type RawProcessDetails = RawProcessHeader & {
  stages?: RawProcessStage[];
  rclNum?: string;
  rclLink?: string;
};

export type RawEliAct = {
  ELI?: string;
  address?: string;
  publisher?: string;
  year?: number;
  pos?: number;
  title?: string;
  type?: string;
  status?: string;
  displayAddress?: string;
  announcementDate?: string;
  promulgation?: string;
  changeDate?: string;
  textPDF?: boolean;
  textHTML?: boolean;
  keywords?: string[];
};

export type RawEliList = { items?: RawEliAct[]; count?: number; totalCount?: number } | RawEliAct[];

/* ------------------------------------------------------------------------ */
/* Procesy legislacyjne — mapowanie                                          */
/* ------------------------------------------------------------------------ */

/** Typy dokumentów, które śledzimy (pomijamy listy kandydatów, wnioski personalne itp.). */
const TRACKED_DOCUMENT_TYPES = new Set(["projekt ustawy", "projekt uchwały", "informacja rządowa"]);

export function isTrackedProcess(p: RawProcessHeader): boolean {
  if (p.documentTypeEnum === "BILL" || p.documentTypeEnum === "DRAFT_RESOLUTION") return true;
  return TRACKED_DOCUMENT_TYPES.has((p.documentType ?? "").trim().toLowerCase());
}

const INITIATORS: Array<[RegExp, string]> = [
  [/^rządow/i, "projekt rządowy"],
  [/^poselsk/i, "projekt poselski"],
  [/^senack/i, "projekt senacki"],
  [/^obywatelsk/i, "projekt obywatelski"],
  [/^komisyjn/i, "projekt komisyjny"],
  [/^prezydenck/i, "projekt prezydencki"],
  [/prezydium sejmu/i, "projekt Prezydium Sejmu"],
];

function processInstitution(p: RawProcessHeader): string {
  const title = p.title ?? "";
  const initiator =
    INITIATORS.find(([re]) => re.test(title))?.[1] ??
    ((p.documentType ?? "").toLowerCase() === "informacja rządowa" ? "informacja rządowa" : undefined);
  return initiator ? `Sejm RP (${initiator})` : "Sejm RP";
}

function stageDate(s: RawProcessStage): string | undefined {
  if (s.date) return s.date;
  const childDates = (s.children ?? []).map(stageDate).filter((d): d is string => Boolean(d));
  return childDates.sort().at(-1);
}

/** Kody komisji, do których skierowano projekt (dzieci etapu typu „Referral”). */
function referralCommittees(s: RawProcessStage): string[] {
  const codes = (s.children ?? [])
    .filter((c) => c.stageType === "Referral" && c.committeeCode && c.committeeCode !== "Sejm")
    .map((c) => c.committeeCode as string);
  return [...new Set(codes)];
}

function stageLabel(s: RawProcessStage): string {
  const name = cleanText(s.stageName) ?? "Etap procesu";
  const committees = referralCommittees(s);
  const detail =
    cleanText(s.decision) ??
    cleanText(s.position) ??
    cleanText(s.organ) ??
    (committees.length > 0 ? `skierowano do komisji ${committees.join(", ")}` : undefined);
  return detail ? `${name}: ${detail}` : name;
}

function votingLabel(v: RawVoting): string | undefined {
  if (v.yes == null || v.no == null) return undefined;
  const what = cleanText(v.description) ?? cleanText(v.topic) ?? "głosowanie";
  return `Głosowanie (${what}): za ${v.yes}, przeciw ${v.no}, wstrzymało się ${v.abstain ?? 0}`;
}

function withDate(label: string, date?: string): string {
  const parsed = parseDateOnly(date);
  return parsed ? `${label} (${formatDatePL(parsed)})` : label;
}

function findEnd(stages?: RawProcessStage[]): RawProcessStage | undefined {
  return stages?.find((s) => s.stageType === "End");
}

/**
 * Etapy po uchwaleniu, które oznaczają, że ustawa nie trafiła jeszcze do Dziennika Ustaw
 * mimo `passed: true` (weto Prezydenta, wniosek do Trybunału Konstytucyjnego).
 */
const PENDING_AFTER_PASSING = new Set(["Veto", "PresidentToTribunal", "PresidentMotionConsideration"]);

/**
 * Status pozycji na podstawie nagłówka procesu i (opcjonalnie) jego etapów.
 *
 * Semantyka API: `passed`/`closureDate` dotyczą uchwalenia przez Sejm (III czytanie),
 * etap końcowy „Uchwalono” pojawia się zaraz po nim. Publikacja = obecność `ELI`.
 */
export function deriveProcessStatus(
  p: RawProcessHeader,
  stages?: RawProcessStage[],
): NormalizedItemStatus {
  const endName = (findEnd(stages)?.stageName ?? "").trim().toLowerCase();
  if (endName.startsWith("wycofan")) return "WYCOFANY";
  if (endName.startsWith("odrzuc") || endName.startsWith("nie uchwal")) return "ODRZUCONY";
  if (p.ELI) return "OPUBLIKOWANY";
  if (p.passed || endName.startsWith("uchwal")) {
    const lastStep = stages?.filter((s) => s.stageType !== "End").at(-1);
    return lastStep && PENDING_AFTER_PASSING.has(lastStep.stageType ?? "") ? "W_TOKU" : "PRZYJETY";
  }
  if (p.closureDate) return "NIEZNANY";
  if (!stages) return "W_TOKU";
  const steps = stages.filter((s) => s.stageType !== "End");
  return steps.length <= 1 ? "NOWY" : "W_TOKU";
}

/** Opis bieżącego etapu, np. „II czytanie na posiedzeniu Sejmu: … (04.12.2026)”. */
export function describeCurrentStage(
  p: RawProcessHeader,
  stages?: RawProcessStage[],
): string | undefined {
  if (p.ELI && p.displayAddress) return `Opublikowano: ${p.displayAddress}`;
  const end = findEnd(stages);
  if (end && !/^uchwal/i.test(end.stageName ?? "")) {
    return withDate(cleanText(end.stageName) ?? "Zakończono", end.date ?? p.closureDate);
  }
  const last = stages?.filter((s) => s.stageType !== "End").at(-1);
  if (!last) return undefined;
  return withDate(stageLabel(last), stageDate(last));
}

/** Historia etapów procesu → zdarzenia (etapy główne + sprawozdania komisji, wysłuchania). */
export function processEvents(p: RawProcessHeader, stages: RawProcessStage[]): NormalizedEvent[] {
  const events: NormalizedEvent[] = [];
  for (const s of stages) {
    if (s.stageType === "End") {
      events.push({
        label: `Zakończenie prac w Sejmie: ${cleanText(s.stageName) ?? "—"}`,
        date: parseDateOnly(s.date ?? p.closureDate),
      });
      continue;
    }
    events.push({ label: stageLabel(s), date: parseDateOnly(stageDate(s)) });
    for (const c of s.children ?? []) {
      if (c.stageType === "CommitteeReport" || c.stageType === "PublicHearing") {
        const name = cleanText(c.stageName) ?? "Sprawozdanie";
        events.push({
          label: c.printNumber ? `${name} (druk nr ${c.printNumber})` : name,
          date: parseDateOnly(c.date),
        });
      } else if (c.stageType === "Voting" && c.voting) {
        const label = votingLabel(c.voting);
        if (label) events.push({ label, date: parseDateOnly(c.voting.date ?? c.date) });
      }
    }
  }
  return dedupeEvents(events);
}

export function dedupeEvents(events: NormalizedEvent[]): NormalizedEvent[] {
  const seen = new Set<string>();
  return events.filter((e) => {
    const key = `${e.label}|${dayKey(e.date)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function asSentence(text: string): string {
  return /[.!?…]$/.test(text) ? text : `${text}.`;
}

/** Numer druku, od którego zaczął się proces (etap „Start”), albo numer procesu. */
function startPrintNumber(stages?: RawProcessStage[]): string | undefined {
  const fromStages = stages?.find((s) => s.stageType === "Start")?.printNumber;
  return cleanText(fromStages) ?? undefined;
}

/**
 * Najlepszy link do tekstu: akt ogłoszony (ELI) → tekst uchwalony w III czytaniu →
 * druk sejmowy (projekt).
 */
export function processTextUrl(
  p: RawProcessHeader,
  term: number,
  stages?: RawProcessStage[],
): string | undefined {
  const eli = cleanText(p.ELI);
  if (eli) return `${API_BASE}/eli/acts/${eli}/text.pdf`;
  const passedText = stages?.map((s) => s.textAfter3).filter(Boolean).at(-1);
  if (passedText) return passedText;
  const print = startPrintNumber(stages);
  if (print) {
    const n = encodeURIComponent(print);
    return `${API_BASE}/sejm/term${term}/prints/${n}/${n}.pdf`;
  }
  return undefined;
}

function processKind(p: RawProcessHeader): NormalizedItemKind {
  if (p.documentTypeEnum === "BILL" || p.documentTypeEnum === "DRAFT_RESOLUTION") return "PROJEKT";
  const type = (p.documentType ?? "").toLowerCase();
  return type.startsWith("projekt") ? "PROJEKT" : "INNE";
}

/**
 * Mapuje proces legislacyjny. Bez `details` pozycja jest oznaczana jako `partial`
 * (status/etap wyliczone tylko z nagłówka — ingest nie nadpisze nimi bogatszych danych).
 */
export function mapProcess(
  header: RawProcessHeader,
  term: number,
  details?: RawProcessDetails,
): NormalizedItem | null {
  const p: RawProcessDetails = details ? { ...header, ...details } : header;
  const number = p.number != null ? String(p.number).trim() : "";
  const title = cleanText(p.title);
  if (!number || !title) return null;

  const stages = details?.stages;
  const description = cleanText(p.description);
  const print = startPrintNumber(stages);
  const summary = [
    description ? asSentence(capitalizeFirst(description)) : undefined,
    print ? `Druk nr ${print}.` : undefined,
    p.ELI && p.displayAddress ? `Ogłoszono: ${p.displayAddress}.` : undefined,
    p.UE === "ENFORCEMENT" || p.UE === "ADAPTATION" ? "Projekt wykonuje prawo Unii Europejskiej." : undefined,
    p.urgencyStatus === "URGENT" ? "Projekt pilny." : undefined,
    details?.rclNum ? `Numer projektu rządowego (RCL): ${details.rclNum}.` : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  return {
    externalId: `sejm-process-${term}-${number}`,
    kind: processKind(p),
    status: deriveProcessStatus(p, stages),
    title,
    summary: summary || undefined,
    stage: describeCurrentStage(p, stages),
    institution: processInstitution(p),
    url: `https://www.sejm.gov.pl/Sejm${term}.nsf/PrzebiegProc.xsp?nr=${encodeURIComponent(number)}`,
    textUrl: processTextUrl(p, term, stages),
    documentDate: parseDateOnly(p.documentDate),
    publishedAt: parseDateOnly(p.processStartDate),
    domainSlugs: classifyTextToDomainSlugs(
      [title, cleanText(p.titleFinal), description].filter(Boolean).join(" "),
    ),
    events: stages ? processEvents(p, stages) : undefined,
    partial: !details,
    raw: details ?? header,
  };
}

/* ------------------------------------------------------------------------ */
/* Akty ELI (Dziennik Ustaw, Monitor Polski) — mapowanie                     */
/* ------------------------------------------------------------------------ */

/** Statusy aktów, których nie monitorujemy (powołania, odznaczenia itp.). */
const SKIPPED_ACT_STATUSES = new Set(["akt indywidualny"]);

export function isTrackedAct(a: RawEliAct): boolean {
  return !SKIPPED_ACT_STATUSES.has((a.status ?? "").trim().toLowerCase());
}

const GENITIVE_TO_NOMINATIVE: Array<[RegExp, string]> = [
  [/^Rady Ministrów\b/u, "Rada Ministrów"],
  [/^Ministra\b/u, "Minister"],
  [/^Prezesa\b/u, "Prezes"],
  [/^Marszałka\b/u, "Marszałek"],
  [/^Prezydenta\b/u, "Prezydent"],
  [/^Państwowej Komisji Wyborczej\b/u, "Państwowa Komisja Wyborcza"],
  [/^Krajowej Rady\b/u, "Krajowa Rada"],
  [/^Rady\b/u, "Rada"],
  [/^Komisji\b/u, "Komisja"],
  [/^Sejmu\b/u, "Sejm"],
  [/^Senatu\b/u, "Senat"],
  [/^Rzecznika\b/u, "Rzecznik"],
  [/^Przewodniczącego\b/u, "Przewodniczący"],
  [/^Szefa\b/u, "Szef"],
  [/^Głównego\b/u, "Główny"],
  [/^Generalnego\b/u, "Generalny"],
  [/^Trybunału\b/u, "Trybunał"],
  [/^Sądu\b/u, "Sąd"],
  [/^Pierwszego Prezesa\b/u, "Pierwszy Prezes"],
];

const ACT_TYPES =
  "Rozporządzenie|Obwieszczenie|Uchwała|Zarządzenie|Postanowienie|Komunikat|Ogłoszenie|Decyzja|Informacja|Apel|Wyjaśnienie|Sprostowanie|Oświadczenie|Regulamin|Statut";
const ISSUER_RE = new RegExp(`^(?:${ACT_TYPES})(?:\\s+nr\\s+\\S+)?\\s+(.+?)\\s+z\\s+dnia\\s`, "iu");

/** Organ wydający akt, wyprowadzony z tytułu („Rozporządzenie Ministra Zdrowia z dnia…” → „Minister Zdrowia”). */
export function issuerFromTitle(title: string): string | undefined {
  if (/^ustawa\b/iu.test(title)) return "Sejm RP";
  const m = title.match(ISSUER_RE);
  if (!m) return undefined;
  const genitive = m[1].trim();
  if (!/^\p{Lu}/u.test(genitive)) return undefined; // np. „Oświadczenie rządowe z dnia…”
  for (const [re, nominative] of GENITIVE_TO_NOMINATIVE) {
    if (re.test(genitive)) return genitive.replace(re, nominative);
  }
  return genitive;
}

function journalName(publisher?: string): string {
  if (publisher === "DU") return "Dziennik Ustaw";
  if (publisher === "MP") return "Monitor Polski";
  return publisher ?? "Dziennik urzędowy";
}

function actKind(publisher: string, type: string): NormalizedItemKind {
  if (publisher === "MP") return "AKT_MP";
  if (/^ustawa/iu.test(type)) return "USTAWA";
  if (/^rozporz/iu.test(type)) return "ROZPORZADZENIE";
  return "INNE";
}

export function mapEliAct(a: RawEliAct): NormalizedItem | null {
  const eli =
    cleanText(a.ELI) ??
    (a.publisher && a.year && a.pos ? `${a.publisher}/${a.year}/${a.pos}` : undefined);
  const title = cleanText(a.title);
  if (!eli || !title) return null;

  const publisher = a.publisher ?? eli.split("/")[0];
  const type = cleanText(a.type) ?? "";
  const journal = journalName(publisher);
  const display = cleanText(a.displayAddress) ?? `${journal} ${a.year ?? ""} poz. ${a.pos ?? ""}`.trim();
  const legalStatus = cleanText(a.status);
  const promulgation = parseDateOnly(a.promulgation);

  return {
    externalId: `sejm-eli-${eli}`,
    kind: actKind(publisher, type),
    status: "OPUBLIKOWANY",
    title,
    summary: [type, display, legalStatus ? `status prawny: ${legalStatus}` : undefined]
      .filter(Boolean)
      .join(" · "),
    stage: `Ogłoszono: ${display}${legalStatus ? ` (${legalStatus})` : ""}`,
    institution: issuerFromTitle(title) ?? journal,
    url: a.address
      ? `https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=${encodeURIComponent(a.address)}`
      : `https://eli.gov.pl/eli/${eli}/ogl`,
    textUrl: a.textPDF
      ? `${API_BASE}/eli/acts/${eli}/text.pdf`
      : a.textHTML
        ? `${API_BASE}/eli/acts/${eli}/text.html`
        : undefined,
    documentDate: parseDateOnly(a.announcementDate) ?? promulgation,
    publishedAt: promulgation,
    domainSlugs: classifyTextToDomainSlugs([title, ...(a.keywords ?? [])].join(" ")),
    events: promulgation ? [{ label: `Ogłoszono: ${display}`, date: promulgation }] : undefined,
    raw: a,
  };
}

/* ------------------------------------------------------------------------ */
/* Pobieranie                                                                */
/* ------------------------------------------------------------------------ */

/** Bieżąca kadencja Sejmu: zmienna SEJM_TERM albo `current: true` z /sejm/term. */
export async function resolveSejmTerm(): Promise<number> {
  const fromEnv = envInt("SEJM_TERM", 0);
  if (fromEnv > 0) return fromEnv;
  try {
    const terms = await fetchJson<Array<{ num?: number; current?: boolean }>>(`${API_BASE}/sejm/term`, {
      timeoutMs: 10_000,
      retries: 1,
    });
    const current = terms.find((t) => t.current)?.num;
    if (current) return current;
  } catch {
    // brak odpowiedzi — używamy wartości domyślnej
  }
  return DEFAULT_SEJM_TERM;
}

function changedSince(changeDate: string | undefined, since: Date): boolean {
  const changed = parseWarsawDateTime(changeDate);
  return !changed || changed.getTime() >= since.getTime() - SINCE_MARGIN_MS;
}

async function fetchProcessHeaders(term: number, since?: Date): Promise<RawProcessHeader[]> {
  const pageSize = 1000;
  const all: RawProcessHeader[] = [];
  for (let offset = 0; offset < 20_000; offset += pageSize) {
    const params = new URLSearchParams({ limit: String(pageSize), offset: String(offset) });
    if (since) params.set("modifiedSince", toWarsawLocalIso(new Date(since.getTime() - SINCE_MARGIN_MS)));
    const page = await fetchJson<RawProcessHeader[]>(
      `${API_BASE}/sejm/term${term}/processes?${params}`,
      { timeoutMs: 45_000 },
    );
    if (!Array.isArray(page)) throw new Error("Nieoczekiwany format listy procesów (oczekiwano tablicy)");
    all.push(...page);
    if (page.length < pageSize) break;
  }
  return all;
}

/** Które procesy dostają pełne szczegóły (etapy) — kontrola liczby zapytań. */
export function selectProcessesForDetails(
  processes: RawProcessHeader[],
  opts: { since?: Date; now?: Date; detailsDays: number; maxDetails: number },
): RawProcessHeader[] {
  const byChangeDesc = [...processes].sort((a, b) =>
    (b.changeDate ?? "").localeCompare(a.changeDate ?? ""),
  );
  if (opts.since) return byChangeDesc.slice(0, opts.maxDetails);
  const cutoff = (opts.now ?? new Date()).getTime() - opts.detailsDays * 86_400_000;
  return byChangeDesc
    .filter((p) => {
      if (!p.closureDate) return true; // proces otwarty
      if (!p.passed) return true; // zamknięty bez uchwalenia — szczegóły rozróżnią odrzucenie/wycofanie
      const changed = parseWarsawDateTime(p.changeDate);
      return changed ? changed.getTime() >= cutoff : false;
    })
    .slice(0, opts.maxDetails);
}

async function fetchProcessItems(term: number, since?: Date) {
  const headers = (await fetchProcessHeaders(term, since)).filter(isTrackedProcess);
  const toDetail = selectProcessesForDetails(headers, {
    since,
    detailsDays: envInt("SEJM_DETAILS_DAYS", 90),
    maxDetails: since ? envInt("SEJM_MAX_DETAILS_INCREMENTAL", 300) : envInt("SEJM_MAX_DETAILS", 800),
  });

  let failed = 0;
  const details = new Map<string, RawProcessDetails>();
  await mapWithConcurrency(toDetail, SEJM_CONCURRENCY, async (p) => {
    const num = String(p.number);
    try {
      const d = await fetchJson<RawProcessDetails>(
        `${API_BASE}/sejm/term${term}/processes/${encodeURIComponent(num)}`,
        { timeoutMs: 20_000 },
      );
      details.set(num, d);
    } catch {
      failed++;
    }
  });

  const items = headers
    .map((h) => mapProcess(h, term, details.get(String(h.number))))
    .filter((x): x is NormalizedItem => x !== null);
  const warnings =
    failed > 0 ? [`Nie udało się pobrać szczegółów ${failed} z ${toDetail.length} procesów`] : [];
  return { items, warnings };
}

async function fetchEliYear(publisher: string, year: number): Promise<RawEliAct[]> {
  try {
    const data = await fetchJson<RawEliList>(`${API_BASE}/eli/acts/${publisher}/${year}`, {
      timeoutMs: 45_000,
    });
    return Array.isArray(data) ? data : (data.items ?? []);
  } catch (err) {
    // Na początku roku lista może jeszcze nie istnieć.
    if (err instanceof HttpError && err.status === 404) return [];
    throw err;
  }
}

/** Lata, z których pobieramy akty ELI: bieżący i (SEJM_ELI_YEARS − 1) poprzednich. */
export function eliYears(now = new Date(), count = envInt("SEJM_ELI_YEARS", 2)): number[] {
  const current = now.getUTCFullYear();
  return Array.from({ length: Math.max(1, count) }, (_, i) => current - i);
}

async function fetchEliActItems(since?: Date) {
  const lists: Array<{ publisher: string; year: number }> = [];
  for (const year of eliYears()) {
    for (const publisher of ["DU", "MP"]) lists.push({ publisher, year });
  }
  const warnings: string[] = [];
  const results = await mapWithConcurrency(lists, 2, async ({ publisher, year }) => {
    try {
      return await fetchEliYear(publisher, year);
    } catch (err) {
      warnings.push(`ELI ${publisher}/${year}: ${errorMessage(err)}`);
      return null;
    }
  });
  if (results.every((r) => r === null)) {
    throw new Error(warnings.join("; ") || "Brak odpowiedzi z API ELI");
  }
  const items = results
    .flatMap((r) => r ?? [])
    .filter(isTrackedAct)
    .filter((a) => !since || changedSince(a.changeDate, since))
    .map(mapEliAct)
    .filter((x): x is NormalizedItem => x !== null);
  return { items, warnings };
}

export async function fetchSejmItems(opts: ConnectorOptions = {}): Promise<ConnectorResult> {
  const errors: string[] = [];
  const term = await resolveSejmTerm();

  const [processes, acts] = await Promise.all([
    fetchProcessItems(term, opts.since).catch((err) => {
      errors.push(`Procesy legislacyjne: ${errorMessage(err)}`);
      return null;
    }),
    fetchEliActItems(opts.since).catch((err) => {
      errors.push(`Akty ELI: ${errorMessage(err)}`);
      return null;
    }),
  ]);

  if (processes === null && acts === null) {
    return { items: sejmFallbackItems(), isFallback: true, errorMessage: errors.join("; ") };
  }

  const items = [...(processes?.items ?? []), ...(acts?.items ?? [])];
  errors.push(...(processes?.warnings ?? []), ...(acts?.warnings ?? []));

  if (!opts.since && items.length === 0) {
    return {
      items: sejmFallbackItems(),
      isFallback: true,
      errorMessage: "API zwróciło pustą listę — prawdopodobna zmiana kontraktu API",
    };
  }

  return {
    items,
    isFallback: false,
    errorMessage: errors.length > 0 ? errors.join("; ") : undefined,
  };
}

/** Dane przykładowe używane, gdy API Sejmu jest niedostępne (np. brak dostępu sieciowego w środowisku). */
export function sejmFallbackItems(): NormalizedItem[] {
  const now = new Date();
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

  return [
    {
      externalId: "sejm-process-10-demo-1",
      kind: "PROJEKT",
      status: "W_TOKU",
      title:
        "Rządowy projekt ustawy o zmianie ustawy – Prawo energetyczne oraz niektórych innych ustaw",
      summary:
        "Projekt wprowadza przepisy dotyczące przyspieszenia przyłączeń instalacji OZE do sieci elektroenergetycznej.",
      stage: `Skierowano do Komisji do Spraw Energii (${formatDatePL(daysAgo(4))})`,
      institution: "Sejm RP (projekt rządowy)",
      url: "https://www.sejm.gov.pl/Sejm10.nsf/PrzebiegProc.xsp?nr=612",
      documentDate: daysAgo(20),
      publishedAt: daysAgo(19),
      domainSlugs: ["energetyka-i-klimat"],
    },
    {
      externalId: "sejm-process-10-demo-2",
      kind: "PROJEKT",
      status: "NOWY",
      title: "Poselski projekt ustawy o zmianie ustawy o refundacji leków, środków spożywczych specjalnego przeznaczenia żywieniowego oraz wyrobów medycznych",
      summary: "Projekt skraca terminy wydawania decyzji refundacyjnych i porządkuje wykaz leków refundowanych.",
      stage: `Projekt wpłynął do Sejmu (${formatDatePL(daysAgo(2))})`,
      institution: "Sejm RP (projekt poselski)",
      url: "https://www.sejm.gov.pl/Sejm10.nsf/PrzebiegProc.xsp?nr=598",
      documentDate: daysAgo(2),
      domainSlugs: ["zdrowie-i-farmacja"],
    },
    {
      externalId: "sejm-process-10-demo-3",
      kind: "PROJEKT",
      status: "W_TOKU",
      title: "Rządowy projekt ustawy o krajowym systemie cyberbezpieczeństwa (implementacja dyrektywy NIS2)",
      summary: "Wdrożenie dyrektywy NIS2 do polskiego porządku prawnego, nowe obowiązki dla podmiotów kluczowych i ważnych.",
      stage: `II czytanie na posiedzeniu Sejmu (${formatDatePL(daysAgo(7))})`,
      institution: "Sejm RP (projekt rządowy)",
      url: "https://www.sejm.gov.pl/Sejm10.nsf/PrzebiegProc.xsp?nr=550",
      documentDate: daysAgo(60),
      publishedAt: daysAgo(58),
      domainSlugs: ["cyfryzacja-i-telekomunikacja"],
    },
    {
      externalId: "sejm-process-10-demo-4",
      kind: "PROJEKT",
      status: "PRZYJETY",
      title: "Rządowy projekt ustawy o zmianie ustawy o prawach konsumenta oraz niektórych innych ustaw",
      summary: "Nowe obowiązki informacyjne dla platform handlu elektronicznego oraz zasady dot. opinii konsumenckich online.",
      stage: `Ustawę przekazano Prezydentowi do podpisu (${formatDatePL(daysAgo(10))})`,
      institution: "Sejm RP (projekt rządowy)",
      url: "https://www.sejm.gov.pl/Sejm10.nsf/PrzebiegProc.xsp?nr=477",
      documentDate: daysAgo(120),
      publishedAt: daysAgo(118),
      domainSlugs: ["handel-i-e-commerce"],
    },
    {
      externalId: "sejm-eli-demo-du-2026-1200",
      kind: "USTAWA",
      status: "OPUBLIKOWANY",
      title: "Ustawa z dnia 3 lipca 2026 r. o systemach wsparcia wytwarzania energii z magazynów energii",
      summary: "Ustawa · Dz.U. 2026 poz. 1200",
      institution: "Sejm RP",
      url: "https://eli.gov.pl/eli/DU/2026/1200/ogl",
      documentDate: daysAgo(30),
      publishedAt: daysAgo(28),
      domainSlugs: ["energetyka-i-klimat"],
    },
    {
      externalId: "sejm-eli-demo-mp-2026-540",
      kind: "AKT_MP",
      status: "OPUBLIKOWANY",
      title: "Obwieszczenie Ministra Zdrowia z dnia 12 lipca 2026 r. w sprawie wykazu leków refundowanych",
      summary: "Obwieszczenie · M.P. 2026 poz. 540",
      institution: "Minister Zdrowia",
      url: "https://eli.gov.pl/eli/MP/2026/540/ogl",
      documentDate: daysAgo(24),
      publishedAt: daysAgo(23),
      domainSlugs: ["zdrowie-i-farmacja"],
    },
  ];
}
