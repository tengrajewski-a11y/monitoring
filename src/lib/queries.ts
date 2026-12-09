/**
 * Warstwa dostępu do danych (DAL) dla stron aplikacji.
 *
 * Każda funkcja zwracająca dane monitoringu przyjmuje `viewer` (zalogowanego
 * użytkownika) i stosuje zakres widoczności:
 *  - ADMIN / AGENCY — wszystkie dane,
 *  - CLIENT — wyłącznie pozycje otagowane co najmniej jedną z aktywnych
 *    dziedzin przypisanych do jego klienta (ClientDomain); bez transkrypcji
 *    posiedzeń komisji (materiał roboczy agencji),
 *  - nieznana rola / klient bez przypisania — nic.
 *
 * `viewer` jest parametrem wymaganym, żeby nie dało się „zapomnieć” o zakresie.
 */
import { prisma } from "./db";
import type { Prisma, ItemStatus, SourceType, UserRole } from "../generated/prisma/client";
import { isStaffRole } from "./roles";

export type Viewer = { role: UserRole; clientId: string | null };

/**
 * `clientId` (tylko CLIENT) — klient użytkownika; zawęża rekordy udostępnione
 * konkretnym klientom (dziennik agencji, dokumenty `client` w indeksie wyszukiwania).
 */
export type AccessScope = { all: true } | { all: false; domainIds: string[]; clientId?: string | null };

/** Ustala zakres danych widocznych dla użytkownika. */
export async function resolveAccessScope(viewer: Viewer): Promise<AccessScope> {
  if (isStaffRole(viewer.role)) return { all: true };
  if (viewer.role !== "CLIENT" || !viewer.clientId) return { all: false, domainIds: [] };
  const client = await prisma.client.findFirst({
    where: { id: viewer.clientId, active: true },
    select: { domains: { where: { domain: { active: true } }, select: { domainId: true } } },
  });
  if (!client) return { all: false, domainIds: [] };
  return { all: false, domainIds: client.domains.map((r) => r.domainId), clientId: viewer.clientId };
}

/** Warunek widoczności pozycji monitoringu dla danego zakresu. */
export function itemScopeWhere(scope: AccessScope): Prisma.MonitoringItemWhereInput {
  if (scope.all) return {};
  return { domains: { some: { domainId: { in: scope.domainIds } } } };
}

function domainScopeWhere(scope: AccessScope): Prisma.DomainWhereInput {
  return scope.all ? {} : { id: { in: scope.domainIds } };
}

/** Dołączane tagi dziedzin — klient widzi tylko swoje dziedziny na kartach pozycji. */
function itemDomainsInclude(scope: AccessScope) {
  return {
    where: scope.all ? undefined : { domainId: { in: scope.domainIds } },
    include: { domain: true },
  } satisfies Prisma.MonitoringItem$domainsArgs;
}

export async function getDomains(viewer: Viewer) {
  const scope = await resolveAccessScope(viewer);
  return prisma.domain.findMany({
    where: { active: true, ...domainScopeWhere(scope) },
    orderBy: { order: "asc" },
  });
}

export async function getDomainBySlug(viewer: Viewer, slug: string) {
  const scope = await resolveAccessScope(viewer);
  return prisma.domain.findFirst({ where: { slug, ...domainScopeWhere(scope) } });
}

/** Dziedziny ze słowami kluczowymi i liczbą pozycji (strona /dziedziny). */
export async function getDomainsOverview(viewer: Viewer) {
  const scope = await resolveAccessScope(viewer);
  return prisma.domain.findMany({
    where: { active: true, ...domainScopeWhere(scope) },
    orderBy: { order: "asc" },
    include: {
      _count: { select: { items: true } },
      keywords: true,
    },
  });
}

export type ItemFilters = {
  /** Pojedyncza dziedzina z parametru URL (`?dziedzina=`). Ma pierwszeństwo przed `domainSlugs`. */
  domainSlug?: string;
  /** Globalny filtr branż (ciasteczko) — pozycja z co najmniej jedną z dziedzin. */
  domainSlugs?: string[];
  source?: SourceType;
  status?: ItemStatus;
  q?: string;
};

export const SEARCH_MAX_WORDS = 8;
export const SEARCH_MAX_WORD_LENGTH = 100;

/**
 * Wyszukiwanie po frazach: fraza jest dzielona na pojedyncze słowa, a każde
 * z nich musi wystąpić (bez rozróżniania wielkości liter) w tytule, opisie,
 * instytucji lub aktualnym etapie — dzięki temu np. "energia sejm" znajdzie
 * dokumenty zawierające oba słowa niezależnie od kolejności.
 */
export function buildSearchWhere(q: string): Prisma.MonitoringItemWhereInput {
  const words = q
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, SEARCH_MAX_WORDS)
    .map((w) => w.slice(0, SEARCH_MAX_WORD_LENGTH));
  if (words.length === 0) return {};

  return {
    AND: words.map((word) => ({
      OR: [
        { title: { contains: word, mode: "insensitive" as const } },
        { summary: { contains: word, mode: "insensitive" as const } },
        { institution: { contains: word, mode: "insensitive" as const } },
        { stage: { contains: word, mode: "insensitive" as const } },
      ],
    })),
  };
}

/**
 * Warunek dziedziny: pojedynczy slug z URL albo lista z globalnego filtra branż.
 * Zwraca null, gdy brak zawężenia. Zawsze łączony przez AND z zakresem widoczności.
 */
export function domainFilterWhere(filters: {
  domainSlug?: string;
  domainSlugs?: string[];
}): Prisma.MonitoringItemWhereInput | null {
  if (filters.domainSlug) return { domains: { some: { domain: { slug: filters.domainSlug } } } };
  if (filters.domainSlugs?.length) return { domains: { some: { domain: { slug: { in: filters.domainSlugs } } } } };
  return null;
}

/** Łączy filtry użytkownika z zakresem widoczności (AND — filtry nie mogą poszerzyć zakresu). */
export function buildItemWhere(filters: ItemFilters, scope: AccessScope): Prisma.MonitoringItemWhereInput {
  const and: Prisma.MonitoringItemWhereInput[] = [itemScopeWhere(scope)];
  if (filters.source) and.push({ source: filters.source });
  if (filters.status) and.push({ status: filters.status });
  const domain = domainFilterWhere(filters);
  if (domain) and.push(domain);
  if (filters.q) and.push(buildSearchWhere(filters.q));
  return { AND: and };
}

export async function getItems(viewer: Viewer, filters: ItemFilters = {}, take = 50) {
  const scope = await resolveAccessScope(viewer);
  return prisma.monitoringItem.findMany({
    where: buildItemWhere(filters, scope),
    include: { domains: itemDomainsInclude(scope) },
    orderBy: [{ documentDate: "desc" }, { createdAt: "desc" }],
    take: Math.min(Math.max(take, 1), 500),
  });
}

/** Szczegóły pozycji — null, jeśli nie istnieje LUB jest poza zakresem użytkownika (ochrona IDOR). */
export async function getItemById(viewer: Viewer, id: string) {
  const scope = await resolveAccessScope(viewer);
  return prisma.monitoringItem.findFirst({
    where: { AND: [{ id }, itemScopeWhere(scope)] },
    include: {
      domains: itemDomainsInclude(scope),
      events: { orderBy: { date: "desc" } },
    },
  });
}

export async function getDashboardStats(viewer: Viewer) {
  const scope = await resolveAccessScope(viewer);
  const itemWhere = itemScopeWhere(scope);
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);

  const [domains, totalItems, bySourceRaw, recentItems, lastLogs, newThisWeek] = await Promise.all([
    prisma.domain.findMany({
      where: { active: true, ...domainScopeWhere(scope) },
      orderBy: { order: "asc" },
      include: { _count: { select: { items: true } } },
    }),
    prisma.monitoringItem.count({ where: itemWhere }),
    prisma.monitoringItem.groupBy({ by: ["source"], where: itemWhere, _count: { _all: true } }),
    prisma.monitoringItem.findMany({
      where: itemWhere,
      orderBy: [{ documentDate: "desc" }, { createdAt: "desc" }],
      take: 8,
      include: { domains: itemDomainsInclude(scope) },
    }),
    prisma.ingestionLog.findMany({
      // Tylko źródła legislacyjne — logi mediów (wiele konektorów) wypierałyby je z `take: 3`.
      where: { source: { in: ["SEJM", "RCL", "EUR_LEX"] } },
      orderBy: { startedAt: "desc" },
      take: 3,
      distinct: ["source"],
      // Bez errorMessage — szczegóły błędów importu są tylko dla zespołu (getIngestionLogs).
      select: { id: true, source: true, startedAt: true, finishedAt: true, status: true },
    }),
    prisma.monitoringItem.count({ where: { AND: [itemWhere, { createdAt: { gte: weekAgo } }] } }),
  ]);

  const bySource = Object.fromEntries(
    bySourceRaw.map((r) => [r.source, r._count._all]),
  ) as Record<SourceType, number>;

  return { domains, totalItems, bySource, recentItems, lastLogs, newThisWeek };
}

/** Pełne logi importu (z komunikatami błędów) — tylko zespół agencji. */
export async function getIngestionLogs(viewer: Viewer) {
  if (!isStaffRole(viewer.role)) return [];
  return prisma.ingestionLog.findMany({
    orderBy: { startedAt: "desc" },
    take: 20,
  });
}

/** Komisje sejmowe (dane publiczne z API Sejmu) — widoczne dla wszystkich zalogowanych. */
export async function getCommittees(viewer: Viewer) {
  void viewer;
  return prisma.committee.findMany({
    where: { active: true },
    orderBy: { name: "asc" },
    include: {
      _count: { select: { sittings: true } },
      sittings: { orderBy: { date: "desc" }, take: 1, omit: { transcript: true } },
    },
  });
}

/** Komisja z posiedzeniami. Transkrypcje (praca agencji) tylko dla zespołu. */
export async function getCommitteeByCode(viewer: Viewer, code: string) {
  const committee = await prisma.committee.findUnique({
    where: { code },
    include: {
      // Pełny oficjalny zapis (recordText) jest duży — strona komisji linkuje do /sejm/komisje/[code]/[num].
      sittings: { orderBy: [{ date: "desc" }, { number: "desc" }], omit: { recordText: true } },
    },
  });
  if (!committee) return null;
  if (isStaffRole(viewer.role)) return committee;
  return {
    ...committee,
    sittings: committee.sittings.map((s) => ({ ...s, transcript: null })),
  };
}

/** Ostatnie zdarzenia (nowe pozycje / zmiany statusu i etapu) — zasila stronę "Alerty". */
export async function getRecentEvents(
  viewer: Viewer,
  filters: { domainSlug?: string; domainSlugs?: string[] } = {},
  take = 50,
) {
  const scope = await resolveAccessScope(viewer);
  const itemWhere: Prisma.MonitoringItemWhereInput = {
    AND: [itemScopeWhere(scope), domainFilterWhere(filters) ?? {}],
  };
  return prisma.itemEvent.findMany({
    where: { item: itemWhere },
    include: {
      item: { include: { domains: itemDomainsInclude(scope) } },
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(take, 1), 500),
  });
}
