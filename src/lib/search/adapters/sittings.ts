/**
 * Adaptery posiedzeń komisji sejmowych:
 *  - `sitting` — porządek obrad (dane publiczne, widoczne dla każdego zalogowanego, jak w DAL),
 *  - `sitting-transcript` — transkrypcja (materiał roboczy agencji → tylko zespół).
 *
 * Posiedzenia nie mają przypisanych dziedzin, więc klasyfikujemy je słowami
 * kluczowymi dziedzin z bazy (DomainKeyword) — tak jak import klasyfikuje pozycje.
 * Dzięki temu filtr dziedziny i briefy obejmują też komisje.
 */
import type { PrismaClient } from "../../../generated/prisma/client";
import { cleanText, foldWord } from "../text";
import type { IndexableDocument } from "../types";
import type { SearchAdapter } from "./types";

export const SITTING_KIND = "sitting";
export const TRANSCRIPT_KIND = "sitting-transcript";

export type DomainKeywords = { domainId: string; terms: string[] }[];

export async function loadDomainKeywords(db: PrismaClient): Promise<DomainKeywords> {
  const domains = await db.domain.findMany({
    where: { active: true },
    select: { id: true, keywords: { select: { term: true } } },
  });
  return domains.map((d) => ({
    domainId: d.id,
    terms: d.keywords.map((k) => foldWord(k.term)).filter((t) => t.length >= 3),
  }));
}

/** Dziedziny, których słowo kluczowe (prefiks/rdzeń) występuje w tekście. */
export function classifyDomains(text: string, keywords: DomainKeywords): string[] {
  const folded = foldWord(text);
  return keywords
    .filter((d) => d.terms.some((t) => folded.includes(t)))
    .map((d) => d.domainId)
    .sort();
}

type SittingRow = {
  id: string;
  number: number;
  date: Date | null;
  agenda: string | null;
  transcript?: string | null;
  remoteUrl: string | null;
  committee: { code: string; name: string };
};

function sittingTitle(s: SittingRow): string {
  const date = s.date ? ` (${s.date.toISOString().slice(0, 10)})` : "";
  return `${s.committee.name} — posiedzenie nr ${s.number}${date}`;
}

function sittingUrl(s: SittingRow): string {
  return `/komisje/${encodeURIComponent(s.committee.code)}#posiedzenie-${s.number}`;
}

export function sittingToDocument(s: SittingRow, keywords: DomainKeywords): IndexableDocument {
  const agenda = cleanText(s.agenda);
  return {
    kind: SITTING_KIND,
    refId: s.id,
    docType: "posiedzenie",
    source: "KOMISJE",
    title: sittingTitle(s),
    text: agenda ? `Porządek obrad:\n${agenda}` : "",
    url: sittingUrl(s),
    date: s.date,
    domainIds: classifyDomains(`${s.committee.name}\n${agenda}`, keywords),
    visibility: "public",
    meta: { committeeCode: s.committee.code, number: s.number, externalUrl: s.remoteUrl },
  };
}

export function transcriptToDocument(s: SittingRow, keywords: DomainKeywords): IndexableDocument {
  const transcript = cleanText(s.transcript);
  const agenda = cleanText(s.agenda);
  return {
    kind: TRANSCRIPT_KIND,
    refId: s.id,
    docType: "transkrypcja",
    source: "KOMISJE",
    title: `Transkrypcja: ${sittingTitle(s)}`,
    text: transcript,
    url: sittingUrl(s),
    date: s.date,
    domainIds: classifyDomains(`${s.committee.name}\n${agenda}\n${transcript.slice(0, 20_000)}`, keywords),
    visibility: "staff",
    meta: { committeeCode: s.committee.code, number: s.number, externalUrl: s.remoteUrl },
  };
}

/** Słowa kluczowe ładowane raz na przebieg indeksowania (pierwsza strona). */
function keywordCache() {
  let cached: DomainKeywords | null = null;
  return async (db: PrismaClient, firstPage: boolean) => {
    if (!cached || firstPage) cached = await loadDomainKeywords(db);
    return cached;
  };
}

const sittingKeywords = keywordCache();
const transcriptKeywords = keywordCache();

export const sittingsAdapter: SearchAdapter = {
  kind: SITTING_KIND,
  async loadPage({ db, afterId, take }) {
    const keywords = await sittingKeywords(db, !afterId);
    const rows = await db.committeeSitting.findMany({
      where: afterId ? { id: { gt: afterId } } : undefined,
      orderBy: { id: "asc" },
      take,
      select: {
        id: true,
        number: true,
        date: true,
        agenda: true,
        remoteUrl: true,
        committee: { select: { code: true, name: true } },
      },
    });
    return { docs: rows.map((r) => sittingToDocument(r, keywords)), lastId: rows.at(-1)?.id };
  },
};

export const transcriptsAdapter: SearchAdapter = {
  kind: TRANSCRIPT_KIND,
  async loadPage({ db, afterId, take }) {
    const keywords = await transcriptKeywords(db, !afterId);
    const rows = await db.committeeSitting.findMany({
      where: {
        AND: [afterId ? { id: { gt: afterId } } : {}, { transcript: { not: null } }, { NOT: { transcript: "" } }],
      },
      orderBy: { id: "asc" },
      take,
      select: {
        id: true,
        number: true,
        date: true,
        agenda: true,
        transcript: true,
        remoteUrl: true,
        committee: { select: { code: true, name: true } },
      },
    });
    return { docs: rows.map((r) => transcriptToDocument(r, keywords)), lastId: rows.at(-1)?.id };
  },
};
