/**
 * Eksport wypowiedzi do zewnętrznego indeksu (wyszukiwanie hybrydowe / pgvector,
 * warstwa AI). Jednostką jest `Statement` (refType "statement", refId = id):
 *  - plenarne: jedna wypowiedź mówcy z dnia obrad (num 0 = przebieg posiedzenia
 *    prowadzony przez marszałka — długi, warto ciąć na akapity "\n\n"),
 *  - komisje: fragment oficjalnego zapisu posiedzenia komisji (num 0 = wstęp: skład, goście).
 *
 * Kursor: `seq` (rosnący, autoincrement). `sinceId` = id ostatniej przetworzonej
 * wypowiedzi. Zmiany treści istniejących wypowiedzi (np. dociągnięty tekst)
 * wyłapuje opcja `updatedSince`.
 */
import { prisma } from "../db";

export type IndexableStatement = {
  refType: "statement";
  refId: string;
  seq: number;
  source: "PLENARY" | "COMMITTEE";
  /** Tytuł kontekstu do wyświetlenia przy trafieniu */
  title: string;
  date: Date;
  speakerName: string;
  speakerFunction: string | null;
  club: string | null;
  mpSejmId: number | null;
  agendaItem: string | null;
  text: string;
  /** Oficjalne źródło (API Sejmu) */
  url: string;
  /** Strona w aplikacji */
  appPath: string;
  updatedAt: Date;
};

export type ListStatementsOptions = {
  take?: number;
  /** Tylko wypowiedzi zmienione od tej chwili (zamiast kursora seq) */
  updatedSince?: Date;
};

export async function listStatementsForIndexing(
  sinceId?: string | null,
  options: ListStatementsOptions = {},
): Promise<{ items: IndexableStatement[]; nextCursor: string | null }> {
  const take = Math.min(Math.max(options.take ?? 200, 1), 1000);
  let afterSeq = 0;
  if (sinceId) {
    const ref = await prisma.statement.findUnique({ where: { id: sinceId }, select: { seq: true } });
    afterSeq = ref?.seq ?? 0;
  }

  const rows = await prisma.statement.findMany({
    where: {
      text: { not: null },
      ...(options.updatedSince ? { updatedAt: { gte: options.updatedSince } } : { seq: { gt: afterSeq } }),
    },
    orderBy: options.updatedSince ? [{ updatedAt: "asc" }, { seq: "asc" }] : { seq: "asc" },
    take,
    include: {
      mp: { select: { sejmId: true } },
      plenaryDay: { select: { date: true, sitting: { select: { number: true, title: true } } } },
      committeeSitting: { select: { number: true, committee: { select: { code: true, name: true } } } },
    },
  });

  const items: IndexableStatement[] = rows.map((r) => {
    const day = r.date.toISOString().slice(0, 10);
    const title =
      r.source === "PLENARY"
        ? `${r.plenaryDay?.sitting.number ?? "?"}. posiedzenie Sejmu, ${day} — ${r.speakerName}`
        : `${r.committeeSitting?.committee.name ?? "Komisja"} (posiedzenie nr ${r.committeeSitting?.number ?? "?"}, ${day}) — ${r.speakerName}`;
    return {
      refType: "statement",
      refId: r.id,
      seq: r.seq,
      source: r.source,
      title,
      date: r.date,
      speakerName: r.speakerName,
      speakerFunction: r.speakerFunction,
      club: r.club,
      mpSejmId: r.mp?.sejmId ?? null,
      agendaItem: r.agendaItem,
      text: r.text ?? "",
      url: r.url,
      appPath: `/sejm/wypowiedz/${r.id}`,
      updatedAt: r.updatedAt,
    };
  });

  return { items, nextCursor: items.length ? items[items.length - 1].refId : null };
}
