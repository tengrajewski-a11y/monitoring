/**
 * Karta klienta (/klienci/[slug]) — jedno miejsce ze wszystkim o kliencie:
 * wzmianki o marce (frazy obserwowane klienta), jego dziedziny z najnowszymi
 * pozycjami legislacyjnymi i zdarzeniami, nadchodzące posiedzenia komisji
 * w tych dziedzinach, wpisy z dziennika, interesariusze i procesy powiązane
 * z klientem oraz wyszukiwarka zawężona do klienta.
 *
 * Dostęp: zespół — każdy klient; CLIENT — wyłącznie własny (inny → null, IDOR).
 * Wszystkie sekcje stosują dodatkowo zwykły zakres użytkownika (resolveAccessScope).
 */
import { prisma } from "../db";
import type { Prisma } from "../../generated/prisma/client";
import { resolveAccessScope, type AccessScope, type Viewer } from "../queries";
import { isStaffRole } from "../roles";
import { classifyDomains, loadDomainKeywords } from "../search/adapters/sittings";
import { foldWord } from "../search/text";
import { hybridSearch, type SearchResult } from "../search/search";
import { clientRelatedWhere } from "../journal/queries";
import { sharedRecordWhere } from "../journal/scope";

const LEGISLATIVE_SOURCES = ["SEJM", "RCL", "EUR_LEX"] as const;
const MEDIA_SOURCES = ["MEDIA", "SOCIAL"] as const;

/** Lista klientów: zespół — wszyscy; CLIENT — tylko własny. */
export async function getClientsOverview(viewer: Viewer) {
  const staff = isStaffRole(viewer.role);
  if (!staff && !(viewer.role === "CLIENT" && viewer.clientId)) return [];
  const clients = await prisma.client.findMany({
    where: staff ? {} : { id: viewer.clientId!, active: true },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      slug: true,
      active: true,
      domains: { select: { domain: { select: { id: true, slug: true, name: true, color: true } } } },
      watchPhrases: { where: { active: true }, select: { phrase: true } },
      _count: { select: { journalEntries: true, stakeholders: true, trackedProcesses: true, users: true } },
    },
  });
  // Liczba wzmianek o marce (frazy klienta) — jedno zapytanie zbiorcze.
  const phrases = [...new Set(clients.flatMap((c) => c.watchPhrases.map((p) => p.phrase)))];
  const counts = phrases.length
    ? await prisma.$queryRaw<{ phrase: string; n: bigint }[]>`
        SELECT p AS phrase, COUNT(*)::bigint AS n
          FROM "MonitoringItem", unnest("matchedPhrases") AS p
         WHERE p = ANY(${phrases}::text[]) AND source IN ('MEDIA', 'SOCIAL')
         GROUP BY p`
    : [];
  const byPhrase = new Map(counts.map((c) => [c.phrase, Number(c.n)]));
  return clients.map((c) => ({
    ...c,
    domains: c.domains.map((d) => d.domain),
    phrases: c.watchPhrases.map((p) => p.phrase),
    mentions: c.watchPhrases.reduce((sum, p) => sum + (byPhrase.get(p.phrase) ?? 0), 0),
  }));
}

/** Klient dostępny dla użytkownika (po slugu) albo null. */
export async function resolveClientForViewer(viewer: Viewer, slug: string) {
  const client = await prisma.client.findUnique({
    where: { slug },
    select: {
      id: true,
      name: true,
      slug: true,
      active: true,
      domains: {
        where: { domain: { active: true } },
        select: { domain: { select: { id: true, slug: true, name: true, color: true, order: true } } },
      },
      watchPhrases: { where: { active: true }, select: { phrase: true }, orderBy: { phrase: "asc" } },
    },
  });
  if (!client) return null;
  if (!isStaffRole(viewer.role)) {
    if (viewer.role !== "CLIENT" || viewer.clientId !== client.id || !client.active) return null;
  }
  return {
    id: client.id,
    name: client.name,
    slug: client.slug,
    active: client.active,
    domains: client.domains.map((d) => d.domain).sort((a, b) => a.order - b.order),
    phrases: client.watchPhrases.map((p) => p.phrase),
  };
}

export type ClientRef = NonNullable<Awaited<ReturnType<typeof resolveClientForViewer>>>;

/** Slug karty klienta zalogowanego użytkownika CLIENT (strona startowa klienta). */
export async function ownClientSlug(viewer: Viewer): Promise<string | null> {
  if (viewer.role !== "CLIENT" || !viewer.clientId) return null;
  const c = await prisma.client.findFirst({ where: { id: viewer.clientId, active: true }, select: { slug: true } });
  return c?.slug ?? null;
}

/** Dziedziny klienta przecięte z zakresem użytkownika (klient i tak ma tylko swoje). */
function visibleDomainIds(client: ClientRef, scope: AccessScope): string[] {
  const ids = client.domains.map((d) => d.id);
  return scope.all ? ids : ids.filter((id) => scope.domainIds.includes(id));
}

function itemDomainScope(scope: AccessScope) {
  return {
    where: scope.all ? undefined : { domainId: { in: scope.domainIds } },
    select: { domain: { select: { id: true, slug: true, name: true, color: true } } },
  } satisfies Prisma.MonitoringItem$domainsArgs;
}

export async function getClientCard(viewer: Viewer, slug: string, options: { now?: Date } = {}) {
  const client = await resolveClientForViewer(viewer, slug);
  if (!client) return null;
  const scope = await resolveAccessScope(viewer);
  const domainIds = visibleDomainIds(client, scope);
  const now = options.now ?? new Date();
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - 2 * 3_600_000);
  const horizon = new Date(startOfToday.getTime() + 45 * 86_400_000);

  const legislativeWhere: Prisma.MonitoringItemWhereInput = {
    source: { in: [...LEGISLATIVE_SOURCES] },
    domains: { some: { domainId: { in: domainIds.length ? domainIds : ["__brak__"] } } },
  };
  // Wzmianki o marce: pozycje MEDIA/SOCIAL, które trafiły we frazy klienta. Klient widzi je
  // także spoza swoich dziedzin (jak w /media — frazy klienta poszerzają jego zakres).
  const mentionsWhere: Prisma.MonitoringItemWhereInput = {
    source: { in: [...MEDIA_SOURCES] },
    matchedPhrases: { hasSome: client.phrases.length ? client.phrases : ["__brak__"] },
  };
  const related = clientRelatedWhere(client.id, domainIds);

  const [
    mentions,
    mentionsTotal,
    legislative,
    events,
    perDomain,
    sittings,
    keywords,
    entries,
    stakeholders,
    processes,
  ] = await Promise.all([
    prisma.monitoringItem.findMany({
      where: mentionsWhere,
      orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take: 10,
      select: {
        id: true,
        title: true,
        source: true,
        platform: true,
        author: true,
        url: true,
        publishedAt: true,
        matchedPhrases: true,
      },
    }),
    prisma.monitoringItem.count({ where: mentionsWhere }),
    prisma.monitoringItem.findMany({
      // Kluczowe akty: bez Monitora Polskiego, obwieszczeń i komunikatów (jak na pulpicie).
      where: {
        AND: [
          legislativeWhere,
          { kind: { in: ["USTAWA", "PROJEKT", "ROZPORZADZENIE", "DYREKTYWA_UE", "ROZPORZADZENIE_UE", "WNIOSEK_UE"] } },
          { NOT: [{ title: { startsWith: "Obwieszczenie" } }, { title: { startsWith: "Komunikat" } }, { title: { startsWith: "Sprostowanie" } }] },
        ],
      },
      orderBy: [{ documentDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take: 10,
      select: {
        id: true,
        title: true,
        source: true,
        kind: true,
        status: true,
        stage: true,
        documentDate: true,
        domains: itemDomainScope(scope),
      },
    }),
    prisma.itemEvent.findMany({
      where: { item: legislativeWhere, NOT: { type: "source" } },
      orderBy: [{ createdAt: "desc" }],
      take: 12,
      select: {
        id: true,
        label: true,
        type: true,
        date: true,
        createdAt: true,
        item: { select: { id: true, title: true, source: true } },
      },
    }),
    Promise.all(
      domainIds.map(async (domainId) => ({
        domainId,
        items: await prisma.monitoringItem.count({
          where: { source: { in: [...LEGISLATIVE_SOURCES] }, domains: { some: { domainId } } },
        }),
      })),
    ),
    prisma.committeeSitting.findMany({
      where: { date: { gte: startOfToday, lte: horizon } },
      orderBy: [{ date: "asc" }, { number: "asc" }],
      take: 300,
      select: {
        id: true,
        number: true,
        date: true,
        startTime: true,
        agenda: true,
        room: true,
        committee: { select: { code: true, name: true } },
      },
    }),
    loadDomainKeywords(prisma),
    prisma.journalEntry.findMany({
      where: { AND: [sharedRecordWhere(scope), related] },
      orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
      take: 10,
      select: {
        id: true,
        type: true,
        title: true,
        body: true,
        occurredAt: true,
        place: true,
        visibility: true,
        tags: true,
        _count: { select: { attachments: true } },
      },
    }),
    prisma.stakeholder.findMany({
      where: { AND: [sharedRecordWhere(scope), related, { active: true }] },
      orderBy: { name: "asc" },
      take: 30,
      select: { id: true, name: true, type: true, role: true, organization: true, visibility: true },
    }),
    prisma.trackedProcess.findMany({
      where: { AND: [sharedRecordWhere(scope), related] },
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      take: 20,
      select: {
        id: true,
        title: true,
        region: true,
        status: true,
        visibility: true,
        milestones: {
          select: { id: true, title: true, plannedDate: true, actualDate: true, status: true },
          orderBy: [{ plannedDate: "asc" }, { createdAt: "asc" }],
        },
      },
    }),
  ]);

  // Posiedzenia komisji w dziedzinach klienta — klasyfikacja słowami kluczowymi (jak w indeksie).
  // Dodatkowo: porządek obrad wymienia markę/frazę klienta (np. nazwę firmy lub produktu).
  const domainSet = new Set(domainIds);
  const foldedPhrases = client.phrases.map((p) => ({ phrase: p, folded: foldWord(p) })).filter((p) => p.folded.length >= 3);
  const upcomingSittings = sittings
    .map((s) => {
      const agenda = foldWord(s.agenda ?? "");
      return {
        ...s,
        domainIds: classifyDomains(`${s.committee.name}\n${s.agenda ?? ""}`, keywords).filter((d) => domainSet.has(d)),
        matchedPhrases: foldedPhrases.filter((p) => agenda.includes(p.folded)).map((p) => p.phrase),
      };
    })
    .filter((s) => s.domainIds.length > 0 || s.matchedPhrases.length > 0)
    .slice(0, 12);

  const nextMilestones = processes
    .flatMap((p) =>
      p.milestones
        .filter((m) => m.status === "PLANOWANY" || m.status === "OPOZNIONY")
        .filter((m) => (m.plannedDate ?? m.actualDate) !== null)
        .map((m) => ({ ...m, process: { id: p.id, title: p.title } })),
    )
    .sort((a, b) => (a.plannedDate?.getTime() ?? 0) - (b.plannedDate?.getTime() ?? 0))
    .slice(0, 8);

  return {
    client,
    domainIds,
    mentions,
    mentionsTotal,
    legislative,
    events,
    domainCounts: Object.fromEntries(perDomain.map((d) => [d.domainId, d.items])) as Record<string, number>,
    upcomingSittings,
    entries,
    stakeholders,
    processes,
    nextMilestones,
  };
}

export type ClientCard = NonNullable<Awaited<ReturnType<typeof getClientCard>>>;

/**
 * Wyszukiwarka zawężona do klienta: wyszukiwanie hybrydowe w zakresie użytkownika,
 * ograniczone do dokumentów z dziedzin klienta, udostępnionych/powiązanych z klientem
 * lub zawierających jego frazy; dokumenty z frazami klienta (marka) są podbijane.
 */
export async function searchForClient(viewer: Viewer, client: ClientRef, q: string, limit = 20): Promise<SearchResult> {
  const scope = await resolveAccessScope(viewer);
  return hybridSearch({
    q,
    scope,
    limit,
    filters: {
      related: { domainIds: visibleDomainIds(client, scope), clientIds: [client.id], phrases: client.phrases },
    },
    boostPhrases: client.phrases,
  });
}
