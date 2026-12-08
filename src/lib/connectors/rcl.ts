import * as cheerio from "cheerio";
import type {
  ConnectorOptions,
  ConnectorResult,
  NormalizedEvent,
  NormalizedItem,
  NormalizedItemKind,
  NormalizedItemStatus,
} from "../types";
import { classifyTextToDomainSlugs } from "../domains";
import { envInt, errorMessage, fetchText } from "./http";
import { findPolishLongDate, formatDatePL, parsePolishDate, parseWarsawDateTime } from "./dates";
import { parseCsvRecords } from "./csv";
import { cleanText } from "./text";

/**
 * Rządowe projekty aktów prawnych.
 *
 * Źródło główne — „Wykaz prac legislacyjnych i programowych Rady Ministrów” (KPRM,
 * https://www.gov.pl/web/premier/wplip-rm), publikowany przez gov.pl również jako
 * plik CSV (separator „;”, ~1,5 tys. projektów: numer UD/UC/RD/ID…, tytuł, organ
 * odpowiedzialny, planowany termin przyjęcia przez RM, status realizacji, data publikacji).
 * Struktura CSV zweryfikowana na żywo (12.2026) — fixtura w __fixtures__/rcl/.
 *
 * Źródło uzupełniające — listy projektów Rządowego Centrum Legislacji
 * (legislacja.rcl.gov.pl/lista). Serwis nie ma API i z tego środowiska był niedostępny
 * (również dla zewnętrznych narzędzi pobierania: HTTP 503), więc parser opiera się
 * wyłącznie na stabilnych elementach: linkach `/projekt/{id}` i numerze z wykazu
 * w wierszu. Pozycje z RCL dopasowane po numerze dostają link do strony projektu w RCL;
 * awaria RCL daje tylko ostrzeżenie. Wyłączenie: RCL_HTML=0.
 *
 * Gdy zawiedzie wykaz KPRM — dane przykładowe (isFallback: true).
 */

const WYKAZ_PAGE = "https://www.gov.pl/web/premier/wplip-rm";
/** Plik CSV rejestru „Wykaz prac legislacyjnych i programowych RM” (id rejestru gov.pl). */
const WYKAZ_CSV = process.env.RCL_WYKAZ_CSV_URL?.trim() || "https://www.gov.pl/register-file/Rejestr_20874195.csv";
const RCL_BASE = "https://legislacja.rcl.gov.pl";
const RCL_LISTS = [`${RCL_BASE}/lista?typeId=2`, `${RCL_BASE}/lista?typeId=1`];

/** Numer projektu z wykazu, np. UD123, UC45, RD12, ID308, UDER7, UPRO3. */
const WYKAZ_NUMBER_RE = /\b([URI](?:D|C|A|PRO|DER)\d{1,4})\b/;

/** Rozwinięcia jednoznacznych skrótów organów używanych w wykazie. */
const ORGAN_NAMES: Record<string, string> = {
  MZ: "Minister Zdrowia",
  MF: "Minister Finansów",
  MFiG: "Minister Finansów i Gospodarki",
  MS: "Minister Sprawiedliwości",
  MI: "Minister Infrastruktury",
  MSWiA: "Minister Spraw Wewnętrznych i Administracji",
  MRPiPS: "Minister Rodziny, Pracy i Polityki Społecznej",
  MRiRW: "Minister Rolnictwa i Rozwoju Wsi",
  "MKiŚ": "Minister Klimatu i Środowiska",
  MC: "Minister Cyfryzacji",
  MON: "Minister Obrony Narodowej",
  MRiT: "Minister Rozwoju i Technologii",
  MFiPR: "Minister Funduszy i Polityki Regionalnej",
  MSiT: "Minister Sportu i Turystyki",
  MKiDN: "Minister Kultury i Dziedzictwa Narodowego",
  MNiSW: "Minister Nauki i Szkolnictwa Wyższego",
  MAP: "Minister Aktywów Państwowych",
  MSZ: "Minister Spraw Zagranicznych",
};

export type WykazRecord = Record<string, string>;

const col = (r: WykazRecord, name: string) => cleanText(r[name]);

function wykazKind(rodzaj: string): NormalizedItemKind {
  if (/ustaw/i.test(rodzaj) || /rozporządze/i.test(rodzaj)) return "PROJEKT";
  return "INNE";
}

export function organName(abbr?: string): string | undefined {
  if (!abbr) return undefined;
  return ORGAN_NAMES[abbr] ?? abbr;
}

function truncate(text: string | undefined, max: number): string | undefined {
  if (!text) return undefined;
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).trim()}…`;
}

/** Status/etap z pól „Status realizacji”, „Planowane przyjęcie przez RM” i „Informacja o rezygnacji”. */
export function wykazStatus(
  r: WykazRecord,
  now = new Date(),
): { status: NormalizedItemStatus; stage: string; adoptedAt?: Date } {
  const status = (col(r, "Status realizacji") ?? "").toLowerCase();
  const planned = col(r, "Planowane przyjęcie przez RM") ?? "";
  const resignation = col(r, "Informacja o rezygnacji z prac nad projektem");

  if (status.startsWith("wycofan") || resignation || /\bWYCOFANY\b/.test(planned)) {
    return { status: "WYCOFANY", stage: "Wycofany z wykazu prac Rady Ministrów" };
  }
  if (status.startsWith("zrealizowan") || /\bZREALIZOWANY\b/.test(planned)) {
    const adoptedAt = findPolishLongDate(planned.replace(/^[\s\S]*?ZREALIZOWANY/, ""));
    const how = /trybie obiegowym/i.test(planned) ? " w trybie obiegowym" : "";
    return {
      status: "PRZYJETY",
      stage: adoptedAt
        ? `Przyjęty przez Radę Ministrów${how} (${formatDatePL(adoptedAt)})`
        : "Zrealizowany (przyjęty przez Radę Ministrów)",
      adoptedAt,
    };
  }
  const published = parseWarsawDateTime(col(r, "Data publikacji"));
  const isNew = published ? now.getTime() - published.getTime() < 14 * 86_400_000 : false;
  const plannedTerm = cleanText(planned.replace(/[-–]\s*$/, ""));
  return {
    status: isNew ? "NOWY" : "W_TOKU",
    stage: plannedTerm ? `W przygotowaniu — planowane przyjęcie przez RM: ${plannedTerm}` : "W przygotowaniu",
  };
}

export function mapWykazRecord(r: WykazRecord, now = new Date()): NormalizedItem | null {
  const number = col(r, "Numer projektu");
  const rawTitle = col(r, "Tytuł");
  if (!number || !rawTitle) return null;
  // „… POPRZEDNI TYTUŁ: …” — zachowujemy bieżący tytuł, poprzedni trafia do opisu.
  const [title, previousTitle] = rawTitle.split(/\s*POPRZEDNI TYTUŁ:\s*/);
  const goals = col(r, "Cele projektu oraz informacja o przyczynach i potrzebie rozwiązań planowanych w projekcie");
  const type = col(r, "Typ dokumentu");
  const extra = col(r, "Informacja dodatkowa");
  const person = col(r, "Osoba odpowiedzialna");
  const organ = col(r, "Organ odpowiedzialny") ?? col(r, "Organ odpowiedzialny za opracowanie projektu");
  const published = parseWarsawDateTime(col(r, "Data publikacji"));
  const { status, stage, adoptedAt } = wykazStatus(r, now);

  const summary = [
    truncate(goals, 700),
    type && !/^D\b/.test(type) ? `Typ: ${type}.` : undefined,
    extra,
    previousTitle ? `Poprzedni tytuł: ${previousTitle}.` : undefined,
    person ? `Osoba odpowiedzialna: ${person}.` : undefined,
    `Numer w wykazie prac RM: ${number}.`,
  ]
    .filter(Boolean)
    .join(" ");

  const events: NormalizedEvent[] = [];
  if (published) events.push({ label: `Projekt w wykazie prac Rady Ministrów (${number})`, date: published });
  if (adoptedAt) events.push({ label: stage, date: adoptedAt });

  return {
    externalId: `rcl-wykaz-${number}`,
    kind: wykazKind(col(r, "Rodzaj dokumentu") ?? title),
    status,
    title,
    summary,
    stage,
    institution: organName(organ),
    url: cleanText(r["Podgląd"]) ?? WYKAZ_PAGE,
    documentDate: published,
    publishedAt: published,
    domainSlugs: classifyTextToDomainSlugs([title, truncate(goals, 400)].filter(Boolean).join(" ")),
    events,
    raw: { number, organ, status: col(r, "Status realizacji"), planned: col(r, "Planowane przyjęcie przez RM") },
  };
}

export function parseWykazCsv(csv: string, now = new Date()): NormalizedItem[] {
  const records = parseCsvRecords(csv, ";");
  if (records.length > 0 && !("Numer projektu" in records[0] && "Tytuł" in records[0])) {
    throw new Error("CSV wykazu prac RM ma nieoczekiwane kolumny — prawdopodobna zmiana formatu");
  }
  return records.map((r) => mapWykazRecord(r, now)).filter((x): x is NormalizedItem => x !== null);
}

/* ------------------------------------------------------------------------ */
/* RCL (legislacja.rcl.gov.pl) — lista projektów                             */
/* ------------------------------------------------------------------------ */

export type RclListEntry = {
  id: string;
  title: string;
  url: string;
  number?: string;
  date?: Date;
};

/**
 * Parser listy projektów RCL. Opiera się tylko na linkach `/projekt/{id}` (tytuł projektu)
 * i tekście najbliższego wiersza/elementu listy (numer z wykazu, data „DD-MM-RRRR”).
 */
export function parseRclListPage(html: string, base = RCL_BASE): RclListEntry[] {
  const $ = cheerio.load(html);
  const byId = new Map<string, RclListEntry>();
  $("a[href*='/projekt/']").each((_, el) => {
    const href = $(el).attr("href") ?? "";
    const id = href.match(/\/projekt\/(\d+)/)?.[1];
    const title = cleanText($(el).text());
    if (!id || !title || title.length < 15 || byId.has(id)) return;
    const container = $(el).closest("tr, li, .project, article");
    const scope = container.length ? container : $(el).parent();
    // Tekst komórek łączony spacjami — `.text()` skleja sąsiednie komórki bez odstępu.
    const cells = scope.find("td, th, span, div, p").map((__, n) => $(n).text()).get();
    const rowText = cleanText(cells.length > 0 ? cells.join(" ") : scope.text()) ?? "";
    const date = rowText.match(/\b\d{2}[.-]\d{2}[.-]\d{4}\b/)?.[0];
    byId.set(id, {
      id,
      title,
      url: href.startsWith("http") ? href : `${base}${href.startsWith("/") ? "" : "/"}${href}`,
      number: (rowText.match(WYKAZ_NUMBER_RE) ?? title.match(WYKAZ_NUMBER_RE))?.[1],
      date: parsePolishDate(date),
    });
  });
  return [...byId.values()];
}

function mapRclEntry(e: RclListEntry): NormalizedItem {
  return {
    externalId: `rcl-${e.id}`,
    kind: "PROJEKT",
    status: "W_TOKU",
    title: e.title,
    stage: "Projekt w Rządowym Centrum Legislacji",
    institution: "Rządowe Centrum Legislacji",
    url: e.url,
    documentDate: e.date,
    domainSlugs: classifyTextToDomainSlugs(e.title),
    raw: e,
  };
}

/** Łączy wykaz KPRM z listą RCL: dopasowane po numerze dostają link do RCL, reszta RCL jako osobne pozycje. */
export function mergeWithRcl(items: NormalizedItem[], rcl: RclListEntry[]): NormalizedItem[] {
  const byNumber = new Map(items.map((i) => [i.externalId.replace(/^rcl-wykaz-/, ""), i]));
  const extra: NormalizedItem[] = [];
  for (const e of rcl) {
    const match = e.number ? byNumber.get(e.number) : undefined;
    if (match) {
      match.summary = [match.summary, `Projekt w RCL: ${e.url}`].filter(Boolean).join(" ");
      match.url = e.url;
    } else {
      extra.push(mapRclEntry(e));
    }
  }
  return [...items, ...extra];
}

async function fetchRclEntries(): Promise<RclListEntry[]> {
  const pages = await Promise.all(
    RCL_LISTS.map((url) => fetchText(url, { timeoutMs: 12_000, retries: 1, headers: { Accept: "text/html" } })),
  );
  return pages.flatMap((html) => parseRclListPage(html));
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function fetchRclItems(_opts: ConnectorOptions = {}): Promise<ConnectorResult> {
  const warnings: string[] = [];
  const rclEnabled = envInt("RCL_HTML", 1) !== 0;
  const rclPromise = rclEnabled
    ? fetchRclEntries().catch((err) => {
        warnings.push(`RCL (legislacja.rcl.gov.pl) niedostępne: ${errorMessage(err)}`);
        return [] as RclListEntry[];
      })
    : Promise.resolve([] as RclListEntry[]);

  try {
    const csv = await fetchText(WYKAZ_CSV, { timeoutMs: 60_000, retries: 2, headers: { Accept: "text/csv" } });
    const items = parseWykazCsv(csv);
    if (items.length === 0) {
      throw new Error("Wykaz prac RM nie zawiera żadnych projektów — prawdopodobna zmiana formatu CSV");
    }
    const merged = mergeWithRcl(items, await rclPromise);
    return {
      items: merged,
      isFallback: false,
      errorMessage: warnings.length > 0 ? warnings.join("; ") : undefined,
    };
  } catch (err) {
    await rclPromise;
    return {
      items: rclFallbackItems(),
      isFallback: true,
      errorMessage: [`Wykaz prac RM: ${errorMessage(err)}`, ...warnings].join("; "),
    };
  }
}

/** Dane przykładowe używane, gdy RCL jest niedostępny lub struktura strony się zmieniła. */
export function rclFallbackItems(): NormalizedItem[] {
  const now = new Date();
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

  return [
    {
      externalId: "rcl-demo-1",
      kind: "PROJEKT",
      status: "W_TOKU",
      title: "Projekt rozporządzenia Ministra Klimatu i Środowiska w sprawie szczegółowych warunków przyłączenia magazynów energii do sieci",
      stage: "Uzgodnienia międzyresortowe",
      institution: "Ministerstwo Klimatu i Środowiska",
      url: "https://legislacja.rcl.gov.pl/projekt/12400000",
      documentDate: daysAgo(15),
      domainSlugs: ["energetyka-i-klimat"],
    },
    {
      externalId: "rcl-demo-2",
      kind: "PROJEKT",
      status: "W_TOKU",
      title: "Projekt ustawy o zmianie ustawy o świadczeniach opieki zdrowotnej finansowanych ze środków publicznych",
      stage: "Konsultacje publiczne",
      institution: "Ministerstwo Zdrowia",
      url: "https://legislacja.rcl.gov.pl/projekt/12400001",
      documentDate: daysAgo(9),
      domainSlugs: ["zdrowie-i-farmacja"],
    },
    {
      externalId: "rcl-demo-3",
      kind: "PROJEKT",
      status: "NOWY",
      title: "Projekt rozporządzenia Rady Ministrów w sprawie Krajowych Ram Interoperacyjności systemów teleinformatycznych",
      stage: "Skierowano do opiniowania",
      institution: "Kancelaria Prezesa Rady Ministrów",
      url: "https://legislacja.rcl.gov.pl/projekt/12400002",
      documentDate: daysAgo(3),
      domainSlugs: ["cyfryzacja-i-telekomunikacja"],
    },
    {
      externalId: "rcl-demo-4",
      kind: "PROJEKT",
      status: "PRZYJETY",
      title: "Projekt ustawy o zmianie ustawy o ochronie niektórych praw konsumentów w handlu internetowym",
      stage: "Przyjęty przez Radę Ministrów",
      institution: "Ministerstwo Rozwoju i Technologii",
      url: "https://legislacja.rcl.gov.pl/projekt/12400003",
      documentDate: daysAgo(35),
      domainSlugs: ["handel-i-e-commerce"],
    },
  ];
}
