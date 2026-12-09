/**
 * Agregaty tylko-do-odczytu dla pulpitu „Przegląd”.
 *
 * Zakres widoczności jak w DAL (`queries.ts`): pozycje monitoringu filtrowane
 * przez `resolveAccessScope` + `itemScopeWhere` (CLIENT widzi tylko swoje
 * dziedziny); komisje i posiedzenia to publiczne dane Sejmu (jak
 * `getCommittees`) — bez transkrypcji.
 */
import "server-only";
import { prisma } from "./db";
import { domainFilterWhere, getRecentEvents, itemScopeWhere, resolveAccessScope, type Viewer } from "./queries";
import { committeeCodesForDomains } from "./committee-domains";
import { KEY_ACT_EVENT_TYPES, KEY_ACT_KINDS, KEY_ACTS_WINDOW_DAYS, pickKeyActs } from "./key-acts";
import { CHANNEL_ORDER, channelForSource, type ChannelId } from "./channels";
import type { Prisma } from "../generated/prisma/client";

const DAY = 86_400_000;
/** Horyzont „Nadchodzących posiedzeń komisji”. */
export const UPCOMING_DAYS = 14;
const TREND_DAYS = 14;

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function startOfWeek(d: Date) {
  const x = startOfDay(d);
  const dow = (x.getDay() + 6) % 7; // poniedziałek = 0
  x.setDate(x.getDate() - dow);
  return x;
}

/** Liczby zdarzeń w kolejnych dniach (ostatnie `days` dni, dziś na końcu). */
function bucketByDay(dates: Date[], days: number, today: Date) {
  const start = startOfDay(today).getTime() - (days - 1) * DAY;
  const out = new Array<number>(days).fill(0);
  for (const d of dates) {
    const idx = Math.floor((startOfDay(d).getTime() - start) / DAY);
    if (idx >= 0 && idx < days) out[idx] += 1;
  }
  return out;
}

function dayLabels(days: number, today: Date) {
  const fmt = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short" });
  return Array.from({ length: days }, (_, i) => fmt.format(new Date(startOfDay(today).getTime() - (days - 1 - i) * DAY)));
}

export type ChannelStat = { id: ChannelId; count: number; live: boolean | null };

export type TimelineEntry = {
  id: string;
  channel: ChannelId | string;
  kind: "zmiana" | "posiedzenie";
  /** Typ zdarzenia (`ItemEvent.type`) — znaczek Nowe / Etap / Status / Historia. */
  eventType: string | null;
  label: string;
  title: string;
  href: string;
  date: Date;
  domains: { id: string; name: string; color: string; slug: string }[];
};

/**
 * `domainSlugs` — globalny filtr branż (już przecięty z dziedzinami użytkownika).
 * Zawęża pozycje, zdarzenia, karty dziedzin i posiedzenia (komisje właściwe
 * dla branż, `committee-domains.ts`). Nigdy nie poszerza zakresu widoczności.
 */
export async function getOverview(viewer: Viewer, domainSlugs: string[] = []) {
  const scope = await resolveAccessScope(viewer);
  const domainWhere = domainFilterWhere({ domainSlugs });
  const itemWhere: Prisma.MonitoringItemWhereInput = domainWhere
    ? { AND: [itemScopeWhere(scope), domainWhere] }
    : itemScopeWhere(scope);
  const committeeCodes = committeeCodesForDomains(domainSlugs);
  const committeeWhere: Prisma.CommitteeWhereInput = domainSlugs.length
    ? { active: true, code: { in: committeeCodes } }
    : { active: true };
  const now = new Date();
  const today = startOfDay(now);
  const trendStart = new Date(today.getTime() - (TREND_DAYS - 1) * DAY);
  const weekStart = startOfWeek(now);
  const weekEnd = new Date(weekStart.getTime() + 7 * DAY);
  const weekAgo = new Date(now.getTime() - 7 * DAY);

  const and = (...w: Prisma.MonitoringItemWhereInput[]): Prisma.MonitoringItemWhereInput => ({ AND: [itemWhere, ...w] });

  const [
    bySource,
    totalItems,
    recentItemDates,
    recentEventDates,
    sittingsCount,
    committeesCount,
    sittingDates,
    upcoming,
    recentSittings,
    events,
    domains,
    domainNew,
    lastLogs,
  ] = await Promise.all([
    prisma.monitoringItem.groupBy({ by: ["source"], where: itemWhere, _count: { _all: true } }),
    prisma.monitoringItem.count({ where: itemWhere }),
    prisma.monitoringItem.findMany({
      where: and({ createdAt: { gte: trendStart } }),
      select: { createdAt: true, source: true },
      take: 20_000,
    }),
    prisma.itemEvent.findMany({
      where: { item: itemWhere, createdAt: { gte: trendStart } },
      select: { createdAt: true },
      take: 20_000,
    }),
    prisma.committeeSitting.count({ where: { committee: committeeWhere } }),
    prisma.committee.count({ where: committeeWhere }),
    prisma.committeeSitting.findMany({
      where: { committee: committeeWhere, date: { gte: new Date(weekStart.getTime() - 7 * 7 * DAY), lt: weekEnd } },
      select: { date: true },
    }),
    prisma.committeeSitting.findMany({
      where: { committee: committeeWhere, date: { gte: today } },
      orderBy: [{ date: "asc" }, { number: "asc" }],
      take: 40,
      select: {
        id: true,
        number: true,
        date: true,
        startTime: true,
        room: true,
        agenda: true,
        closed: true,
        committee: { select: { name: true, code: true } },
      },
    }),
    prisma.committeeSitting.findMany({
      where: { committee: committeeWhere, date: { lt: today } },
      orderBy: { date: "desc" },
      take: 8,
      omit: { transcript: true },
      include: { committee: { select: { name: true, code: true } } },
    }),
    getRecentEvents(viewer, { domainSlugs }, 10),
    prisma.domain.findMany({
      where: { active: true, ...(scope.all ? {} : { id: { in: scope.domainIds } }) },
      orderBy: { order: "asc" },
      include: {
        _count: { select: { items: true } },
        items: {
          take: 2,
          orderBy: { item: { documentDate: "desc" } },
          select: { item: { select: { id: true, title: true, source: true } } },
        },
      },
    }),
    prisma.itemDomain.groupBy({
      by: ["domainId"],
      where: { item: and({ createdAt: { gte: weekAgo } }) },
      _count: { _all: true },
    }),
    prisma.ingestionLog.findMany({
      orderBy: { startedAt: "desc" },
      take: 12,
      distinct: ["source"],
      select: { source: true, startedAt: true, status: true },
    }),
  ]);

  // ── Kluczowe akty prawne: ruch w procesie w ostatnich tygodniach (key-acts.ts) ──
  const keyItemWhere: Prisma.MonitoringItemWhereInput = {
    AND: [itemWhere, { kind: { in: [...KEY_ACT_KINDS] } }, { domains: { some: {} } }],
  };
  const keyItemSelect = {
    id: true,
    title: true,
    kind: true,
    status: true,
    source: true,
    stage: true,
    domains: {
      where: scope.all ? undefined : { domainId: { in: scope.domainIds } },
      select: { domain: { select: { id: true, slug: true, name: true, color: true } } },
    },
  } satisfies Prisma.MonitoringItemSelect;
  const [keyEvents, keyInProgress] = await Promise.all([
    prisma.itemEvent.findMany({
      where: {
        date: { gte: new Date(now.getTime() - KEY_ACTS_WINDOW_DAYS * DAY), lte: now },
        OR: [{ type: { in: [...KEY_ACT_EVENT_TYPES] } }, { type: null }],
        item: keyItemWhere,
      },
      orderBy: { date: "desc" },
      take: 400,
      select: { label: true, date: true, type: true, item: { select: keyItemSelect } },
    }),
    prisma.monitoringItem.findMany({
      where: { AND: [keyItemWhere, { kind: "PROJEKT", status: { in: ["NOWY", "W_TOKU"] } }] },
      orderBy: [{ documentDate: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
      take: 8,
      select: { ...keyItemSelect, documentDate: true, updatedAt: true },
    }),
  ]);
  const keyActs = pickKeyActs(
    [
      ...keyEvents.map((e) => ({
        itemId: e.item.id,
        kind: e.item.kind,
        title: e.item.title,
        date: e.date as Date,
        label: e.label,
        type: e.type,
        item: e.item,
      })),
      // Uzupełnienie: projekty w toku (starsza data — trafią na koniec listy).
      ...keyInProgress.map((it) => ({
        itemId: it.id,
        kind: it.kind,
        title: it.title,
        date: new Date(Math.min(it.documentDate?.getTime() ?? 0, now.getTime() - KEY_ACTS_WINDOW_DAYS * DAY)),
        label: it.stage ?? "W toku",
        type: "stage" as string | null,
        item: it,
      })),
    ],
    { limit: 8, maxRegulations: 2 },
  ).map((c) => ({
    id: c.itemId,
    title: c.title,
    kind: c.item.kind,
    status: c.item.status,
    source: c.item.source,
    label: c.label,
    // Historia ze źródła (null/source) to w tym miejscu etap procesu.
    eventType: c.type === "status" ? "status" : "stage",
    date: c.date,
    recent: c.date.getTime() > now.getTime() - KEY_ACTS_WINDOW_DAYS * DAY,
    domains: c.item.domains.map((d) => d.domain),
  }));

  // ── Nadchodzące posiedzenia komisji: 14 dni; gdy mało — kolejne terminy ──
  const horizon = today.getTime() + UPCOMING_DAYS * DAY;
  const inHorizon = upcoming.filter((s) => s.date && s.date.getTime() < horizon);
  const upcomingSittings = (inHorizon.length >= 6 ? inHorizon : upcoming).slice(0, 16);

  // ── Kanały (konstelacja) ──
  const counts = new Map<ChannelId, number>();
  for (const row of bySource) {
    const ch = channelForSource(row.source);
    if (ch) counts.set(ch.id, (counts.get(ch.id) ?? 0) + row._count._all);
  }
  counts.set("KOMISJE", sittingsCount);

  // Dz.U. i M.P. to akty ELI importowane ze źródła SEJM — liczymy je osobno,
  // a Sejm = procesy legislacyjne. Platformy social media — po polu `platform`.
  const [eliMp, eliDu, plenaryStatements, byPlatform] = await Promise.all([
    prisma.monitoringItem.count({ where: and({ source: "SEJM", kind: "AKT_MP" }) }),
    prisma.monitoringItem.count({ where: and({ source: "SEJM", externalId: { startsWith: "sejm-eli" }, NOT: { kind: "AKT_MP" } }) }),
    prisma.statement.count({ where: { source: "PLENARY" } }),
    prisma.monitoringItem.groupBy({ by: ["platform"], where: and({ source: "SOCIAL" }), _count: { _all: true } }),
  ]);
  if (eliMp + eliDu > 0) {
    counts.set("SEJM", Math.max(0, (counts.get("SEJM") ?? 0) - eliMp - eliDu));
    counts.set("MP", eliMp);
    counts.set("DZU", eliDu);
  }
  if (scope.all && plenaryStatements > 0) counts.set("POSIEDZENIA", plenaryStatements);
  for (const row of byPlatform) {
    const base = (row.platform ?? "").split(":").pop() ?? "";
    const ch = channelForSource(base);
    if (ch && ch.group === "social") counts.set(ch.id, (counts.get(ch.id) ?? 0) + row._count._all);
  }
  const live = new Map<ChannelId, boolean>();
  for (const log of lastLogs) {
    const ch = channelForSource(log.source);
    if (ch) live.set(ch.id, log.status === "success");
  }
  const channels: ChannelStat[] = CHANNEL_ORDER.map((id) => ({
    id,
    count: counts.get(id) ?? 0,
    live: id === "KOMISJE" ? committeesCount > 0 : (live.get(id) ?? null),
  }));

  // ── KPI + trendy 14 dni ──
  const newTrend = bucketByDay(recentItemDates.map((r) => r.createdAt), TREND_DAYS, now);
  const changeTrend = bucketByDay(recentEventDates.map((r) => r.createdAt), TREND_DAYS, now);
  const mediaTrend = bucketByDay(
    recentItemDates.filter((r) => r.source === "MEDIA").map((r) => r.createdAt),
    TREND_DAYS,
    now,
  );
  // Posiedzenia — tygodniowo (8 tygodni, bieżący na końcu).
  const sittingWeeks = new Array<number>(8).fill(0);
  const firstWeek = weekStart.getTime() - 7 * 7 * DAY;
  for (const s of sittingDates) {
    if (!s.date) continue;
    const idx = Math.floor((startOfWeek(s.date).getTime() - firstWeek) / (7 * DAY));
    if (idx >= 0 && idx < 8) sittingWeeks[idx] += 1;
  }
  const weekFmt = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short" });
  const weekLabels = sittingWeeks.map((_, i) => `tydz. od ${weekFmt.format(new Date(firstWeek + i * 7 * DAY))}`);

  const kpis = {
    newToday: newTrend[newTrend.length - 1],
    newWeek: newTrend.slice(-7).reduce((a, b) => a + b, 0),
    changesWeek: changeTrend.slice(-7).reduce((a, b) => a + b, 0),
    sittingsThisWeek: sittingWeeks[sittingWeeks.length - 1],
    mediaWeek: mediaTrend.slice(-7).reduce((a, b) => a + b, 0),
    mediaTotal: counts.get("MEDIA") ?? 0,
    newTrend,
    changeTrend,
    mediaTrend,
    sittingWeeks,
    weekLabels,
    dayLabels: dayLabels(TREND_DAYS, now),
  };

  // ── „Co się zmieniło” — wspólna oś czasu kanałów ──
  const timeline: TimelineEntry[] = [
    ...events.map((e) => ({
      id: `e-${e.id}`,
      channel: e.item.source,
      kind: "zmiana" as const,
      eventType: e.type,
      label: e.label,
      title: e.item.title,
      href: `/monitoring/${e.item.id}`,
      date: e.date ?? e.createdAt,
      domains: e.item.domains.map(({ domain }) => ({
        id: domain.id,
        name: domain.name,
        color: domain.color,
        slug: domain.slug,
      })),
    })),
    ...recentSittings
      .slice(0, 4)
      .filter((s) => s.date)
      .map((s) => ({
        id: `s-${s.id}`,
        channel: "KOMISJE" as ChannelId,
        kind: "posiedzenie" as const,
        eventType: null,
        label: `Posiedzenie nr ${s.number}`,
        title: s.committee.name,
        href: `/komisje/${s.committee.code}`,
        date: s.date as Date,
        domains: [],
      })),
  ]
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .slice(0, 10);

  const newByDomain = new Map(domainNew.map((d) => [d.domainId, d._count._all]));
  const domainTotals = Object.fromEntries(domains.map((d) => [d.slug, d._count.items]));
  const domainCards = domains
    .filter((d) => domainSlugs.length === 0 || domainSlugs.includes(d.slug))
    .map((d) => ({
    id: d.id,
    slug: d.slug,
    name: d.name,
    color: d.color,
    icon: d.icon,
    description: d.description,
    total: d._count.items,
    newWeek: newByDomain.get(d.id) ?? 0,
    latest: d.items.map((x) => x.item),
  }));

  return {
    totalItems,
    channels,
    activeChannels: channels.filter((c) => c.count > 0).length,
    committeesCount,
    kpis,
    timeline,
    upcoming: upcomingSittings,
    upcomingInHorizon: inHorizon.length,
    recentSittings,
    keyActs,
    domains: domainCards,
    domainTotals,
    filtered: domainSlugs.length > 0,
    lastSync: lastLogs[0]?.startedAt ?? null,
  };
}

export type Overview = Awaited<ReturnType<typeof getOverview>>;
