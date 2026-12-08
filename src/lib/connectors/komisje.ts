import { errorMessage, envInt, fetchJson, mapWithConcurrency } from "./http";
import { parseDateOnly, parseWarsawDateTime } from "./dates";
import { cleanText, htmlToText } from "./text";
import { resolveSejmTerm } from "./sejm";

/**
 * Konektor do komisji sejmowych i ich posiedzeń, poprzez oficjalne API
 * Sejmu RP (https://api.sejm.gov.pl/).
 *
 * Wykorzystywane endpointy:
 *  - GET /sejm/term{term}/committees                  — lista komisji (z datą rozwiązania)
 *  - GET /sejm/term{term}/committees/{code}/sittings   — posiedzenia danej komisji
 *    (porządek obrad w HTML, `startDateTime` w czasie warszawskim, `video[].playerLink`)
 *
 * Zakres: wszystkie komisje kadencji, posiedzenia z ostatnich COMMITTEE_SITTINGS_MONTHS
 * miesięcy (domyślnie 3) oraz wszystkie zaplanowane. Zapytania o posiedzenia
 * wykonywane są równolegle (maks. 4 naraz) z limitem czasu i ponawianiem.
 *
 * W razie niepowodzenia pobrania listy komisji zwracane są dane przykładowe
 * (isFallback: true). Stenogramy/transkrypcje nie są tu pobierane.
 */

const API_BASE = "https://api.sejm.gov.pl";
const KOMISJE_CONCURRENCY = 4;

export type RawCommittee = {
  code?: string;
  name?: string;
  nameGenitive?: string;
  type?: string;
  scope?: string;
  phone?: string;
  appointmentDate?: string;
  dismissalDate?: string;
};

export type RawSittingVideo = {
  playerLink?: string;
  videoLink?: string;
  unid?: string;
};

export type RawSitting = {
  num?: number;
  code?: string;
  date?: string;
  startDateTime?: string;
  endDateTime?: string;
  agenda?: string;
  status?: string;
  room?: string;
  remote?: boolean;
  closed?: boolean;
  comments?: string;
  notes?: string;
  jointWith?: Array<{ code?: string; num?: number }>;
  video?: RawSittingVideo[];
};

export type NormalizedCommittee = {
  code: string;
  name: string;
  nameGenitive?: string;
  type?: string;
  scope?: string;
  phone?: string;
  /** false = komisja rozwiązana (`dismissalDate` w przeszłości). */
  active: boolean;
};

export type NormalizedSitting = {
  committeeCode: string;
  number: number;
  date?: Date;
  agenda?: string;
  remoteUrl?: string;
};

export type KomisjeResult = {
  committees: NormalizedCommittee[];
  sittings: NormalizedSitting[];
  isFallback: boolean;
  errorMessage?: string;
};

export function mapCommittee(c: RawCommittee, now = new Date()): NormalizedCommittee | null {
  const code = cleanText(c.code);
  const name = cleanText(c.name);
  if (!code || !name) return null;
  const dismissed = parseDateOnly(c.dismissalDate);
  return {
    code,
    name,
    nameGenitive: cleanText(c.nameGenitive),
    type: cleanText(c.type),
    scope: cleanText(c.scope),
    phone: cleanText(c.phone),
    active: !dismissed || dismissed.getTime() > now.getTime(),
  };
}

/**
 * Porządek obrad (HTML z `<div class="agenda-indent-N">`) → czysty tekst, jeden punkt
 * w linii; uwagi o zmianie porządku / trybie zwołania i posiedzenie wspólne dopisywane na końcu.
 */
export function cleanAgenda(s: RawSitting): string | undefined {
  const lines: string[] = [];
  const agenda = htmlToText(s.agenda);
  if (agenda) lines.push(agenda);
  const joint = (s.jointWith ?? []).map((j) => j.code).filter(Boolean);
  if (joint.length > 0) lines.push(`Posiedzenie wspólne z: ${joint.join(", ")}.`);
  const remarks = [htmlToText(s.comments), htmlToText(s.notes)].filter(Boolean);
  if (remarks.length > 0) lines.push(`Uwagi: ${remarks.join(" ")}`);
  if (s.status === "PLANNED" && s.remote) lines.push("Posiedzenie zdalne.");
  return lines.length > 0 ? lines.join("\n") : undefined;
}

/** Link do transmisji/nagrania: strona odtwarzacza Sejmu (stabilniejsza niż strumień m3u8). */
export function sittingVideoUrl(s: RawSitting): string | undefined {
  const video = s.video?.find((v) => v.playerLink || v.videoLink);
  return cleanText(video?.playerLink) ?? cleanText(video?.videoLink);
}

export function mapSitting(committeeCode: string, s: RawSitting): NormalizedSitting | null {
  if (typeof s.num !== "number" || !Number.isFinite(s.num)) return null;
  return {
    committeeCode,
    number: s.num,
    date: parseWarsawDateTime(s.startDateTime) ?? parseDateOnly(s.date),
    agenda: cleanAgenda(s),
    remoteUrl: sittingVideoUrl(s),
  };
}

/** Posiedzenia z ostatnich `months` miesięcy oraz wszystkie przyszłe/zaplanowane. */
export function isRecentOrUpcoming(s: NormalizedSitting, now: Date, months: number): boolean {
  if (!s.date) return false;
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  return s.date.getTime() >= cutoff.getTime();
}

export type FetchKomisjeOptions = {
  /**
   * Komisje znane już z bazy (prawdziwe, nie przykładowe). Gdy API odrzuci listę
   * /committees (503, zapora „Request Rejected”), posiedzenia pobieramy dla nich,
   * zamiast wracać do danych przykładowych.
   */
  knownCommittees?: NormalizedCommittee[];
};

export async function fetchKomisje(opts: FetchKomisjeOptions = {}): Promise<KomisjeResult> {
  const now = new Date();
  const months = envInt("COMMITTEE_SITTINGS_MONTHS", 3);
  try {
    const term = await resolveSejmTerm();
    let committees: NormalizedCommittee[];
    let listWarning: string | undefined;
    try {
      // API Sejmu bywa chwilowo przeciążone (HTTP 503) — więcej ponowień z dłuższym odstępem.
      const rawCommittees = await fetchJson<RawCommittee[]>(`${API_BASE}/sejm/term${term}/committees`, {
        timeoutMs: 20_000,
        retries: 4,
        backoffMs: 2_000,
      });
      if (!Array.isArray(rawCommittees)) throw new Error("Nieoczekiwany format listy komisji (oczekiwano tablicy)");
      committees = rawCommittees
        .map((c) => mapCommittee(c, now))
        .filter((c): c is NormalizedCommittee => c !== null);

      if (committees.length === 0) {
        throw new Error("API zwróciło pustą listę komisji — prawdopodobna zmiana kontraktu API");
      }
    } catch (err) {
      if (!opts.knownCommittees?.length) throw err;
      committees = opts.knownCommittees;
      listWarning = `Lista komisji niedostępna (${errorMessage(err)}) — posiedzenia pobrane dla ${committees.length} komisji z bazy`;
    }

    const failed: string[] = [];
    const sittingsPerCommittee = await mapWithConcurrency(committees, KOMISJE_CONCURRENCY, async (c) => {
      try {
        const raw = await fetchJson<RawSitting[]>(
          `${API_BASE}/sejm/term${term}/committees/${encodeURIComponent(c.code)}/sittings`,
          { timeoutMs: 20_000 },
        );
        return (Array.isArray(raw) ? raw : [])
          .map((s) => mapSitting(c.code, s))
          .filter((s): s is NormalizedSitting => s !== null && isRecentOrUpcoming(s, now, months));
      } catch {
        failed.push(c.code);
        return [] as NormalizedSitting[];
      }
    });

    return {
      committees,
      sittings: sittingsPerCommittee.flat(),
      isFallback: false,
      errorMessage:
        [listWarning, failed.length > 0 ? `Nie udało się pobrać posiedzeń komisji: ${failed.join(", ")}` : undefined]
          .filter(Boolean)
          .join(" | ") || undefined,
    };
  } catch (err) {
    const fallback = komisjeFallbackData();
    return {
      ...fallback,
      isFallback: true,
      errorMessage: errorMessage(err),
    };
  }
}

/** Dane przykładowe używane, gdy API Sejmu jest niedostępne. */
export function komisjeFallbackData(): { committees: NormalizedCommittee[]; sittings: NormalizedSitting[] } {
  const now = new Date();
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

  const committees: NormalizedCommittee[] = [
    {
      code: "ESK",
      name: "Komisja do Spraw Energii, Klimatu i Aktywów Państwowych",
      nameGenitive: "Komisji do Spraw Energii, Klimatu i Aktywów Państwowych",
      type: "STANDING",
      scope: "Energetyka, transformacja energetyczna, nadzór właścicielski nad spółkami Skarbu Państwa.",
      phone: "22 694 19 34",
      active: true,
    },
    {
      code: "ZDR",
      name: "Komisja Zdrowia",
      nameGenitive: "Komisji Zdrowia",
      type: "STANDING",
      scope: "Ochrona zdrowia, polityka lekowa, system opieki zdrowotnej.",
      phone: "22 694 18 08",
      active: true,
    },
    {
      code: "CNG",
      name: "Komisja Cyfryzacji, Innowacyjności i Nowoczesnych Technologii",
      nameGenitive: "Komisji Cyfryzacji, Innowacyjności i Nowoczesnych Technologii",
      type: "STANDING",
      scope: "Cyfryzacja administracji, cyberbezpieczeństwo, telekomunikacja.",
      phone: "22 694 19 12",
      active: true,
    },
    {
      code: "GOS",
      name: "Komisja Gospodarki i Rozwoju",
      nameGenitive: "Komisji Gospodarki i Rozwoju",
      type: "STANDING",
      scope: "Handel, przedsiębiorczość, prawo konsumenckie.",
      phone: "22 694 18 65",
      active: true,
    },
  ];

  const sittings: NormalizedSitting[] = [
    {
      committeeCode: "ESK",
      number: 42,
      date: daysAgo(6),
      agenda:
        "Rozpatrzenie rządowego projektu ustawy o zmianie ustawy – Prawo energetyczne (druk nr 612).",
      remoteUrl: "https://www.sejm.gov.pl/Sejm10.nsf/transmisje.xsp",
    },
    {
      committeeCode: "ESK",
      number: 41,
      date: daysAgo(20),
      agenda: "Informacja Ministra Klimatu i Środowiska o stanie sieci przesyłowych.",
    },
    {
      committeeCode: "ZDR",
      number: 38,
      date: daysAgo(3),
      agenda: "Pierwsze czytanie poselskiego projektu ustawy o refundacji leków.",
      remoteUrl: "https://www.sejm.gov.pl/Sejm10.nsf/transmisje.xsp",
    },
    {
      committeeCode: "CNG",
      number: 29,
      date: daysAgo(14),
      agenda: "Rozpatrzenie projektu ustawy o krajowym systemie cyberbezpieczeństwa (NIS2).",
    },
    {
      committeeCode: "GOS",
      number: 22,
      date: daysAgo(31),
      agenda: "Rozpatrzenie ustawy o ochronie niektórych praw konsumentów w handlu internetowym.",
    },
  ];

  return { committees, sittings };
}
