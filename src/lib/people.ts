/**
 * Katalog „Ludzie” — lekkie, stronicowane zapytania tylko-do-odczytu dla
 * /ludzie (posłowie z filtrami, kluby, komisje z numerami telefonów i
 * składem wybranej komisji). Dane publiczne z API Sejmu — jak
 * `getPeopleOverview` w `sejm/queries.ts` (zakres jak dla wszystkich
 * zalogowanych), ale bez wczytywania wszystkich składów naraz.
 */
import "server-only";
import { prisma } from "./db";
import type { Prisma } from "../generated/prisma/client";
import type { Viewer } from "./queries";

export const PEOPLE_PAGE_SIZE = 30;

export type PeopleFilters = {
  q?: string;
  club?: string;
  committee?: string;
  showInactive?: boolean;
  page?: number;
};

export async function getPeopleDirectory(viewer: Viewer, filters: PeopleFilters = {}) {
  void viewer;
  const page = Math.max(1, filters.page ?? 1);
  const where: Prisma.MpWhereInput = {
    AND: [
      filters.showInactive ? {} : { active: true },
      filters.club ? { club: filters.club } : {},
      filters.committee ? { committees: { some: { committee: { code: filters.committee } } } } : {},
      filters.q
        ? {
            OR: [
              { firstLastName: { contains: filters.q, mode: "insensitive" } },
              { districtName: { contains: filters.q, mode: "insensitive" } },
            ],
          }
        : {},
    ],
  };

  const [total, mps, clubs, committees, activeMps, allMps] = await Promise.all([
    prisma.mp.count({ where }),
    prisma.mp.findMany({
      where,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      skip: (page - 1) * PEOPLE_PAGE_SIZE,
      take: PEOPLE_PAGE_SIZE,
      select: {
        sejmId: true,
        firstLastName: true,
        club: true,
        districtNum: true,
        districtName: true,
        email: true,
        active: true,
        _count: { select: { committees: true } },
      },
    }),
    prisma.club.findMany({ orderBy: [{ membersCount: "desc" }, { code: "asc" }] }),
    prisma.committee.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { code: true, name: true, type: true, phone: true, _count: { select: { members: true } } },
    }),
    prisma.mp.count({ where: { active: true } }),
    prisma.mp.count(),
  ]);

  return {
    total,
    page,
    pages: Math.max(1, Math.ceil(total / PEOPLE_PAGE_SIZE)),
    mps,
    clubs,
    committees,
    activeMps,
    /** Wszyscy posłowie w bazie (0 = katalog jeszcze niepobrany → pusty stan z importem). */
    allMps,
  };
}

/** Skład jednej komisji (rozwijany na żądanie w zakładce „Komisje”). */
export async function getCommitteeMembers(viewer: Viewer, code: string) {
  void viewer;
  return prisma.committee.findFirst({
    where: { code, active: true },
    select: {
      code: true,
      name: true,
      phone: true,
      members: {
        select: { function: true, club: true, mp: { select: { sejmId: true, firstLastName: true, email: true } } },
        orderBy: [{ function: { sort: "asc", nulls: "last" } }, { mp: { lastName: "asc" } }],
      },
    },
  });
}
