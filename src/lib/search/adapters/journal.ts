/**
 * Adaptery dziennika agencji: wpisy (`journal`), interesariusze spoza Sejmu
 * (`stakeholder`) i procesy śledzone ręcznie (`process`).
 *
 * Widoczność wg src/lib/journal/scope.ts → `searchVisibility`:
 * AGENCY → `staff`; SHARED z klientami → `client` (+clientIds); SHARED bez
 * klientów → `domain`. Notatki wewnętrzne interesariuszy trafiają do indeksu
 * tylko gdy rekord jest `staff` (klient nigdy nie zobaczy ich w snippetach).
 */
import type { Prisma, PrismaClient } from "../../../generated/prisma/client";
import {
  JOURNAL_TYPE_LABEL,
  MILESTONE_STATUS_LABEL,
  PROCESS_STATUS_LABEL,
  STAKEHOLDER_TYPE_LABEL,
} from "../../journal/labels";
import { searchVisibility } from "../../journal/scope";
import { cleanText } from "../text";
import type { IndexableDocument } from "../types";
import type { SearchAdapter } from "./types";

export const JOURNAL_KIND = "journal";
export const STAKEHOLDER_KIND = "stakeholder";
export const PROCESS_KIND = "process";

/** Źródło w indeksie (filtr „źródło” w /szukaj). */
export const JOURNAL_SOURCE = "DZIENNIK";

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
const idsOf = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

// ─── Wpisy ──────────────────────────────────────────────────────────────────

const journalSelect = {
  id: true,
  type: true,
  title: true,
  body: true,
  occurredAt: true,
  place: true,
  links: true,
  tags: true,
  visibility: true,
  domains: { select: { id: true } },
  clients: { select: { id: true } },
  mps: { select: { firstLastName: true, club: true } },
  stakeholders: { select: { name: true, organization: true } },
  attachments: { select: { id: true } },
} satisfies Prisma.JournalEntrySelect;

export type JournalRow = {
  id: string;
  type: keyof typeof JOURNAL_TYPE_LABEL;
  title: string;
  body: string | null;
  occurredAt: Date;
  place: string | null;
  links: string[];
  tags: string[];
  visibility: "AGENCY" | "SHARED";
  domains: { id: string }[];
  clients: { id: string }[];
  mps: { firstLastName: string; club: string | null }[];
  stakeholders: { name: string; organization: string | null }[];
  attachments: { id: string }[];
};

export function journalToDocument(e: JournalRow): IndexableDocument {
  const domainIds = idsOf(e.domains);
  const vis = searchVisibility({ visibility: e.visibility, clientIds: idsOf(e.clients), domainIds });
  const people = [
    ...e.mps.map((m) => `${m.firstLastName}${m.club ? ` (${m.club})` : ""}`),
    ...e.stakeholders.map((s) => `${s.name}${s.organization ? ` (${s.organization})` : ""}`),
  ];
  const lines = [cleanText(e.body)];
  if (e.place) lines.push(`Miejsce: ${e.place}`);
  if (people.length) lines.push(`Uczestnicy: ${people.join(", ")}`);
  return {
    kind: JOURNAL_KIND,
    refId: e.id,
    docType: "wpis",
    source: JOURNAL_SOURCE,
    title: cleanText(e.title) || "(bez tytułu)",
    text: lines.filter(Boolean).join("\n"),
    keywords: [JOURNAL_TYPE_LABEL[e.type], ...e.tags].join(" "),
    url: `/dziennik/${e.id}`,
    date: e.occurredAt,
    domainIds,
    visibility: vis.visibility,
    clientIds: vis.clientIds,
    meta: {
      entryType: e.type,
      tags: e.tags,
      place: e.place,
      photos: e.attachments.length,
      externalUrl: e.links[0] ?? null,
    },
  };
}

export async function loadJournalDocument(db: PrismaClient, id: string): Promise<IndexableDocument | null> {
  const row = await db.journalEntry.findUnique({ where: { id }, select: journalSelect });
  return row ? journalToDocument(row) : null;
}

export const journalAdapter: SearchAdapter = {
  kind: JOURNAL_KIND,
  async loadPage({ db, afterId, take }) {
    const rows = await db.journalEntry.findMany({
      where: afterId ? { id: { gt: afterId } } : undefined,
      orderBy: { id: "asc" },
      take,
      select: journalSelect,
    });
    return { docs: rows.map(journalToDocument), lastId: rows.at(-1)?.id };
  },
};

// ─── Interesariusze ─────────────────────────────────────────────────────────

const stakeholderSelect = {
  id: true,
  type: true,
  name: true,
  role: true,
  organization: true,
  notes: true,
  website: true,
  visibility: true,
  updatedAt: true,
  domains: { select: { id: true } },
  clients: { select: { id: true } },
  mp: { select: { firstLastName: true, club: true } },
} satisfies Prisma.StakeholderSelect;

export type StakeholderRow = {
  id: string;
  type: keyof typeof STAKEHOLDER_TYPE_LABEL;
  name: string;
  role: string | null;
  organization: string | null;
  notes: string | null;
  website: string | null;
  visibility: "AGENCY" | "SHARED";
  updatedAt: Date;
  domains: { id: string }[];
  clients: { id: string }[];
  mp: { firstLastName: string; club: string | null } | null;
};

export function stakeholderToDocument(s: StakeholderRow): IndexableDocument {
  const domainIds = idsOf(s.domains);
  const vis = searchVisibility({ visibility: s.visibility, clientIds: idsOf(s.clients), domainIds });
  const lines = [[s.role, s.organization].filter(Boolean).join(", ")];
  if (s.mp) lines.push(`Poseł: ${s.mp.firstLastName}${s.mp.club ? ` (${s.mp.club})` : ""}`);
  // Notatki wewnętrzne — tylko gdy dokument widzi wyłącznie zespół.
  if (vis.visibility === "staff") lines.push(cleanText(s.notes));
  return {
    kind: STAKEHOLDER_KIND,
    refId: s.id,
    docType: "interesariusz",
    source: JOURNAL_SOURCE,
    title: s.organization && s.type !== "PARTIA" && s.type !== "ORGANIZACJA" ? `${s.name} (${s.organization})` : s.name,
    text: lines.filter(Boolean).join("\n"),
    keywords: STAKEHOLDER_TYPE_LABEL[s.type],
    url: `/ludzie/ekosystem/${s.id}`,
    date: s.updatedAt,
    domainIds,
    visibility: vis.visibility,
    clientIds: vis.clientIds,
    meta: { stakeholderType: s.type, externalUrl: s.website },
  };
}

export async function loadStakeholderDocument(db: PrismaClient, id: string): Promise<IndexableDocument | null> {
  const row = await db.stakeholder.findUnique({ where: { id }, select: stakeholderSelect });
  return row ? stakeholderToDocument(row) : null;
}

export const stakeholdersAdapter: SearchAdapter = {
  kind: STAKEHOLDER_KIND,
  async loadPage({ db, afterId, take }) {
    const rows = await db.stakeholder.findMany({
      where: afterId ? { id: { gt: afterId } } : undefined,
      orderBy: { id: "asc" },
      take,
      select: stakeholderSelect,
    });
    return { docs: rows.map(stakeholderToDocument), lastId: rows.at(-1)?.id };
  },
};

// ─── Procesy ────────────────────────────────────────────────────────────────

const processSelect = {
  id: true,
  title: true,
  description: true,
  region: true,
  status: true,
  startDate: true,
  endDate: true,
  tags: true,
  visibility: true,
  createdAt: true,
  domains: { select: { id: true } },
  clients: { select: { id: true } },
  milestones: {
    select: { title: true, plannedDate: true, actualDate: true, status: true },
    orderBy: [{ plannedDate: "asc" }, { createdAt: "asc" }],
    take: 50,
  },
} satisfies Prisma.TrackedProcessSelect;

export type ProcessRow = {
  id: string;
  title: string;
  description: string | null;
  region: string;
  status: keyof typeof PROCESS_STATUS_LABEL;
  startDate: Date | null;
  endDate: Date | null;
  tags: string[];
  visibility: "AGENCY" | "SHARED";
  createdAt: Date;
  domains: { id: string }[];
  clients: { id: string }[];
  milestones: {
    title: string;
    plannedDate: Date | null;
    actualDate: Date | null;
    status: keyof typeof MILESTONE_STATUS_LABEL;
  }[];
};

export function processToDocument(p: ProcessRow): IndexableDocument {
  const domainIds = idsOf(p.domains);
  const vis = searchVisibility({ visibility: p.visibility, clientIds: idsOf(p.clients), domainIds });
  const lines = [cleanText(p.description)];
  if (p.milestones.length) {
    lines.push("Kamienie milowe:");
    for (const m of p.milestones) {
      lines.push(`- ${day(m.actualDate ?? m.plannedDate)}: ${m.title} (${MILESTONE_STATUS_LABEL[m.status]})`);
    }
  }
  return {
    kind: PROCESS_KIND,
    refId: p.id,
    docType: "proces",
    source: JOURNAL_SOURCE,
    title: p.title,
    text: lines.filter(Boolean).join("\n"),
    keywords: [PROCESS_STATUS_LABEL[p.status], p.region, ...p.tags].join(" "),
    url: `/procesy/${p.id}`,
    date: p.startDate ?? p.createdAt,
    domainIds,
    visibility: vis.visibility,
    clientIds: vis.clientIds,
    meta: { processStatus: p.status, region: p.region },
  };
}

export async function loadProcessDocument(db: PrismaClient, id: string): Promise<IndexableDocument | null> {
  const row = await db.trackedProcess.findUnique({ where: { id }, select: processSelect });
  return row ? processToDocument(row) : null;
}

export const processesAdapter: SearchAdapter = {
  kind: PROCESS_KIND,
  async loadPage({ db, afterId, take }) {
    const rows = await db.trackedProcess.findMany({
      where: afterId ? { id: { gt: afterId } } : undefined,
      orderBy: { id: "asc" },
      take,
      select: processSelect,
    });
    return { docs: rows.map(processToDocument), lastId: rows.at(-1)?.id };
  },
};
