/**
 * Mapowanie surowych odpowiedzi API Sejmu (https://api.sejm.gov.pl/sejm/openapi/)
 * na znormalizowane rekordy zapisywane w bazie. Moduł czysty (bez I/O).
 */
import * as cheerio from "cheerio";
import { collapseWhitespace, htmlToText } from "./text";
import { parseDay, parseWarsawDateTime } from "./time";

export const SEJM_API_BASE = "https://api.sejm.gov.pl";

// --- Surowe typy API (tylko pola, z których korzystamy; wszystkie opcjonalne) ----

export type RawMp = {
  id?: number;
  firstName?: string;
  secondName?: string;
  lastName?: string;
  firstLastName?: string;
  lastFirstName?: string;
  genitiveName?: string;
  club?: string;
  districtNum?: number;
  districtName?: string;
  voivodeship?: string;
  email?: string;
  active?: boolean;
  inactiveCause?: string;
  profession?: string;
  numberOfVotes?: number;
};

export type RawClub = {
  id?: string;
  name?: string;
  email?: string;
  phone?: string;
  fax?: string;
  membersCount?: number;
};

export type RawCommitteeMember = {
  id?: number;
  firstName?: string;
  lastName?: string;
  club?: string;
  function?: string;
  joinDate?: string;
};

export type RawCommittee = {
  code?: string;
  name?: string;
  nameGenitive?: string;
  type?: string;
  phone?: string;
  scope?: string;
  dismissalDate?: string;
  members?: RawCommitteeMember[];
};

export type RawProceeding = {
  number?: number;
  title?: string;
  dates?: string[];
  current?: boolean;
  agenda?: string;
};

export type RawStatement = {
  num?: number;
  name?: string;
  function?: string;
  memberID?: number;
  rapporteur?: boolean;
  secretary?: boolean;
  unspoken?: boolean;
  startDateTime?: string;
  endDateTime?: string;
};

export type RawStatementList = {
  proceedingNum?: number;
  date?: string;
  statements?: RawStatement[];
};

export type RawVideo = {
  unid?: string;
  type?: string;
  title?: string;
  committee?: string;
  subcommittee?: string;
  playerLink?: string;
  videoLink?: string;
  startDateTime?: string;
  endDateTime?: string;
};

export type RawCommitteeSitting = {
  code?: string;
  num?: number;
  date?: string;
  startDateTime?: string;
  endDateTime?: string;
  closed?: boolean;
  remote?: boolean;
  room?: string;
  status?: string;
  agenda?: string;
  video?: RawVideo[];
};

// --- Posłowie, kluby, komisje ------------------------------------------------------

export type MpRecord = {
  sejmId: number;
  firstName: string;
  lastName: string;
  firstLastName: string;
  lastFirstName: string;
  genitiveName: string | null;
  club: string | null;
  districtNum: number | null;
  districtName: string | null;
  voivodeship: string | null;
  email: string | null;
  active: boolean;
  inactiveCause: string | null;
  profession: string | null;
  numberOfVotes: number | null;
  photoUrl: string;
};

export function mapMp(raw: RawMp, term: number): MpRecord | null {
  if (typeof raw.id !== "number" || !raw.lastName || !raw.firstName) return null;
  const firstLastName = raw.firstLastName || `${raw.firstName} ${raw.lastName}`;
  return {
    sejmId: raw.id,
    firstName: raw.firstName,
    lastName: raw.lastName,
    firstLastName,
    lastFirstName: raw.lastFirstName || `${raw.lastName} ${raw.firstName}`,
    genitiveName: raw.genitiveName ?? null,
    club: raw.club || null,
    districtNum: raw.districtNum ?? null,
    districtName: raw.districtName ?? null,
    voivodeship: raw.voivodeship ?? null,
    email: raw.email?.trim() || null,
    active: raw.active !== false,
    inactiveCause: raw.inactiveCause ?? null,
    profession: raw.profession ?? null,
    numberOfVotes: raw.numberOfVotes ?? null,
    photoUrl: `${SEJM_API_BASE}/sejm/term${term}/MP/${raw.id}/photo`,
  };
}

export type ClubRecord = {
  code: string;
  name: string;
  email: string | null;
  phone: string | null;
  fax: string | null;
  membersCount: number | null;
};

export function mapClub(raw: RawClub): ClubRecord | null {
  if (!raw.id || !raw.name) return null;
  return {
    code: raw.id,
    name: raw.name,
    email: raw.email?.trim() || null,
    phone: raw.phone?.trim() || null,
    fax: raw.fax?.trim() || null,
    membersCount: raw.membersCount ?? null,
  };
}

export type CommitteeRecord = {
  code: string;
  name: string;
  nameGenitive: string | null;
  type: string | null;
  phone: string | null;
  scope: string | null;
  active: boolean;
  members: Array<{ sejmId: number; function: string | null; club: string | null; joinDate: Date | null }>;
};

export function mapCommittee(raw: RawCommittee, today: Date = new Date()): CommitteeRecord | null {
  if (!raw.code || !raw.name) return null;
  const dismissal = parseDay(raw.dismissalDate);
  return {
    code: raw.code,
    name: raw.name,
    nameGenitive: raw.nameGenitive ?? null,
    type: raw.type ?? null,
    phone: raw.phone ? collapseWhitespace(raw.phone) : null,
    scope: raw.scope ?? null,
    active: !dismissal || dismissal.getTime() > today.getTime(),
    members: (raw.members ?? [])
      .filter((m): m is RawCommitteeMember & { id: number } => typeof m.id === "number")
      .map((m) => ({
        sejmId: m.id,
        function: m.function?.trim() || null,
        club: m.club ?? null,
        joinDate: parseDay(m.joinDate),
      })),
  };
}

// --- Posiedzenia plenarne i wypowiedzi --------------------------------------------

export type ProceedingRecord = {
  number: number;
  title: string;
  dates: Date[];
  current: boolean;
  agendaText: string | null;
};

/** Posiedzenia planowane mają w API numer 0 — pomijamy je. */
export function mapProceeding(raw: RawProceeding): ProceedingRecord | null {
  if (!raw.number || raw.number <= 0 || !raw.title) return null;
  const dates = (raw.dates ?? []).map(parseDay).filter((d): d is Date => d !== null);
  dates.sort((a, b) => a.getTime() - b.getTime());
  return {
    number: raw.number,
    title: raw.title,
    dates,
    current: raw.current === true,
    agendaText: raw.agenda ? htmlToText(raw.agenda) || null : null,
  };
}

export type StatementMeta = {
  num: number;
  speakerName: string;
  speakerFunction: string | null;
  sejmMemberId: number | null;
  rapporteur: boolean;
  secretary: boolean;
  unspoken: boolean;
  startTime: Date | null;
  endTime: Date | null;
};

export function mapStatementMeta(raw: RawStatement): StatementMeta | null {
  if (typeof raw.num !== "number" || raw.num < 0) return null;
  const startTime = parseWarsawDateTime(raw.startDateTime);
  let endTime = parseWarsawDateTime(raw.endDateTime);
  if (startTime && endTime && endTime.getTime() < startTime.getTime()) endTime = null;
  return {
    num: raw.num,
    speakerName: raw.name?.trim() || (raw.num === 0 ? "Przebieg posiedzenia" : "Nieznany mówca"),
    speakerFunction: raw.function?.trim() || null,
    sejmMemberId: raw.memberID && raw.memberID > 0 ? raw.memberID : null,
    rapporteur: raw.rapporteur === true,
    secretary: raw.secretary === true,
    unspoken: raw.unspoken === true,
    startTime,
    endTime,
  };
}

export function statementHtmlUrl(term: number, sitting: number, day: string, num: number): string {
  return `${SEJM_API_BASE}/sejm/term${term}/proceedings/${sitting}/${day}/transcripts/${num}`;
}

export function dayTranscriptPdfUrl(term: number, sitting: number, day: string): string {
  return `${SEJM_API_BASE}/sejm/term${term}/proceedings/${sitting}/${day}/transcripts/pdf`;
}

/**
 * HTML pojedynczej wypowiedzi (GET …/transcripts/{num}) → punkt porządku
 * dziennego + czysty tekst. Nagłówki (kadencja/posiedzenie, mówca) i link
 * „Przebieg posiedzenia” są pomijane; w przebiegu posiedzenia (num 0) odnośniki
 * do wypowiedzi zamieniane są na znacznik „[wypowiedź: …]”.
 */
export function parsePlenaryStatementHtml(html: string): { agendaItem: string | null; text: string } {
  const $ = cheerio.load(html);
  const root = $("blockquote").length ? $("blockquote").first() : $("body");

  const agendaParts: string[] = [];
  root.find("p.punkt-tytul").each((_, el) => {
    const t = collapseWhitespace($(el).text());
    if (t) agendaParts.push(t);
  });

  root.find("h1, h2, p.punkt-tytul, a.przebieg, script, style").remove();
  root.find("p.mowca-link").each((_, el) => {
    const label = collapseWhitespace($(el).text());
    $(el).replaceWith(`<p>[wypowiedź: ${escapeHtml(label)}]</p>`);
  });

  const text = htmlToText(root.html() ?? "");
  return { agendaItem: agendaParts.length ? agendaParts.join(" | ") : null, text };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// --- Wideo ---------------------------------------------------------------------

/** Transmisja posiedzenia plenarnego danego dnia (type "posiedzenie"). */
export function pickPlenaryVideo(videos: RawVideo[]): RawVideo | null {
  const plenary = videos.filter((v) => v.type === "posiedzenie" && (v.playerLink || v.videoLink));
  return plenary[0] ?? null;
}

/**
 * Link HLS do fragmentu nagrania odpowiadającego wypowiedzi: strumień dnia
 * (`…/playlist.m3u8?start=…&stop=…`, epoch ms) z podmienionym zakresem.
 * Zwraca null, gdy brak czasów lub wypowiedź wykracza poza transmisję.
 */
export function buildSegmentVideoUrl(
  streamUrl: string | null | undefined,
  start: Date | null,
  end: Date | null,
): string | null {
  if (!streamUrl || !start) return null;
  let url: URL;
  try {
    url = new URL(streamUrl);
  } catch {
    return null;
  }
  const streamStart = Number(url.searchParams.get("start"));
  const streamStop = Number(url.searchParams.get("stop"));
  if (!Number.isFinite(streamStart) || streamStart <= 0) return null;
  const s = start.getTime();
  if (s < streamStart || (streamStop > 0 && s > streamStop)) return null;
  url.searchParams.set("start", String(s));
  const e = end?.getTime();
  if (e && e > s) url.searchParams.set("stop", String(streamStop > 0 ? Math.min(e, streamStop) : e));
  return url.toString();
}

// --- Posiedzenia komisji i ich oficjalne zapisy --------------------------------------

export type CommitteeSittingRecord = {
  code: string;
  number: number;
  date: Date | null;
  agenda: string | null;
  startTime: Date | null;
  endTime: Date | null;
  status: string | null;
  closed: boolean;
  room: string | null;
  videoUrl: string | null;
};

export function mapCommitteeSitting(raw: RawCommitteeSitting): CommitteeSittingRecord | null {
  if (!raw.code || typeof raw.num !== "number") return null;
  const video = (raw.video ?? []).find((v) => v.playerLink) ?? null;
  return {
    code: raw.code,
    number: raw.num,
    date: raw.date ? new Date(raw.date) : null,
    // Tak samo jak konektor komisji (src/lib/connectors/komisje.ts) — surowy porządek obrad.
    agenda: raw.agenda ?? null,
    startTime: parseWarsawDateTime(raw.startDateTime),
    endTime: parseWarsawDateTime(raw.endDateTime),
    status: raw.status ?? null,
    closed: raw.closed === true,
    room: raw.room ?? null,
    videoUrl: video?.playerLink ?? null,
  };
}

export function committeeRecordUrls(term: number, code: string, num: number) {
  const base = `${SEJM_API_BASE}/sejm/term${term}/committees/${encodeURIComponent(code)}/sittings/${num}`;
  return { html: `${base}/html`, pdf: `${base}/pdf` };
}

export type SpeakerLabel = {
  speakerName: string;
  speakerFunction: string | null;
  club: string | null;
};

const NAME_TOKEN = /^[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]+(?:-[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]+)*$/;
const MP_WORD = /^(pose[łl]|posłanka)$/i;
const TITLE_WORD =
  /^(Sprawozdawca|Sprawozdawczyni|Przewodniczący|Przewodnicząca|Sekretarz|Minister|Marszałek|Wicemarszałek|Zastępca|Prezes|Dyrektor|Senator|Poseł|Posłanka)$/;

/**
 * Etykieta mówcy z zapisu komisji, np. „Przewodniczący poseł Marek Suski (PiS)”,
 * „Sekretarz stanu w MRiT Michał Jaros”, „Poseł Wojciech Michał Zubowski (RozwojPlus)”.
 * Imię i nazwisko = dwa ostatnie wyrazy pisane wielką literą (trzy — gdy przed
 * nimi stoi „poseł”, czyli poseł z drugim imieniem); reszta to funkcja.
 */
export function parseSpeakerLabel(label: string): SpeakerLabel {
  let s = collapseWhitespace(label).replace(/:$/, "").trim();
  let club: string | null = null;
  const clubMatch = /\s*[(/]([^()/]+)[)/]\s*$/.exec(s);
  if (clubMatch) {
    club = clubMatch[1].trim();
    s = s.slice(0, clubMatch.index).trim();
  }
  const words = s.split(" ");
  const n = words.length;
  if (n < 2 || !NAME_TOKEN.test(words[n - 1]) || !NAME_TOKEN.test(words[n - 2])) {
    return { speakerName: s, speakerFunction: null, club };
  }
  let start = n - 2;
  if (n >= 4 && NAME_TOKEN.test(words[n - 3]) && !TITLE_WORD.test(words[n - 3]) && MP_WORD.test(words[n - 4])) {
    start = n - 3;
  }
  return {
    speakerName: words.slice(start).join(" "),
    speakerFunction: start > 0 ? words.slice(0, start).join(" ") : null,
    club,
  };
}

export type CommitteeUtterance = SpeakerLabel & { num: number; text: string };

export type CommitteeRecordParsed = {
  /** Komisje obradujące (z nagłówka zapisu), np. „Komisja … /nr 135/” */
  committees: string[];
  /** Lista mówców z nagłówka zapisu */
  speakers: string[];
  /** Cały zapis jako czysty tekst */
  text: string;
  /** Zapis podzielony na wypowiedzi; num 0 = wstęp (skład, goście) */
  utterances: CommitteeUtterance[];
};

/**
 * Oficjalny zapis przebiegu posiedzenia komisji (GET …/sittings/{num}/html).
 * Struktura: `<h2>Komisje:</h2><ul>…`, `<h2>Mówcy:</h2><ul>…`, a potem
 * `<section class="transcript">` z akapitami; nowa wypowiedź zaczyna się od
 * `<p><b>Mówca (Klub):</b><br>`.
 */
export function parseCommitteeRecord(html: string): CommitteeRecordParsed {
  const $ = cheerio.load(html);
  const lists: Record<string, string[]> = {};
  $("h2").each((_, h) => {
    const key = collapseWhitespace($(h).text()).replace(/:$/, "").toLowerCase();
    const items: string[] = [];
    $(h)
      .nextAll("ul")
      .first()
      .find("li")
      .each((__, li) => {
        const t = collapseWhitespace($(li).text());
        if (t) items.push(t);
      });
    lists[key] = items;
  });

  const section = $("section.transcript").first();
  const container = section.length ? section : $("body");
  const utterances: CommitteeUtterance[] = [];
  let current: CommitteeUtterance = {
    num: 0,
    speakerName: "Wstęp do zapisu",
    speakerFunction: null,
    club: null,
    text: "",
  };
  const pushCurrent = () => {
    const text = current.text.trim();
    if (text) utterances.push({ ...current, text });
  };

  container.children("p").each((_, p) => {
    const $p = $(p);
    const first = $p.contents().filter((__, n) => !(n.type === "text" && !collapseWhitespace($(n).text()))).first();
    const isSpeaker =
      first.length > 0 &&
      first.is("b") &&
      /:\s*$/.test(first.text()) &&
      (first.next().is("br") || collapseWhitespace($p.text()) === collapseWhitespace(first.text()));
    if (isSpeaker) {
      pushCurrent();
      const label = parseSpeakerLabel(first.text());
      first.remove();
      current = { num: 0, ...label, text: "" };
    }
    const t = htmlToText($.html($p) ?? "");
    if (t) current.text += (current.text ? "\n\n" : "") + t;
  });
  pushCurrent();

  // Numeracja ciągła: wstęp = 0 (jeśli jest), kolejne wypowiedzi 1..n.
  const hasIntro = utterances[0]?.speakerName === "Wstęp do zapisu";
  utterances.forEach((u, i) => (u.num = hasIntro ? i : i + 1));

  const text = utterances
    .map((u) => (u.num === 0 && hasIntro ? u.text : `${[u.speakerFunction, u.speakerName].filter(Boolean).join(" ")}${u.club ? ` (${u.club})` : ""}:\n${u.text}`))
    .join("\n\n");

  return {
    committees: lists["komisje"] ?? [],
    speakers: lists["mówcy"] ?? [],
    text,
    utterances,
  };
}

// --- Dopasowanie mówców do posłów ------------------------------------------------

/** Klucz porównania nazwisk (bez ogonków i wielkości liter). */
export function nameKey(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[łŁ]/g, "l")
    .toLowerCase()
    .replace(/[^a-z0-9 -]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type MpLookupEntry = { id: string; firstName: string; lastName: string; club: string | null };

/**
 * Indeks posłów po imieniu i nazwisku. Dopasowuje „Marek Suski”, także z drugim
 * imieniem („Wojciech Michał Zubowski” → „Wojciech Zubowski”). Gdy nazwisko jest
 * niejednoznaczne, rozstrzyga klub; w razie dalszej niejednoznaczności — brak dopasowania.
 */
export function buildMpMatcher(mps: MpLookupEntry[]) {
  const byKey = new Map<string, MpLookupEntry[]>();
  for (const mp of mps) {
    const key = nameKey(`${mp.firstName} ${mp.lastName}`);
    byKey.set(key, [...(byKey.get(key) ?? []), mp]);
  }
  return (name: string, club?: string | null): MpLookupEntry | null => {
    const words = nameKey(name).split(" ").filter(Boolean);
    if (words.length < 2) return null;
    const candidates = [words.join(" "), `${words[0]} ${words[words.length - 1]}`];
    for (const key of candidates) {
      const found = byKey.get(key);
      if (!found?.length) continue;
      if (found.length === 1) return found[0];
      const byClub = club ? found.filter((m) => m.club && nameKey(m.club) === nameKey(club)) : [];
      if (byClub.length === 1) return byClub[0];
      return null;
    }
    return null;
  };
}
