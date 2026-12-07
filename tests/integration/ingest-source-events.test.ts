import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectorOptions, ConnectorResult, NormalizedItem } from "../../src/lib/types";
import { createDomain, hasTestDb, prisma, resetDb } from "./helpers";

// Konektor Sejmu podmieniony — sprawdzamy zapis historii ze źródła, pozycje częściowe,
// ochronę danych na żywo przed danymi przykładowymi i okno importu przyrostowego.
const sejmMock = vi.hoisted(() => ({
  result: { items: [], isFallback: false } as ConnectorResult,
  calls: [] as ConnectorOptions[],
}));
vi.mock("../../src/lib/connectors/sejm", () => ({
  fetchSejmItems: async (opts: ConnectorOptions) => {
    sejmMock.calls.push(opts);
    return structuredClone(sejmMock.result);
  },
}));

const { ingestSource } = await import("../../src/lib/ingest");

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

function processItem(overrides: Partial<NormalizedItem> = {}): NormalizedItem {
  return {
    externalId: "sejm-process-10-3144",
    kind: "PROJEKT",
    status: "W_TOKU",
    title: "Rządowy projekt ustawy o zmianie ustawy o działalności leczniczej",
    stage: "I czytanie w komisjach (07.10.2026)",
    summary: "Projekt dotyczy jawności konkursów. Druk nr 3144.",
    url: "https://www.sejm.gov.pl/Sejm10.nsf/PrzebiegProc.xsp?nr=3144",
    textUrl: "https://api.sejm.gov.pl/sejm/term10/prints/3144/3144.pdf",
    documentDate: d("2026-09-23"),
    domainSlugs: ["zdrowie-i-farmacja"],
    events: [
      { label: "Projekt wpłynął do Sejmu", date: d("2026-09-23") },
      { label: "I czytanie w komisjach", date: d("2026-10-07") },
    ],
    partial: false,
    ...overrides,
  };
}

describe.skipIf(!hasTestDb)("import — historia etapów ze źródła", () => {
  beforeEach(async () => {
    await resetDb();
    await createDomain("zdrowie-i-farmacja");
    sejmMock.calls = [];
  });

  it("zapisuje etapy idempotentnie, z datą zdarzenia jako createdAt dla nowej pozycji", async () => {
    sejmMock.result = { items: [processItem()], isFallback: false };
    await ingestSource("SEJM");
    await ingestSource("SEJM", { full: true });

    const item = await prisma.monitoringItem.findFirstOrThrow({ include: { events: true } });
    expect(item.textUrl).toBe("https://api.sejm.gov.pl/sejm/term10/prints/3144/3144.pdf");
    const labels = item.events.map((e) => e.label).sort();
    expect(labels).toEqual([
      "I czytanie w komisjach",
      "Nowa pozycja w monitoringu: I czytanie w komisjach (07.10.2026)",
      "Projekt wpłynął do Sejmu",
    ]);
    const start = item.events.find((e) => e.label === "Projekt wpłynął do Sejmu")!;
    expect(start.createdAt.toISOString()).toBe("2026-09-23T00:00:00.000Z");
  });

  it("nowy etap w źródle dopisuje jedno zdarzenie (bez dublowania alertem zmiany etapu)", async () => {
    sejmMock.result = { items: [processItem()], isFallback: false };
    await ingestSource("SEJM");

    const next = processItem({
      stage: "II czytanie na posiedzeniu Sejmu (20.10.2026)",
      events: [
        ...processItem().events!,
        { label: "II czytanie na posiedzeniu Sejmu", date: d("2026-10-20") },
      ],
    });
    sejmMock.result = { items: [next], isFallback: false };
    await ingestSource("SEJM", { full: true });

    const events = await prisma.itemEvent.findMany({ orderBy: { createdAt: "desc" } });
    expect(events).toHaveLength(4);
    expect(events[0].label).toBe("II czytanie na posiedzeniu Sejmu");
    const item = await prisma.monitoringItem.findFirstOrThrow();
    expect(item.stage).toBe("II czytanie na posiedzeniu Sejmu (20.10.2026)");
  });

  it("pozycja częściowa (bez szczegółów) nie nadpisuje statusu, etapu, opisu ani linku", async () => {
    sejmMock.result = { items: [processItem()], isFallback: false };
    await ingestSource("SEJM");

    sejmMock.result = {
      items: [
        processItem({
          partial: true,
          status: "NIEZNANY",
          stage: undefined,
          summary: undefined,
          textUrl: undefined,
          events: undefined,
          title: "Rządowy projekt ustawy o zmianie ustawy o działalności leczniczej (nowy tytuł)",
        }),
      ],
      isFallback: false,
    };
    await ingestSource("SEJM", { full: true });

    const item = await prisma.monitoringItem.findFirstOrThrow();
    expect(item.title).toMatch(/nowy tytuł/);
    expect(item.status).toBe("W_TOKU");
    expect(item.stage).toBe("I czytanie w komisjach (07.10.2026)");
    expect(item.summary).toContain("Druk nr 3144");
    expect(item.textUrl).not.toBeNull();
    expect(await prisma.itemEvent.count()).toBe(3);
  });

  it("dane przykładowe nie są zapisywane, gdy źródło ma już dane na żywo", async () => {
    sejmMock.result = { items: [processItem()], isFallback: false };
    await ingestSource("SEJM");
    sejmMock.result = {
      items: [processItem({ externalId: "sejm-process-10-demo-1" })],
      isFallback: true,
      errorMessage: "timeout",
    };
    const res = await ingestSource("SEJM");
    expect(res.itemsNew + res.itemsUpdated).toBe(0);
    expect(await prisma.monitoringItem.count()).toBe(1);
    const log = await prisma.ingestionLog.findFirstOrThrow({ orderBy: { startedAt: "desc" } });
    expect(log.status).toBe("fallback");
  });

  it("pierwszy import jest pełny, kolejny przyrostowy od startu ostatniego udanego", async () => {
    sejmMock.result = { items: [processItem()], isFallback: false };
    const first = await ingestSource("SEJM");
    const second = await ingestSource("SEJM");
    expect(first.mode).toBe("full");
    expect(sejmMock.calls[0].since).toBeUndefined();
    expect(second.mode).toBe("incremental");
    const firstLog = await prisma.ingestionLog.findFirstOrThrow({ where: { mode: "full" } });
    expect(sejmMock.calls[1].since?.getTime()).toBe(firstLog.startedAt.getTime());

    // Ostrzeżenie częściowej awarii nie zmienia statusu „success” (dane są na żywo).
    sejmMock.result = { items: [processItem()], isFallback: false, errorMessage: "ELI MP/2025: HTTP 500" };
    await ingestSource("SEJM");
    const last = await prisma.ingestionLog.findFirstOrThrow({ orderBy: { startedAt: "desc" } });
    expect(last.status).toBe("success");
    expect(last.errorMessage).toBe("ELI MP/2025: HTTP 500");
  });
});
