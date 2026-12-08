/**
 * DAL dziennika agencji, interesariuszy spoza Sejmu i procesów śledzonych ręcznie.
 *
 * Każda funkcja przyjmuje `viewer` i stosuje zakres z src/lib/journal/scope.ts
 * (zespół — wszystko; CLIENT — tylko rekordy SHARED „swoje”). Dla klientów
 * nie są zwracane: lista powiązanych klientów (nazwy innych klientów agencji),
 * autor wpisu, notatki wewnętrzne interesariuszy oraz powiązania z rekordami
 * spoza ich zakresu (pozycje monitoringu, interesariusze, procesy).
 */
import { z } from "zod";
import { prisma } from "../db";
import type { JournalEntryType, Prisma, StakeholderType, TrackedProcessStatus } from "../../generated/prisma/client";
import { itemScopeWhere, resolveAccessScope, type AccessScope, type Viewer } from "../queries";
import { isStaffRole } from "../roles";
import { firstParam } from "../search-params";
import { PROCESS_STATUSES, STAKEHOLDER_TYPES, journalTypeFromSlug } from "./labels";
import { sharedRecordWhere } from "./scope";
import { normalizeTag } from "./text";

export const JOURNAL_PAGE_SIZE = 25;

// ─── Wspólne ────────────────────────────────────────────────────────────────

/** Dziedziny dołączane do rekordu — klient widzi tylko swoje. */
function domainsInclude(scope: AccessScope) {
  return {
    where: scope.all ? undefined : { id: { in: scope.domainIds } },
    select: { id: true, slug: true, name: true, color: true },
    orderBy: { order: "asc" as const },
  };
}

/** Rekord powiązany z klientem: wprost albo (bez klientów) przez wspólną dziedzinę. */
export function clientRelatedWhere(clientId: string, domainIds: string[]) {
  return {
    OR: [
      { clients: { some: { id: clientId } } },
      { AND: [{ clients: { none: {} } }, { domains: { some: { id: { in: domainIds.length ? domainIds : ["__brak__"] } } } }] },
    ],
  };
}

const dateParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .transform((s) => new Date(`${s}T00:00:00Z`))
  .refine((d) => !Number.isNaN(d.getTime()));

const idParam = (v: string | undefined) => (v && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : undefined);

// ─── Wpisy ──────────────────────────────────────────────────────────────────

export type JournalFilters = {
  type?: JournalEntryType;
  domainSlug?: string;
  /** Tylko zespół — klient i tak widzi wyłącznie swoje. */
  clientId?: string;
  tag?: string;
  q?: string;
  mpId?: string;
  stakeholderId?: string;
  processId?: string;
  visibility?: "AGENCY" | "SHARED";
  from?: Date;
  to?: Date;
  page: number;
};

/** Parametry /dziennik (?typ=&dziedzina=&klient=&tag=&q=&od=&do=&widocznosc=&strona=). */
export function parseJournalSearchParams(sp: Record<string, string | string[] | undefined>): JournalFilters {
  const from = dateParam.safeParse(firstParam(sp.od));
  const to = dateParam.safeParse(firstParam(sp.do));
  const page = Number.parseInt(firstParam(sp.strona) ?? "1", 10);
  const vis = firstParam(sp.widocznosc)?.toUpperCase();
  const tag = firstParam(sp.tag);
  return {
    type: journalTypeFromSlug(firstParam(sp.typ)),
    domainSlug: firstParam(sp.dziedzina)?.slice(0, 100),
    clientId: idParam(firstParam(sp.klient)),
    tag: tag ? (normalizeTag(tag) ?? undefined) : undefined,
    q: firstParam(sp.q)?.trim().slice(0, 200) || undefined,
    mpId: idParam(firstParam(sp.posel)),
    stakeholderId: idParam(firstParam(sp.interesariusz)),
    processId: idParam(firstParam(sp.proces)),
    visibility: vis === "AGENCY" || vis === "SHARED" ? vis : undefined,
    from: from.success ? from.data : undefined,
    to: to.success ? new Date(to.data.getTime() + 86_400_000 - 1) : undefined,
    page: Number.isFinite(page) && page >= 1 && page <= 10_000 ? page : 1,
  };
}

export function buildJournalWhere(filters: Omit<JournalFilters, "page">, scope: AccessScope): Prisma.JournalEntryWhereInput {
  const and: Prisma.JournalEntryWhereInput[] = [sharedRecordWhere(scope)];
  if (filters.type) and.push({ type: filters.type });
  if (filters.domainSlug) and.push({ domains: { some: { slug: filters.domainSlug } } });
  if (filters.clientId && scope.all) and.push({ clients: { some: { id: filters.clientId } } });
  if (filters.tag) and.push({ tags: { has: filters.tag } });
  if (filters.mpId) and.push({ mps: { some: { id: filters.mpId } } });
  if (filters.stakeholderId) and.push({ stakeholders: { some: { id: filters.stakeholderId } } });
  if (filters.processId) and.push({ processes: { some: { id: filters.processId } } });
  if (filters.visibility && scope.all) and.push({ visibility: filters.visibility });
  if (filters.from || filters.to) {
    and.push({ occurredAt: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } });
  }
  if (filters.q) {
    const words = filters.q.split(/\s+/).filter(Boolean).slice(0, 8);
    for (const word of words) {
      and.push({
        OR: [
          { title: { contains: word, mode: "insensitive" } },
          { body: { contains: word, mode: "insensitive" } },
          { place: { contains: word, mode: "insensitive" } },
          { tags: { has: word.toLocaleLowerCase("pl") } },
        ],
      });
    }
  }
  return { AND: and };
}

/** Pola wpisu na listach (karty) — bez treści powiązań spoza zakresu. */
function entryListSelect(scope: AccessScope) {
  const staff = scope.all;
  return {
    id: true,
    type: true,
    title: true,
    body: true,
    occurredAt: true,
    place: true,
    links: true,
    tags: true,
    visibility: true,
    createdAt: true,
    domains: domainsInclude(scope),
    clients: staff ? { select: { id: true, name: true, slug: true } } : false,
    author: staff ? { select: { name: true, email: true } } : false,
    mps: { select: { id: true, sejmId: true, firstLastName: true, club: true } },
    stakeholders: { where: sharedRecordWhere(scope), select: { id: true, name: true, type: true } },
    attachments: { select: { id: true, mimeType: true, originalName: true }, orderBy: { createdAt: "asc" as const } },
  } satisfies Prisma.JournalEntrySelect;
}

export async function getJournalEntries(viewer: Viewer, filters: JournalFilters, pageSize = JOURNAL_PAGE_SIZE) {
  const scope = await resolveAccessScope(viewer);
  const where = buildJournalWhere(filters, scope);
  const take = Math.min(Math.max(pageSize, 1), 100);
  const [total, entries] = await Promise.all([
    prisma.journalEntry.count({ where }),
    prisma.journalEntry.findMany({
      where,
      orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
      skip: (filters.page - 1) * take,
      take,
      select: entryListSelect(scope),
    }),
  ]);
  return { entries, total, page: filters.page, pages: Math.max(1, Math.ceil(total / take)) };
}

export type JournalListEntry = Awaited<ReturnType<typeof getJournalEntries>>["entries"][number];

/**
 * Ostatnie wpisy dziennika — gotowe zapytanie dla pulpitu / innych widoków.
 * `filters.clientId` (zespół) zawęża do wpisów powiązanych z klientem (wprost lub przez dziedziny).
 */
export async function getRecentJournal(
  viewer: Viewer,
  filters: { take?: number; domainIds?: string[]; clientId?: string; types?: JournalEntryType[]; since?: Date } = {},
) {
  const scope = await resolveAccessScope(viewer);
  const and: Prisma.JournalEntryWhereInput[] = [sharedRecordWhere(scope)];
  if (filters.domainIds?.length) and.push({ domains: { some: { id: { in: filters.domainIds } } } });
  if (filters.types?.length) and.push({ type: { in: filters.types } });
  if (filters.since) and.push({ occurredAt: { gte: filters.since } });
  if (filters.clientId) {
    const client = await prisma.client.findUnique({
      where: { id: filters.clientId },
      select: { domains: { select: { domainId: true } } },
    });
    and.push(clientRelatedWhere(filters.clientId, client?.domains.map((d) => d.domainId) ?? []));
  }
  return prisma.journalEntry.findMany({
    where: { AND: and },
    orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
    take: Math.min(Math.max(filters.take ?? 8, 1), 50),
    select: entryListSelect(scope),
  });
}

/** Szczegóły wpisu — null, jeśli nie istnieje albo jest poza zakresem (IDOR). */
export async function getJournalEntry(viewer: Viewer, id: string) {
  const scope = await resolveAccessScope(viewer);
  return prisma.journalEntry.findFirst({
    where: { AND: [{ id }, sharedRecordWhere(scope)] },
    select: {
      ...entryListSelect(scope),
      updatedAt: true,
      items: {
        where: itemScopeWhere(scope),
        select: { id: true, title: true, source: true, status: true, documentDate: true },
        take: 50,
      },
      processes: { where: sharedRecordWhere(scope), select: { id: true, title: true, status: true } },
    },
  });
}

/** Załącznik do pobrania — tylko gdy użytkownik widzi wpis. */
export async function getAttachmentForViewer(viewer: Viewer, attachmentId: string) {
  const scope = await resolveAccessScope(viewer);
  return prisma.journalAttachment.findFirst({
    where: { id: attachmentId, entry: sharedRecordWhere(scope) },
    select: { id: true, storagePath: true, mimeType: true, originalName: true, size: true },
  });
}

/** Tagi używane we wpisach widocznych dla użytkownika (do filtra), od najczęstszych. */
export async function getJournalTags(viewer: Viewer, limit = 30): Promise<{ tag: string; count: number }[]> {
  const scope = await resolveAccessScope(viewer);
  const rows = await prisma.journalEntry.findMany({
    where: sharedRecordWhere(scope),
    select: { tags: true },
    orderBy: { occurredAt: "desc" },
    take: 1000,
  });
  const counts = new Map<string, number>();
  for (const r of rows) for (const t of r.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pl"))
    .slice(0, limit)
    .map(([tag, count]) => ({ tag, count }));
}

// ─── Interesariusze ─────────────────────────────────────────────────────────

export type StakeholderFilters = {
  type?: StakeholderType;
  domainSlug?: string;
  clientId?: string;
  q?: string;
  showInactive?: boolean;
  page: number;
};

export function parseStakeholderSearchParams(sp: Record<string, string | string[] | undefined>): StakeholderFilters {
  const type = firstParam(sp.typ)?.toUpperCase();
  const page = Number.parseInt(firstParam(sp.strona) ?? "1", 10);
  return {
    type: STAKEHOLDER_TYPES.find((t) => t === type),
    domainSlug: firstParam(sp.dziedzina)?.slice(0, 100),
    clientId: idParam(firstParam(sp.klient)),
    q: firstParam(sp.q)?.trim().slice(0, 200) || undefined,
    showInactive: firstParam(sp.nieaktywni) === "1",
    page: Number.isFinite(page) && page >= 1 && page <= 10_000 ? page : 1,
  };
}

export function buildStakeholderWhere(
  filters: Omit<StakeholderFilters, "page">,
  scope: AccessScope,
): Prisma.StakeholderWhereInput {
  const and: Prisma.StakeholderWhereInput[] = [sharedRecordWhere(scope)];
  if (!filters.showInactive || !scope.all) and.push({ active: true });
  if (filters.type) and.push({ type: filters.type });
  if (filters.domainSlug) and.push({ domains: { some: { slug: filters.domainSlug } } });
  if (filters.clientId && scope.all) and.push({ clients: { some: { id: filters.clientId } } });
  if (filters.q) {
    for (const word of filters.q.split(/\s+/).filter(Boolean).slice(0, 6)) {
      and.push({
        OR: [
          { name: { contains: word, mode: "insensitive" } },
          { organization: { contains: word, mode: "insensitive" } },
          { role: { contains: word, mode: "insensitive" } },
        ],
      });
    }
  }
  return { AND: and };
}

function stakeholderSelect(scope: AccessScope) {
  const staff = scope.all;
  return {
    id: true,
    type: true,
    name: true,
    role: true,
    organization: true,
    email: true,
    phone: true,
    website: true,
    notes: staff,
    visibility: true,
    active: true,
    updatedAt: true,
    mp: { select: { id: true, sejmId: true, firstLastName: true, club: true } },
    domains: domainsInclude(scope),
    clients: staff ? { select: { id: true, name: true, slug: true } } : false,
    _count: { select: { entries: { where: sharedRecordWhere(scope) } } },
  } satisfies Prisma.StakeholderSelect;
}

export async function getStakeholders(viewer: Viewer, filters: StakeholderFilters, pageSize = 40) {
  const scope = await resolveAccessScope(viewer);
  const where = buildStakeholderWhere(filters, scope);
  const take = Math.min(Math.max(pageSize, 1), 100);
  const [total, stakeholders, byType] = await Promise.all([
    prisma.stakeholder.count({ where }),
    prisma.stakeholder.findMany({
      where,
      orderBy: [{ name: "asc" }],
      skip: (filters.page - 1) * take,
      take,
      select: stakeholderSelect(scope),
    }),
    prisma.stakeholder.groupBy({
      by: ["type"],
      where: buildStakeholderWhere({ ...filters, type: undefined }, scope),
      _count: { _all: true },
    }),
  ]);
  return {
    stakeholders,
    total,
    page: filters.page,
    pages: Math.max(1, Math.ceil(total / take)),
    typeCounts: Object.fromEntries(byType.map((r) => [r.type, r._count._all])) as Partial<Record<StakeholderType, number>>,
  };
}

export async function getStakeholder(viewer: Viewer, id: string) {
  const scope = await resolveAccessScope(viewer);
  return prisma.stakeholder.findFirst({
    where: { AND: [{ id }, sharedRecordWhere(scope)] },
    select: {
      ...stakeholderSelect(scope),
      createdAt: true,
      entries: {
        where: sharedRecordWhere(scope),
        orderBy: { occurredAt: "desc" },
        take: 50,
        select: entryListSelect(scope),
      },
      processes: {
        where: sharedRecordWhere(scope),
        select: { id: true, title: true, status: true, region: true },
      },
    },
  });
}

// ─── Procesy ────────────────────────────────────────────────────────────────

export type ProcessFilters = { status?: TrackedProcessStatus; domainSlug?: string; clientId?: string; q?: string };

export function parseProcessSearchParams(sp: Record<string, string | string[] | undefined>): ProcessFilters {
  const status = firstParam(sp.status)?.toUpperCase();
  return {
    status: PROCESS_STATUSES.find((s) => s === status),
    domainSlug: firstParam(sp.dziedzina)?.slice(0, 100),
    clientId: idParam(firstParam(sp.klient)),
    q: firstParam(sp.q)?.trim().slice(0, 200) || undefined,
  };
}

function processWhere(filters: ProcessFilters, scope: AccessScope): Prisma.TrackedProcessWhereInput {
  const and: Prisma.TrackedProcessWhereInput[] = [sharedRecordWhere(scope)];
  if (filters.status) and.push({ status: filters.status });
  if (filters.domainSlug) and.push({ domains: { some: { slug: filters.domainSlug } } });
  if (filters.clientId && scope.all) and.push({ clients: { some: { id: filters.clientId } } });
  if (filters.q) {
    and.push({
      OR: [
        { title: { contains: filters.q, mode: "insensitive" } },
        { description: { contains: filters.q, mode: "insensitive" } },
        { tags: { has: filters.q.toLocaleLowerCase("pl") } },
      ],
    });
  }
  return { AND: and };
}

const milestoneSelect = {
  id: true,
  title: true,
  description: true,
  plannedDate: true,
  actualDate: true,
  status: true,
  itemId: true,
} satisfies Prisma.ProcessMilestoneSelect;

function processListSelect(scope: AccessScope) {
  return {
    id: true,
    title: true,
    description: true,
    region: true,
    status: true,
    startDate: true,
    endDate: true,
    tags: true,
    visibility: true,
    updatedAt: true,
    domains: domainsInclude(scope),
    clients: scope.all ? { select: { id: true, name: true, slug: true } } : false,
    milestones: { select: milestoneSelect, orderBy: [{ plannedDate: "asc" as const }, { createdAt: "asc" as const }] },
    _count: { select: { entries: { where: sharedRecordWhere(scope) } } },
  } satisfies Prisma.TrackedProcessSelect;
}

export async function getProcesses(viewer: Viewer, filters: ProcessFilters = {}) {
  const scope = await resolveAccessScope(viewer);
  return prisma.trackedProcess.findMany({
    where: processWhere(filters, scope),
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    take: 200,
    select: processListSelect(scope),
  });
}

export type ProcessListRow = Awaited<ReturnType<typeof getProcesses>>[number];

export async function getProcess(viewer: Viewer, id: string) {
  const scope = await resolveAccessScope(viewer);
  return prisma.trackedProcess.findFirst({
    where: { AND: [{ id }, sharedRecordWhere(scope)] },
    select: {
      ...processListSelect(scope),
      createdAt: true,
      milestones: {
        select: { ...milestoneSelect, item: { where: itemScopeWhere(scope), select: { id: true, title: true } } },
        orderBy: [{ plannedDate: "asc" }, { createdAt: "asc" }],
      },
      items: {
        where: itemScopeWhere(scope),
        select: { id: true, title: true, source: true, status: true, documentDate: true },
        take: 100,
      },
      stakeholders: { where: sharedRecordWhere(scope), select: { id: true, name: true, type: true } },
      entries: { where: sharedRecordWhere(scope), orderBy: { occurredAt: "desc" }, take: 50, select: entryListSelect(scope) },
    },
  });
}

/** Data kamienia na osi czasu: faktyczna, a gdy brak — planowana. */
export function milestoneDate(m: { plannedDate: Date | null; actualDate: Date | null }): Date | null {
  return m.actualDate ?? m.plannedDate;
}

/**
 * Oś czasu kamieni milowych (procesy widoczne dla użytkownika) w przedziale dat —
 * wg daty faktycznej, a gdy jej brak — planowanej.
 */
export async function getMilestoneTimeline(
  viewer: Viewer,
  range: { from: Date; to: Date; clientId?: string; domainIds?: string[] },
  take = 60,
) {
  const scope = await resolveAccessScope(viewer);
  const processAnd: Prisma.TrackedProcessWhereInput[] = [sharedRecordWhere(scope)];
  if (range.clientId) processAnd.push(clientRelatedWhere(range.clientId, range.domainIds ?? []));
  return prisma.processMilestone.findMany({
    where: {
      process: { AND: processAnd },
      OR: [
        { actualDate: { gte: range.from, lte: range.to } },
        { actualDate: null, plannedDate: { gte: range.from, lte: range.to } },
      ],
    },
    orderBy: [{ plannedDate: "asc" }, { actualDate: "asc" }],
    take: Math.min(Math.max(take, 1), 200),
    select: { ...milestoneSelect, process: { select: { id: true, title: true, region: true, status: true } } },
  });
}

// ─── Opcje formularzy (tylko zespół) ────────────────────────────────────────

export async function getJournalFormOptions(viewer: Viewer) {
  if (!isStaffRole(viewer.role)) return null;
  const [domains, clients, mps, stakeholders, processes] = await Promise.all([
    prisma.domain.findMany({ where: { active: true }, orderBy: { order: "asc" }, select: { id: true, name: true, color: true } }),
    prisma.client.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.mp.findMany({
      orderBy: [{ active: "desc" }, { lastName: "asc" }, { firstName: "asc" }],
      distinct: ["sejmId"],
      select: { id: true, firstLastName: true, club: true, active: true, term: true },
      take: 1500,
    }),
    prisma.stakeholder.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, organization: true, type: true },
      take: 2000,
    }),
    prisma.trackedProcess.findMany({
      where: { status: { in: ["PLANOWANY", "W_TOKU", "WSTRZYMANY"] } },
      orderBy: { updatedAt: "desc" },
      select: { id: true, title: true },
      take: 200,
    }),
  ]);
  return { domains, clients, mps, stakeholders, processes };
}

export type JournalFormOptions = NonNullable<Awaited<ReturnType<typeof getJournalFormOptions>>>;
