import { prisma } from "./db";
import { fetchSejmItems } from "./connectors/sejm";
import { fetchRclItems } from "./connectors/rcl";
import { fetchEurLexItems } from "./connectors/eurlex";
import { fetchKomisje } from "./connectors/komisje";
import { dayKey } from "./connectors/dates";
import { envInt } from "./connectors/http";
import { STATUS_LABEL } from "./labels";
import type { ConnectorOptions, ConnectorResult, NormalizedEvent, NormalizedItem } from "./types";
import type { SourceType } from "../generated/prisma/client";

const CONNECTORS: Record<SourceType, (opts: ConnectorOptions) => Promise<ConnectorResult>> = {
  SEJM: fetchSejmItems,
  RCL: fetchRclItems,
  EUR_LEX: fetchEurLexItems,
  MEDIA: async () => ({ items: [], isFallback: true, errorMessage: "Monitoring mediów: etap kolejny" }),
  SOCIAL: async () => ({ items: [], isFallback: true, errorMessage: "Social media: obsługiwane przez ingestMedia() (src/lib/media/ingest.ts)" }),
};

export type IngestMode = "full" | "incremental";

export type IngestOptions = {
  /** Wymuś pełny import (bez okna przyrostowego). */
  full?: boolean;
};

/**
 * Okno importu przyrostowego: od startu ostatniego udanego importu źródła.
 * Pełny import, gdy go wymuszono, gdy nie było jeszcze udanego importu albo gdy
 * ostatni pełny import jest starszy niż INGEST_FULL_REFRESH_HOURS (domyślnie 24 h) —
 * okresowy pełny przebieg wyrównuje ewentualne luki (np. zmiany bez `changeDate`).
 */
export async function resolveIngestWindow(
  source: SourceType,
  opts: IngestOptions = {},
  now = new Date(),
): Promise<{ mode: IngestMode; since?: Date }> {
  if (opts.full) return { mode: "full" };
  const refreshMs = envInt("INGEST_FULL_REFRESH_HOURS", 24) * 3_600_000;
  const [lastSuccess, lastFull] = await Promise.all([
    // connector: null — tylko import legislacyjny (SEJM ma też wpisy "sejm-records"/"sejm-people"/"komisje",
    // które nie mogą przesuwać okna przyrostowego procesów legislacyjnych).
    prisma.ingestionLog.findFirst({
      where: { source, status: "success", connector: null },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true },
    }),
    prisma.ingestionLog.findFirst({
      where: { source, status: "success", mode: "full", connector: null },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true },
    }),
  ]);
  if (!lastSuccess || !lastFull || now.getTime() - lastFull.startedAt.getTime() > refreshMs) {
    return { mode: "full" };
  }
  return { mode: "incremental", since: lastSuccess.startedAt };
}

type DomainCache = Map<string, string>;

async function loadDomainIds(): Promise<DomainCache> {
  const domains = await prisma.domain.findMany({ select: { id: true, slug: true } });
  return new Map(domains.map((d) => [d.slug, d.id]));
}

function eventKey(label: string, date?: Date | null): string {
  return `${label}|${dayKey(date)}`;
}

/**
 * Zapisuje brakujące zdarzenia ze źródła (idempotentnie: klucz = etykieta + dzień).
 * Dla nowej pozycji zdarzenia historyczne dostają `createdAt` = data zdarzenia, żeby
 * strona alertów (sortowana po `createdAt`) nie zalała się historią przy pierwszym imporcie.
 * Zwraca liczbę dopisanych zdarzeń.
 */
async function syncSourceEvents(itemId: string, events: NormalizedEvent[], isNewItem: boolean, now: Date) {
  const existing = await prisma.itemEvent.findMany({
    where: { itemId },
    select: { label: true, date: true },
  });
  const known = new Set(existing.map((e) => eventKey(e.label, e.date)));
  const missing: NormalizedEvent[] = [];
  for (const e of events) {
    const key = eventKey(e.label, e.date);
    if (known.has(key)) continue;
    known.add(key);
    missing.push(e);
  }
  if (missing.length === 0) return 0;
  await prisma.itemEvent.createMany({
    data: missing.map((e) => ({
      itemId,
      label: e.label,
      type: "source",
      date: e.date ?? null,
      createdAt: isNewItem && e.date && e.date < now ? e.date : now,
    })),
  });
  return missing.length;
}

async function upsertItem(
  source: SourceType,
  item: NormalizedItem,
  isFallback: boolean,
  domainIds: DomainCache,
) {
  const now = new Date();
  const domainIdList = [...new Set(item.domainSlugs)]
    .map((slug) => domainIds.get(slug))
    .filter((id): id is string => Boolean(id));

  const existing = await prisma.monitoringItem.findUnique({
    where: { source_externalId: { source, externalId: item.externalId } },
    select: { id: true, status: true, stage: true },
  });

  const raw = item.raw ? JSON.stringify(item.raw) : undefined;
  const common = {
    kind: item.kind,
    title: item.title,
    institution: item.institution,
    url: item.url,
    documentDate: item.documentDate,
    publishedAt: item.publishedAt,
    isFallback,
  };
  // Pozycja częściowa (tylko z listy, bez szczegółów) nie nadpisuje bogatszych danych
  // zapisanych wcześniej: statusu, etapu, opisu, linku do tekstu ani surowego JSON-a.
  const detailed = {
    status: item.status,
    stage: item.stage ?? null,
    summary: item.summary ?? null,
    textUrl: item.textUrl ?? null,
    raw,
  };

  const saved = existing
    ? await prisma.monitoringItem.update({
        where: { id: existing.id },
        data: item.partial ? common : { ...common, ...detailed },
        select: { id: true },
      })
    : await prisma.monitoringItem.create({
        data: { source, externalId: item.externalId, ...common, ...detailed },
        select: { id: true },
      });

  // Odśwież tagi dziedzin (na wypadek zmiany klasyfikacji przy kolejnym imporcie)
  await prisma.itemDomain.deleteMany({ where: { itemId: saved.id } });
  if (domainIdList.length > 0) {
    await prisma.itemDomain.createMany({
      data: domainIdList.map((domainId) => ({ itemId: saved.id, domainId })),
    });
  }

  // Historia ze źródła (etapy procesu, ogłoszenie aktu) — idempotentnie.
  const addedEvents =
    !item.partial && item.events?.length ? await syncSourceEvents(saved.id, item.events, !existing, now) : 0;

  // Alerty zmian: logujemy zdarzenie, gdy pozycja jest nowa albo zmienił się
  // jej etap/status względem poprzedniego importu — zasila to stronę /alerty.
  // Gdy zmianę opisują już nowe zdarzenia ze źródła, nie dublujemy jej.
  if (!existing) {
    await prisma.itemEvent.create({
      data: {
        itemId: saved.id,
        // Krótka etykieta — „nowość” pokazuje znaczek w UI (type "new").
        label: item.stage || "Dodano do monitoringu",
        type: "new",
        date: now,
        createdAt: now,
      },
    });
  } else if (item.partial || addedEvents > 0) {
    // brak dodatkowego alertu
  } else if (item.stage && item.stage !== existing.stage) {
    await prisma.itemEvent.create({
      data: { itemId: saved.id, label: item.stage, type: "stage", date: now },
    });
  } else if (item.status !== existing.status) {
    await prisma.itemEvent.create({
      data: {
        itemId: saved.id,
        label: STATUS_LABEL[item.status],
        type: "status",
        date: now,
      },
    });
  }

  return !existing;
}

export async function ingestSource(source: SourceType, opts: IngestOptions = {}) {
  const startedAt = new Date();
  const window = await resolveIngestWindow(source, opts, startedAt);
  const result = await CONNECTORS[source]({ since: window.since });

  let itemsNew = 0;
  let itemsUpdated = 0;

  // Dane przykładowe nie mogą nadpisać ani zaśmiecić prawdziwych danych źródła.
  const hasLiveData =
    result.isFallback &&
    (await prisma.monitoringItem.count({ where: { source, isFallback: false }, take: 1 })) > 0;

  if (!hasLiveData) {
    const domainIds = await loadDomainIds();
    for (const item of result.items) {
      const isNew = await upsertItem(source, item, result.isFallback, domainIds);
      if (isNew) itemsNew++;
      else itemsUpdated++;
    }
  }

  // Gdy źródło dało dane na żywo, usuwamy wcześniejsze dane przykładowe tego źródła.
  if (!result.isFallback && result.items.length > 0) {
    await prisma.monitoringItem.deleteMany({ where: { source, isFallback: true } });
  }

  await prisma.ingestionLog.create({
    data: {
      source,
      startedAt,
      finishedAt: new Date(),
      // "success" = dane na żywo (ewentualne ostrzeżenia częściowej awarii w errorMessage).
      status: result.isFallback ? "fallback" : "success",
      mode: window.mode,
      itemsFound: result.items.length,
      itemsNew,
      itemsUpdated,
      errorMessage: result.errorMessage,
    },
  });

  return { source, ...result, mode: window.mode, itemsNew, itemsUpdated };
}

export async function ingestAll(opts: IngestOptions = {}) {
  const sources: SourceType[] = ["SEJM", "RCL", "EUR_LEX"];
  const results = [];
  for (const source of sources) {
    results.push(await ingestSource(source, opts));
  }
  const komisje = await ingestKomisje();
  return { results, komisje };
}

/** Wpis w IngestionLog dla importu komisji (widoczny na /panel-admina/stan-danych). */
async function logKomisje(startedAt: Date, status: string, committees: number, sittings: number, errorMessage?: string) {
  await prisma.ingestionLog.create({
    data: {
      source: "SEJM",
      connector: "komisje",
      startedAt,
      finishedAt: new Date(),
      status,
      itemsFound: committees,
      itemsNew: sittings,
      errorMessage: errorMessage ?? null,
    },
  });
}

export async function ingestKomisje() {
  const startedAt = new Date();
  // Prawdziwe komisje z bazy (np. z importu posłów i składów) — zapas, gdy API odrzuci listę komisji.
  const known = await prisma.committee.findMany({ where: { isFallback: false } });
  const result = await fetchKomisje({
    knownCommittees: known.map((c) => ({
      code: c.code,
      name: c.name,
      nameGenitive: c.nameGenitive ?? undefined,
      type: c.type ?? undefined,
      scope: c.scope ?? undefined,
      phone: c.phone ?? undefined,
      active: c.active,
    })),
  });

  // Dane przykładowe nie nadpisują prawdziwych komisji zapisanych wcześniej.
  if (result.isFallback && known.length > 0) {
    await logKomisje(startedAt, "fallback", 0, 0, result.errorMessage);
    return {
      committees: 0,
      sittings: 0,
      isFallback: true,
      errorMessage: result.errorMessage,
    };
  }

  const committeeIds = new Map<string, string>();
  for (const c of result.committees) {
    const data = {
      name: c.name,
      nameGenitive: c.nameGenitive,
      type: c.type,
      scope: c.scope,
      phone: c.phone,
      active: c.active,
      isFallback: result.isFallback,
    };
    const saved = await prisma.committee.upsert({
      where: { code: c.code },
      create: { code: c.code, ...data },
      update: data,
      select: { id: true },
    });
    committeeIds.set(c.code, saved.id);
  }

  let sittings = 0;
  for (const s of result.sittings) {
    const committeeId = committeeIds.get(s.committeeCode);
    if (!committeeId) continue;
    const data = { date: s.date, agenda: s.agenda, remoteUrl: s.remoteUrl, isFallback: result.isFallback };
    await prisma.committeeSitting.upsert({
      where: { committeeId_number: { committeeId, number: s.number } },
      create: { committeeId, number: s.number, ...data },
      update: data,
    });
    sittings++;
  }

  await logKomisje(startedAt, result.isFallback ? "fallback" : "success", result.committees.length, sittings, result.errorMessage);

  return {
    committees: result.committees.length,
    sittings,
    isFallback: result.isFallback,
    errorMessage: result.errorMessage,
  };
}
