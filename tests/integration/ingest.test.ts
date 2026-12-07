import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectorResult, NormalizedItem } from "../../src/lib/types";
import { createDomain, hasTestDb, prisma, resetDb } from "./helpers";

// Konektory są podmienione — test sprawdza logikę zapisu (upsert, tagi, zdarzenia), nie sieć.
const sejmMock = vi.hoisted(() => ({ result: { items: [], isFallback: false } as ConnectorResult }));
vi.mock("../../src/lib/connectors/sejm", () => ({
  fetchSejmItems: async () => structuredClone(sejmMock.result),
}));

const { ingestSource } = await import("../../src/lib/ingest");
const { withAdvisoryLock } = await import("../../src/lib/ingest-lock");

function item(externalId: string, overrides: Partial<NormalizedItem> = {}): NormalizedItem {
  return {
    externalId,
    kind: "USTAWA",
    status: "W_TOKU",
    title: `Projekt ustawy ${externalId}`,
    stage: "I czytanie",
    url: `https://example.test/${externalId}`,
    documentDate: new Date("2026-11-20"),
    domainSlugs: ["energetyka"],
    ...overrides,
  };
}

describe.skipIf(!hasTestDb)("import danych (ingestSource) — idempotencja i zdarzenia", () => {
  beforeAll(async () => {
    await resetDb();
  });

  beforeEach(async () => {
    await resetDb();
    await createDomain("energetyka");
    await createDomain("zdrowie");
  });

  it("pierwszy import tworzy pozycje, tagi dziedzin i zdarzenia „Nowa pozycja”", async () => {
    sejmMock.result = { items: [item("A"), item("B", { domainSlugs: ["zdrowie", "energetyka"] })], isFallback: false };

    const result = await ingestSource("SEJM");

    expect(result.itemsNew).toBe(2);
    expect(result.itemsUpdated).toBe(0);
    expect(await prisma.monitoringItem.count()).toBe(2);
    expect(await prisma.itemDomain.count()).toBe(3);
    const events = await prisma.itemEvent.findMany();
    expect(events).toHaveLength(2);
    expect(events.every((e) => e.label.startsWith("Nowa pozycja w monitoringu"))).toBe(true);
    expect(await prisma.ingestionLog.count({ where: { source: "SEJM", status: "success" } })).toBe(1);
  });

  it("ponowny import tych samych danych nie duplikuje pozycji ani zdarzeń", async () => {
    sejmMock.result = { items: [item("A"), item("B")], isFallback: false };
    await ingestSource("SEJM");
    const second = await ingestSource("SEJM");

    expect(second.itemsNew).toBe(0);
    expect(second.itemsUpdated).toBe(2);
    expect(await prisma.monitoringItem.count()).toBe(2);
    expect(await prisma.itemEvent.count()).toBe(2);
    expect(await prisma.itemDomain.count()).toBe(2);
    expect(await prisma.ingestionLog.count()).toBe(2);
  });

  it("zmiana etapu lub statusu tworzy zdarzenie, a zmiana klasyfikacji aktualizuje tagi", async () => {
    sejmMock.result = { items: [item("A"), item("B")], isFallback: false };
    await ingestSource("SEJM");

    sejmMock.result = {
      items: [
        item("A", { stage: "II czytanie" }),
        item("B", { status: "PRZYJETY", domainSlugs: ["zdrowie"] }),
      ],
      isFallback: false,
    };
    await ingestSource("SEJM");

    const a = await prisma.monitoringItem.findUniqueOrThrow({
      where: { source_externalId: { source: "SEJM", externalId: "A" } },
      include: { events: { orderBy: { createdAt: "asc" } } },
    });
    expect(a.events.map((e) => e.label)).toEqual(["Nowa pozycja w monitoringu: I czytanie", "II czytanie"]);

    const b = await prisma.monitoringItem.findUniqueOrThrow({
      where: { source_externalId: { source: "SEJM", externalId: "B" } },
      include: { events: { orderBy: { createdAt: "asc" } }, domains: { include: { domain: true } } },
    });
    expect(b.status).toBe("PRZYJETY");
    expect(b.events.at(-1)?.label).toMatch(/^Zmiana statusu:/);
    expect(b.domains.map((d) => d.domain.slug)).toEqual(["zdrowie"]);
  });

  it("dane zastępcze (fallback) są oznaczane i logowane jako fallback", async () => {
    sejmMock.result = { items: [item("A")], isFallback: true, errorMessage: "timeout" };
    await ingestSource("SEJM");
    const saved = await prisma.monitoringItem.findFirstOrThrow();
    expect(saved.isFallback).toBe(true);
    const log = await prisma.ingestionLog.findFirstOrThrow();
    expect(log.status).toBe("fallback");
    expect(log.errorMessage).toBe("timeout");
  });
});

describe.skipIf(!hasTestDb)("blokada importu (pg_try_advisory_lock)", () => {
  it("drugie równoległe wywołanie dostaje status busy, a po zakończeniu blokada jest zwolniona", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));

    const first = withAdvisoryLock(42_4242, async () => {
      await gate;
      return "pierwszy";
    });
    // Daj pierwszemu wywołaniu czas na założenie blokady.
    await new Promise((r) => setTimeout(r, 300));
    const second = await withAdvisoryLock(42_4242, async () => "drugi");
    expect(second).toEqual({ status: "busy" });

    release();
    await expect(first).resolves.toEqual({ status: "ran", result: "pierwszy" });
    await expect(withAdvisoryLock(42_4242, async () => "trzeci")).resolves.toEqual({
      status: "ran",
      result: "trzeci",
    });
  });

  it("blokada jest zwalniana także po błędzie w zadaniu", async () => {
    await expect(
      withAdvisoryLock(42_4243, async () => {
        throw new Error("awaria importu");
      }),
    ).rejects.toThrow("awaria importu");
    await expect(withAdvisoryLock(42_4243, async () => "ok")).resolves.toEqual({ status: "ran", result: "ok" });
  });
});
