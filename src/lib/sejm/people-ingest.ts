/**
 * Szybki import „ludzi” Sejmu (ekspert S): pełna lista posłów kadencji (także
 * z wygasłymi mandatami), kluby i koła oraz komisje z pełnymi składami
 * (funkcje: przewodniczący, zastępcy, członkowie) i telefonami sekretariatów.
 *
 *   ingestSejmPeople()                       // ~3 zapytania, kilka sekund
 *
 * Działa niezależnie od stenogramów i importu legislacyjnego (własna blokada
 * doradcza), więc harmonogram uruchamia go jako PIERWSZY krok, a aplikacja
 * także przy starcie, gdy tabela posłów jest pusta (`src/instrumentation.ts`).
 *
 * Ścieżka podstawowa: GET /clubs, /MP, /committees (listy z kompletem danych,
 * komisje razem ze składami). Gdy API odrzuci listę (503, zapora „Request
 * Rejected”), import przechodzi na pobieranie rekord po rekordzie:
 * /MP/{id} (kolejne numery legitymacji), /committees/{code}, /clubs/{code} —
 * wolniej (kilkaset zapytań, ok. minuty), ale z kompletem danych.
 *
 * Przebieg zapisywany jest w IngestionLog (source SEJM, connector "sejm-people");
 * `itemsFound` = liczba posłów kadencji w API (porównywana na stronie Stan danych).
 */
import { prisma } from "../db";
import { withAdvisoryLock } from "../ingest-lock";
import { createSejmClient, mapLimit, type SejmClient } from "./api";
import { mapClub, mapCommittee, mapMp, type RawClub, type RawCommittee, type RawMp } from "./mappers";

export const SEJM_PEOPLE_CONNECTOR = "sejm-people";
/** Osobna blokada — import ludzi nie czeka na stenogramy ani na import legislacyjny. */
export const SEJM_PEOPLE_LOCK_KEY = 727_274_003;
export const PEOPLE_TERM = 10;

/** Import ludzi ponawiany najwyżej raz na tyle godzin (składy zmieniają się rzadko). */
export const PEOPLE_REFRESH_HOURS = 20;
/** Po nieudanym imporcie — ponowienie najwcześniej po tylu minutach. */
export const PEOPLE_RETRY_AFTER_ERROR_MINUTES = 30;

/**
 * Kody komisji 10. kadencji — tylko jako zapas, gdy API odrzuca listę /committees
 * (każda komisja i tak jest pobierana z API, nieistniejący kod daje 404 i jest pomijany).
 */
export const KNOWN_COMMITTEE_CODES_TERM10 = [
  "ASW", "CNT", "DER", "DIM", "ENM", "EPS", "ESK", "FPB", "GMZ", "GOR", "INF", "KFS", "KOP", "KSP",
  "KSS", "LPG", "MNE", "NKK", "NON", "NOZ", "NPC", "NSP", "NZC", "OBN", "ODK", "OSZ", "PET", "PSN",
  "PSR", "RRW", "RSP", "SKGK", "SKPC", "SKPG", "SPC", "STR", "SUE", "SZA", "UST", "ZDR",
];

/** W 10. kadencji legitymacje mają numery 1…~500; tyle kolejnych 404 kończy przeszukiwanie. */
const MP_PROBE_MIN_MAX_ID = 460;
const MP_PROBE_STOP_AFTER_MISSES = 25;

export type SejmPeopleOptions = {
  term?: number;
  client?: SejmClient;
  now?: Date;
  /** Bez blokady doradczej (np. w testach albo gdy wywołujący ją trzyma). */
  skipLock?: boolean;
  concurrency?: number;
  log?: (message: string) => void;
};

export type SejmPeopleSummary = {
  status: "ran" | "busy";
  /** "list" — listy z API; "per-record" — tryb zapasowy (API odrzuciło którąś listę). */
  mode: "list" | "per-record";
  /** Liczba posłów kadencji w API (z listy albo znalezionych rekord po rekordzie). */
  mpsApi: number;
  mps: number;
  mpsActive: number;
  mpsChanged: number;
  clubs: number;
  committees: number;
  committeesWithoutMembers: string[];
  committeeMembers: number;
  /** Członkowie komisji, których posła nie udało się znaleźć w API (powinno być 0). */
  committeeMembersUnmatched: number;
  fallbackCommitteesRemoved: number;
  requests: number;
  errors: string[];
  durationMs: number;
};

function emptySummary(): SejmPeopleSummary {
  return {
    status: "ran",
    mode: "list",
    mpsApi: 0,
    mps: 0,
    mpsActive: 0,
    mpsChanged: 0,
    clubs: 0,
    committees: 0,
    committeesWithoutMembers: [],
    committeeMembers: 0,
    committeeMembersUnmatched: 0,
    fallbackCommitteesRemoved: 0,
    requests: 0,
    errors: [],
    durationMs: 0,
  };
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Czy rekord w bazie ma już te same wartości pól (daty porównywane po czasie)? */
export function sameFields(prev: object, next: object): boolean {
  const p = prev as Record<string, unknown>;
  return Object.entries(next).every(([k, v]) => {
    const a = p[k];
    if (a instanceof Date || v instanceof Date) {
      return (a instanceof Date ? a.getTime() : a ?? null) === (v instanceof Date ? v.getTime() : v ?? null);
    }
    return (a ?? null) === (v ?? null);
  });
}

// --- Reguły (czyste, testowane jednostkowo) ----------------------------------------

export type PeopleImportState = {
  mpCount: number;
  lastSuccessAt: Date | null;
  lastRunAt: Date | null;
  lastRunOk: boolean;
};

/** Czy harmonogram powinien teraz uruchomić import ludzi? */
export function isPeopleImportDue(state: PeopleImportState, now: Date): boolean {
  if (state.mpCount === 0) {
    // Pusta tabela: od razu, chyba że przed chwilą się nie udało (nie młócimy API co minutę).
    if (!state.lastRunAt || state.lastRunOk) return true;
    return now.getTime() - state.lastRunAt.getTime() >= PEOPLE_RETRY_AFTER_ERROR_MINUTES * 60_000;
  }
  if (!state.lastSuccessAt) return true;
  return now.getTime() - state.lastSuccessAt.getTime() >= PEOPLE_REFRESH_HOURS * 3_600_000;
}

/**
 * Numery legitymacji do sprawdzenia w trybie zapasowym — kolejne paczki, aż
 * minie oczekiwany zakres i `MP_PROBE_STOP_AFTER_MISSES` kolejnych braków.
 */
export function shouldStopProbing(nextId: number, lastFoundId: number, knownMaxId: number): boolean {
  const expectedMax = Math.max(MP_PROBE_MIN_MAX_ID, knownMaxId);
  return nextId > expectedMax && nextId - lastFoundId > MP_PROBE_STOP_AFTER_MISSES;
}

// --- Pobieranie (lista albo rekord po rekordzie) ------------------------------------

/** Składy klubów (/clubs/{code}) — w trybie zapasowym dają od razu imiona, nazwiska i kluby posłów. */
type RawClubDetail = RawClub & { members?: Array<{ id?: number; firstName?: string; lastName?: string }> };

async function fetchList<T>(client: SejmClient, path: string, label: string, summary: SejmPeopleSummary): Promise<T[] | null> {
  try {
    const list = await client.getJson<T[]>(path);
    if (Array.isArray(list) && list.length > 0) return list;
    throw new Error("pusta lista");
  } catch (err) {
    summary.mode = "per-record";
    summary.errors.push(`${label} (${path}): ${errMessage(err)} — pobieram rekord po rekordzie`);
    return null;
  }
}

/** Tryb zapasowy: kolejne numery legitymacji /MP/{id}, aż skończy się zakres kadencji. */
async function enumerateMps(client: SejmClient, knownIds: number[], summary: SejmPeopleSummary, concurrency: number): Promise<RawMp[]> {
  const found = new Map<number, RawMp>();
  const knownMax = knownIds.length ? Math.max(...knownIds) : 0;
  let lastFound = 0;
  let next = 1;
  const BATCH = 20;
  let failures = 0;
  while (!shouldStopProbing(next, lastFound, knownMax) && next < 5000) {
    const ids = Array.from({ length: BATCH }, (_, i) => next + i);
    next += BATCH;
    const rows = await mapLimit(ids, concurrency, async (id) => {
      try {
        return await client.getJson<RawMp>(`/MP/${id}`);
      } catch (err) {
        failures++;
        if (failures <= 5) summary.errors.push(`Poseł ${id}: ${errMessage(err)}`);
        return null;
      }
    });
    rows.forEach((row, i) => {
      if (row && typeof row.id === "number") {
        found.set(row.id, row);
        lastFound = Math.max(lastFound, ids[i]);
      }
    });
    if (failures > 50) {
      summary.errors.push(`Przerwano pobieranie posłów po ${failures} błędach`);
      break;
    }
  }
  return [...found.values()];
}

async function fetchCommittees(client: SejmClient, term: number, summary: SejmPeopleSummary, concurrency: number): Promise<RawCommittee[]> {
  const list = await fetchList<RawCommittee>(client, "/committees", "Lista komisji", summary);
  // Lista bez składów (zmiana kontraktu API) albo brak listy → szczegóły każdej komisji.
  const codes = list
    ? list.filter((c) => c.code && !Array.isArray(c.members)).map((c) => c.code!)
    : await fallbackCommitteeCodes(term);
  if (codes.length === 0) return list ?? [];

  const details = await mapLimit(codes, concurrency, async (code) => {
    try {
      return await client.getJson<RawCommittee>(`/committees/${encodeURIComponent(code)}`);
    } catch (err) {
      summary.errors.push(`Komisja ${code}: ${errMessage(err)}`);
      return null;
    }
  });
  const byCode = new Map((list ?? []).map((c) => [c.code, c]));
  for (const d of details) if (d?.code) byCode.set(d.code, { ...byCode.get(d.code), ...d });
  return [...byCode.values()];
}

async function fallbackCommitteeCodes(term: number): Promise<string[]> {
  const inDb = await prisma.committee.findMany({ where: { isFallback: false }, select: { code: true } });
  const codes = new Set(inDb.map((c) => c.code).filter((c) => /^[A-Z]{3,4}$/.test(c)));
  if (term === 10) for (const c of KNOWN_COMMITTEE_CODES_TERM10) codes.add(c);
  return [...codes].sort();
}

async function fetchClubDetails(client: SejmClient, codes: string[], summary: SejmPeopleSummary, concurrency: number) {
  const rows = await mapLimit(codes, concurrency, async (code) => {
    try {
      return await client.getJson<RawClubDetail>(`/clubs/${encodeURIComponent(code)}`);
    } catch (err) {
      summary.errors.push(`Klub ${code}: ${errMessage(err)}`);
      return null;
    }
  });
  return rows.filter((r): r is RawClubDetail => r !== null);
}

/** Szkielety posłów (bez e-maila i okręgu) ze składów klubów i komisji — do szybkiego zapełnienia katalogu. */
export function skeletonMps(clubs: RawClubDetail[], committees: RawCommittee[]): RawMp[] {
  const out = new Map<number, RawMp>();
  for (const club of clubs) {
    for (const m of club.members ?? []) {
      if (typeof m.id === "number" && m.firstName && m.lastName) {
        out.set(m.id, { id: m.id, firstName: m.firstName, lastName: m.lastName, club: club.id, active: true });
      }
    }
  }
  for (const c of committees) {
    for (const m of c.members ?? []) {
      if (typeof m.id === "number" && m.firstName && m.lastName && !out.has(m.id)) {
        out.set(m.id, { id: m.id, firstName: m.firstName, lastName: m.lastName, club: m.club, active: true });
      }
    }
  }
  return [...out.values()];
}

// --- Zapis -------------------------------------------------------------------------

async function run(options: SejmPeopleOptions): Promise<SejmPeopleSummary> {
  const started = Date.now();
  const now = options.now ?? new Date();
  const term = options.term ?? PEOPLE_TERM;
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, 4));
  const client = options.client ?? createSejmClient({ term });
  const log = options.log ?? (() => undefined);
  const summary = emptySummary();
  let fatal: string | null = null;

  try {
    const existingMps = await prisma.mp.findMany({ where: { term } });
    const existingBySejmId = new Map(existingMps.map((m) => [m.sejmId, m]));
    const mpIdBySejmId = new Map<number, string>(existingMps.map((m) => [m.sejmId, m.id]));

    // Ścieżka podstawowa: trzy listy (komisje razem ze składami).
    log("Posłowie, komisje i kluby…");
    const [mpList, rawCommittees, clubList] = await Promise.all([
      fetchList<RawMp>(client, "/MP", "Lista posłów", summary),
      fetchCommittees(client, term, summary, concurrency),
      fetchList<RawClub>(client, "/clubs", "Lista klubów", summary),
    ]);
    let rawMps: RawMp[] = mpList ?? [];
    let rawClubs: RawClub[] = clubList ?? [];

    if (!mpList || !clubList) {
      // Tryb zapasowy, etap A (kilkanaście zapytań): składy klubów dają od razu imiona,
      // nazwiska i kluby wszystkich urzędujących posłów — /ludzie nie czeka na etap B.
      const codes = clubList
        ? clubList.map((c) => c.id)
        : [...existingMps.map((m) => m.club), ...rawCommittees.flatMap((c) => (c.members ?? []).map((m) => m.club))];
      const details = await fetchClubDetails(client, [...new Set(codes)].filter((c): c is string => Boolean(c)), summary, concurrency);
      if (!clubList) rawClubs = details;
      if (!mpList) {
        const skeletons = skeletonMps(details, rawCommittees)
          .filter((m) => !mpIdBySejmId.has(m.id!))
          .map((m) => mapMp(m, term))
          .filter((m): m is NonNullable<typeof m> => m !== null);
        if (skeletons.length > 0) {
          await prisma.mp.createMany({ data: skeletons.map((m) => ({ term, ...m })), skipDuplicates: true });
          const created = await prisma.mp.findMany({
            where: { term, sejmId: { in: skeletons.map((m) => m.sejmId) } },
            select: { id: true, sejmId: true },
          });
          for (const m of created) mpIdBySejmId.set(m.sejmId, m.id);
          log(`Tryb zapasowy: ${created.length} posłów ze składów klubów (pełne dane w drugim etapie)…`);
        }
      }
    }

    for (const club of rawClubs.map(mapClub)) {
      if (!club) continue;
      await prisma.club.upsert({
        where: { term_code: { term, code: club.code } },
        create: { term, ...club },
        update: { ...club },
      });
      summary.clubs++;
    }

    // Zapisujemy tylko rekordy, które się zmieniły (~500 upsertów przy każdym imporcie byłoby zbędnie wolne).
    const writeMps = async (list: RawMp[]) => {
      const records = list.map((m) => mapMp(m, term)).filter((m): m is NonNullable<typeof m> => m !== null);
      // Nowi posłowie (np. świeża baza) — jednym zapytaniem zamiast ~500 upsertów.
      const fresh = records.filter((m) => !mpIdBySejmId.has(m.sejmId));
      if (fresh.length > 0) {
        await prisma.mp.createMany({ data: fresh.map((m) => ({ term, ...m })), skipDuplicates: true });
        const created = await prisma.mp.findMany({
          where: { term, sejmId: { in: fresh.map((m) => m.sejmId) } },
          select: { id: true, sejmId: true },
        });
        for (const m of created) mpIdBySejmId.set(m.sejmId, m.id);
        summary.mpsChanged += fresh.length;
      }
      const freshIds = new Set(fresh.map((m) => m.sejmId));
      for (const mp of records) {
        summary.mps++;
        if (mp.active) summary.mpsActive++;
        if (freshIds.has(mp.sejmId)) continue;
        const prev = existingBySejmId.get(mp.sejmId);
        if (prev && sameFields(prev, mp)) continue;
        const saved = await prisma.mp.upsert({
          where: { term_sejmId: { term, sejmId: mp.sejmId } },
          create: { term, ...mp },
          update: { ...mp },
          select: { id: true },
        });
        summary.mpsChanged++;
        mpIdBySejmId.set(mp.sejmId, saved.id);
      }
    };

    if (mpList) {
      // Posłowie wymienieni w składach komisji, a nieobecni na liście — dociągamy pojedynczo.
      const listedIds = new Set(rawMps.map((m) => m.id));
      const missingIds = [
        ...new Set(rawCommittees.flatMap((c) => (c.members ?? []).map((m) => m.id)).filter((id): id is number => typeof id === "number")),
      ].filter((id) => !listedIds.has(id));
      if (missingIds.length > 0 && missingIds.length <= 100) {
        const extra = await mapLimit(missingIds, concurrency, (id) => client.getJson<RawMp>(`/MP/${id}`).catch(() => null));
        for (const m of extra) if (m) rawMps.push(m);
      }
      await writeMps(rawMps);
    }

    const realCodes: string[] = [];
    for (const committee of rawCommittees.map((c) => mapCommittee(c, now))) {
      if (!committee) continue;
      const { members, ...fields } = committee;
      realCodes.push(fields.code);
      const saved = await prisma.committee.upsert({
        where: { code: fields.code },
        create: { ...fields },
        // API Sejmu jest źródłem prawdy — także gdy komisję założyły wcześniej dane przykładowe.
        update: { ...fields, isFallback: false },
        select: { id: true },
      });
      summary.committees++;
      if (members.length === 0 && fields.active) summary.committeesWithoutMembers.push(fields.code);

      const currentMembers = await prisma.committeeMember.findMany({
        where: { committeeId: saved.id },
        select: { mpId: true, function: true, club: true, joinDate: true },
      });
      const currentByMp = new Map(currentMembers.map((m) => [m.mpId, m]));
      const keepMpIds: string[] = [];
      for (const m of members) {
        const mpId = mpIdBySejmId.get(m.sejmId);
        if (!mpId) {
          summary.committeeMembersUnmatched++;
          continue;
        }
        keepMpIds.push(mpId);
        summary.committeeMembers++;
        const prev = currentByMp.get(mpId);
        if (prev && sameFields(prev, { function: m.function, club: m.club, joinDate: m.joinDate })) continue;
        await prisma.committeeMember.upsert({
          where: { committeeId_mpId: { committeeId: saved.id, mpId } },
          create: { committeeId: saved.id, mpId, function: m.function, club: m.club, joinDate: m.joinDate },
          update: { function: m.function, club: m.club, joinDate: m.joinDate },
        });
      }
      // Skład bieżący — usuwamy osoby, których API już nie wymienia (tylko gdy API podało skład).
      if (members.length > 0) {
        await prisma.committeeMember.deleteMany({ where: { committeeId: saved.id, mpId: { notIn: keepMpIds } } });
      }
    }

    if (!mpList) {
      // Tryb zapasowy, etap B: pełne rekordy (e-mail, okręg, wygasłe mandaty) — rekord po rekordzie.
      log("Tryb zapasowy: pełne dane posłów (/MP/{id})…");
      rawMps = await enumerateMps(client, [...mpIdBySejmId.keys()], summary, concurrency);
      await writeMps(rawMps);
    }
    summary.mpsApi = rawMps.length;

    // Prawdziwe komisje są w bazie → sprzątamy dane przykładowe (konektor komisji zapisuje je,
    // gdy API odrzuci listę komisji przy pierwszym imporcie na pustej bazie).
    if (realCodes.length > 0) {
      await prisma.committeeSitting.deleteMany({ where: { isFallback: true } });
      const removed = await prisma.committee.deleteMany({ where: { isFallback: true, code: { notIn: realCodes } } });
      summary.fallbackCommitteesRemoved = removed.count;
    }
    if (summary.committeeMembersUnmatched > 0) {
      summary.errors.push(`${summary.committeeMembersUnmatched} członków komisji bez rekordu posła w API`);
    }
    if (summary.mps === 0) fatal = "API Sejmu nie zwróciło żadnego posła";
  } catch (err) {
    fatal = errMessage(err);
  }

  summary.requests = client.requestCount;
  summary.durationMs = Date.now() - started;
  if (fatal) summary.errors.unshift(`Import przerwany: ${fatal}`);

  await prisma.ingestionLog.create({
    data: {
      source: "SEJM",
      connector: SEJM_PEOPLE_CONNECTOR,
      startedAt: new Date(started),
      finishedAt: new Date(),
      status: fatal ? "error" : "success",
      mode: summary.mode,
      itemsFound: summary.mpsApi,
      itemsNew: summary.mpsChanged,
      itemsUpdated: summary.committeeMembers,
      errorMessage: summary.errors.length
        ? `${summary.errors.length} komunikatów: ${summary.errors.slice(0, 15).join(" | ")}`.slice(0, 4000)
        : null,
    },
  });
  log(
    `Posłowie: ${summary.mps} (aktywni ${summary.mpsActive}), kluby: ${summary.clubs}, komisje: ${summary.committees}, ` +
      `członkostwa: ${summary.committeeMembers}, zapytań: ${summary.requests}, ${Math.round(summary.durationMs / 100) / 10} s`,
  );
  return summary;
}

/** Import posłów, klubów i składów komisji (z blokadą doradczą; równoległe wywołanie → status "busy"). */
export async function ingestSejmPeople(options: SejmPeopleOptions = {}): Promise<SejmPeopleSummary> {
  if (options.skipLock) return run(options);
  const locked = await withAdvisoryLock(SEJM_PEOPLE_LOCK_KEY, () => run(options));
  if (locked.status === "busy") return { ...emptySummary(), status: "busy" };
  return locked.result;
}

/** Stan do decyzji „czy importować teraz” (harmonogram, start aplikacji). */
export async function loadPeopleImportState(term = PEOPLE_TERM): Promise<PeopleImportState> {
  const [mpCount, lastSuccess, lastRun] = await Promise.all([
    prisma.mp.count({ where: { term } }),
    prisma.ingestionLog.findFirst({
      where: { source: "SEJM", connector: SEJM_PEOPLE_CONNECTOR, status: "success" },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true },
    }),
    prisma.ingestionLog.findFirst({
      where: { source: "SEJM", connector: SEJM_PEOPLE_CONNECTOR },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true, status: true },
    }),
  ]);
  return {
    mpCount,
    lastSuccessAt: lastSuccess?.startedAt ?? null,
    lastRunAt: lastRun?.startedAt ?? null,
    lastRunOk: lastRun?.status === "success",
  };
}

/** Uruchamia import ludzi tylko, gdy jest potrzebny (pusta tabela albo dane starsze niż ~doba). */
export async function ingestSejmPeopleIfDue(options: SejmPeopleOptions = {}): Promise<SejmPeopleSummary | null> {
  const state = await loadPeopleImportState(options.term);
  if (!isPeopleImportDue(state, options.now ?? new Date())) return null;
  return ingestSejmPeople(options);
}
