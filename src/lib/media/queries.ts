/**
 * Warstwa dostępu do danych (DAL) dla monitoringu mediów — strona /media.
 *
 * Zakres widoczności jak w `src/lib/queries.ts` (resolveAccessScope):
 *  - ADMIN / AGENCY — wszystkie wzmianki,
 *  - CLIENT — wzmianki otagowane dziedzinami jego klienta ORAZ wzmianki trafiające
 *    we frazy obserwowane przypisane do jego klienta (WatchPhrase.clientId),
 *  - brak klienta / nieznana rola — nic.
 * Filtry użytkownika są łączone przez AND — nie mogą poszerzyć zakresu.
 */
import { z } from "zod";
import { prisma } from "../db";
import type { Prisma } from "../../generated/prisma/client";
import {
  buildSearchWhere,
  domainFilterWhere,
  itemScopeWhere,
  resolveAccessScope,
  type AccessScope,
  type Viewer,
} from "../queries";
import { isStaffRole } from "../roles";
import { firstParam } from "../search-params";
import { watchLabel } from "../connectors/media/social";

export const MEDIA_PAGE_SIZE = 30;

/** Region wzmianek: Polska (domyślnie), UE (media unijne, zwykle EN) albo wszystkie. */
export type MediaRegion = "pl" | "eu" | "all";

export const MEDIA_REGION_PARAM: Record<MediaRegion, string | undefined> = { pl: undefined, eu: "ue", all: "wszystkie" };

export type MediaFilters = {
  source?: "MEDIA" | "SOCIAL";
  /** Domyślnie "pl" — polskie media są regionem podstawowym. */
  region?: MediaRegion;
  /** Platforma lub grupa platform ("rss" obejmuje "rss:rp", "rss:dgp"…). */
  platform?: string;
  domainSlug?: string;
  /** Globalny filtr branż (ciasteczko); `domainSlug` z URL ma pierwszeństwo. */
  domainSlugs?: string[];
  q?: string;
  phrase?: string;
  from?: Date;
  to?: Date;
  page: number;
};

const dateParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .transform((s) => new Date(`${s}T00:00:00Z`))
  .refine((d) => !Number.isNaN(d.getTime()));

function parseRegion(v: string | undefined): MediaRegion {
  const r = v?.toLowerCase();
  if (r === "ue" || r === "eu") return "eu";
  if (r === "wszystkie" || r === "all") return "all";
  return "pl";
}

/** Parametry /media (?typ=&region=&platforma=&dziedzina=&q=&fraza=&od=&do=&strona=). Niepoprawne wartości są pomijane. */
export function parseMediaSearchParams(sp: Record<string, string | string[] | undefined>): MediaFilters {
  const typ = firstParam(sp.typ)?.toUpperCase();
  const platform = firstParam(sp.platforma)?.toLowerCase();
  const from = dateParam.safeParse(firstParam(sp.od));
  const to = dateParam.safeParse(firstParam(sp.do));
  const page = Number.parseInt(firstParam(sp.strona) ?? "1", 10);
  return {
    source: typ === "MEDIA" || typ === "SOCIAL" ? typ : undefined,
    region: parseRegion(firstParam(sp.region)),
    platform: platform && /^[a-z0-9:_.-]{1,60}$/.test(platform) ? platform : undefined,
    domainSlug: firstParam(sp.dziedzina)?.slice(0, 100),
    q: firstParam(sp.q)?.slice(0, 200),
    phrase: firstParam(sp.fraza)?.slice(0, 200),
    from: from.success ? from.data : undefined,
    // "do" włącznie — do końca wskazanego dnia.
    to: to.success ? new Date(to.data.getTime() + 86_400_000 - 1) : undefined,
    page: Number.isFinite(page) && page >= 1 && page <= 10_000 ? page : 1,
  };
}

/**
 * Frazy obserwowane klienta i etykiety jego pozycji nasłuchu social (rozszerzają jego zakres
 * widoczności w mediach — wzmianki z tymi etykietami w `matchedPhrases`).
 */
async function clientPhrases(viewer: Viewer): Promise<string[]> {
  if (viewer.role !== "CLIENT" || !viewer.clientId) return [];
  const where = { clientId: viewer.clientId, active: true, client: { active: true } };
  const [phrases, watches] = await Promise.all([
    prisma.watchPhrase.findMany({ where, select: { phrase: true } }),
    prisma.socialWatch.findMany({ where, select: { type: true, value: true } }),
  ]);
  return Array.from(new Set([...phrases.map((r) => r.phrase), ...watches.map((w) => watchLabel(w))]));
}

/** Warunek regionu: Polska obejmuje też wzmianki sprzed podziału (region null). */
export function regionWhere(region: MediaRegion | undefined): Prisma.MonitoringItemWhereInput | null {
  if (!region || region === "all") return null;
  if (region === "eu") return { region: "eu" };
  return { OR: [{ region: "pl" }, { region: null }] };
}

/** Warunek widoczności wzmianek medialnych (zawsze tylko source MEDIA/SOCIAL). */
export function mediaScopeWhere(scope: AccessScope, phrases: string[]): Prisma.MonitoringItemWhereInput {
  const base: Prisma.MonitoringItemWhereInput = { source: { in: ["MEDIA", "SOCIAL"] } };
  if (scope.all) return base;
  const or: Prisma.MonitoringItemWhereInput[] = [itemScopeWhere(scope)];
  if (phrases.length > 0) or.push({ matchedPhrases: { hasSome: phrases } });
  return { AND: [base, { OR: or }] };
}

export function platformWhere(platform: string): Prisma.MonitoringItemWhereInput {
  return { OR: [{ platform }, { platform: { startsWith: `${platform}:` } }] };
}

export function buildMediaWhere(
  filters: MediaFilters,
  scope: AccessScope,
  phrases: string[],
): Prisma.MonitoringItemWhereInput {
  const and: Prisma.MonitoringItemWhereInput[] = [mediaScopeWhere(scope, phrases)];
  if (filters.source) and.push({ source: filters.source });
  const byRegion = regionWhere(filters.region);
  if (byRegion) and.push(byRegion);
  if (filters.platform) and.push(platformWhere(filters.platform));
  const domain = domainFilterWhere(filters);
  if (domain) and.push(domain);
  if (filters.phrase) and.push({ matchedPhrases: { has: filters.phrase } });
  if (filters.q) {
    and.push({
      OR: [buildSearchWhere(filters.q), { author: { contains: filters.q, mode: "insensitive" } }],
    });
  }
  if (filters.from || filters.to) {
    and.push({ publishedAt: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } });
  }
  return { AND: and };
}

export async function getMediaItems(viewer: Viewer, filters: MediaFilters, pageSize = MEDIA_PAGE_SIZE) {
  const [scope, phrases] = await Promise.all([resolveAccessScope(viewer), clientPhrases(viewer)]);
  const where = buildMediaWhere(filters, scope, phrases);
  const take = Math.min(Math.max(pageSize, 1), 100);
  const [total, items] = await Promise.all([
    prisma.monitoringItem.count({ where }),
    prisma.monitoringItem.findMany({
      where,
      orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      skip: (filters.page - 1) * take,
      take,
      omit: { raw: true },
      include: {
        domains: {
          where: scope.all ? undefined : { domainId: { in: scope.domainIds } },
          include: { domain: { select: { slug: true, name: true, color: true } } },
        },
      },
    }),
  ]);
  return { items, total, page: filters.page, pages: Math.max(1, Math.ceil(total / take)) };
}

/** Platformy (z liczbą wzmianek) do filtra — w zakresie użytkownika. */
export async function getMediaPlatforms(viewer: Viewer) {
  const [scope, phrases] = await Promise.all([resolveAccessScope(viewer), clientPhrases(viewer)]);
  const rows = await prisma.monitoringItem.groupBy({
    by: ["platform"],
    where: mediaScopeWhere(scope, phrases),
    _count: { _all: true },
  });
  const groups = new Map<string, number>();
  for (const r of rows) {
    if (!r.platform) continue;
    const group = r.platform.split(":")[0];
    groups.set(group, (groups.get(group) ?? 0) + r._count._all);
  }
  return [...groups.entries()].sort((a, b) => b[1] - a[1]).map(([platform, count]) => ({ platform, count }));
}

/** Frazy do filtra: zespół — wszystkie aktywne; klient — tylko swoje. */
export async function getMediaPhraseOptions(viewer: Viewer): Promise<string[]> {
  if (isStaffRole(viewer.role)) {
    const [rows, watches] = await Promise.all([
      prisma.watchPhrase.findMany({ where: { active: true }, select: { phrase: true }, distinct: ["phrase"] }),
      prisma.socialWatch.findMany({ where: { active: true }, select: { type: true, value: true } }),
    ]);
    return Array.from(new Set([...rows.map((r) => r.phrase), ...watches.map((w) => watchLabel(w))])).sort((a, b) =>
      a.localeCompare(b, "pl"),
    );
  }
  return (await clientPhrases(viewer)).sort((a, b) => a.localeCompare(b, "pl"));
}

/** Ostatni przebieg każdego konektora mediów (z komunikatami) — tylko zespół agencji. */
export async function getMediaIngestionStatus(viewer: Viewer) {
  if (!isStaffRole(viewer.role)) return [];
  return prisma.ingestionLog.findMany({
    where: { source: { in: ["MEDIA", "SOCIAL"] }, platform: { not: null } },
    orderBy: { startedAt: "desc" },
    distinct: ["platform"],
    take: 40,
  });
}
