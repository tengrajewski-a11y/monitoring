import { beforeAll, describe, expect, it } from "vitest";
import { createDomain, createItem, hasTestDb, prisma, resetDb } from "./helpers";
import {
  getCommitteeByCode,
  getDashboardStats,
  getDomains,
  getDomainsOverview,
  getIngestionLogs,
  getItemById,
  getItems,
  getRecentEvents,
  type Viewer,
} from "../../src/lib/queries";

describe.skipIf(!hasTestDb)("izolacja danych roli CLIENT", () => {
  const ids: Record<string, string> = {};
  let clientViewer: Viewer;
  let clientWithoutDomains: Viewer;
  let inactiveClientViewer: Viewer;
  const staff: Viewer = { role: "AGENCY", clientId: null };

  beforeAll(async () => {
    await resetDb();
    const energy = await createDomain("energetyka", { order: 1 });
    const health = await createDomain("zdrowie", { order: 2 });
    const hidden = await createDomain("ukryta", { order: 3, active: false });

    ids.energyOnly = (await createItem("E1", [energy.id])).id;
    ids.healthOnly = (await createItem("H1", [health.id])).id;
    ids.both = (await createItem("EH", [energy.id, health.id])).id;
    ids.untagged = (await createItem("U1", [])).id;
    ids.hiddenOnly = (await createItem("X1", [hidden.id])).id;

    const client = await prisma.client.create({
      data: { name: "Klient energetyczny", slug: "klient-e", domains: { create: [{ domainId: energy.id }, { domainId: hidden.id }] } },
    });
    const emptyClient = await prisma.client.create({ data: { name: "Bez dziedzin", slug: "klient-0" } });
    const inactiveClient = await prisma.client.create({
      data: { name: "Wyłączony", slug: "klient-off", active: false, domains: { create: [{ domainId: health.id }] } },
    });
    clientViewer = { role: "CLIENT", clientId: client.id };
    clientWithoutDomains = { role: "CLIENT", clientId: emptyClient.id };
    inactiveClientViewer = { role: "CLIENT", clientId: inactiveClient.id };

    await prisma.ingestionLog.create({ data: { source: "SEJM", status: "fallback", errorMessage: "sekretny błąd" } });
    await prisma.committee.create({
      data: { code: "ESK", name: "Komisja", sittings: { create: [{ number: 1, transcript: "Poufna transkrypcja agencji" }] } },
    });
  });

  it("personel widzi wszystkie pozycje", async () => {
    const items = await getItems(staff, {}, 100);
    expect(items).toHaveLength(5);
  });

  it("klient widzi tylko pozycje z aktywnych dziedzin swojego klienta", async () => {
    const items = await getItems(clientViewer, {}, 100);
    expect(items.map((i) => i.externalId).sort()).toEqual(["E1", "EH"]);
    // Na kartach pozycji nie widać tagów cudzych dziedzin.
    const both = items.find((i) => i.externalId === "EH")!;
    expect(both.domains.map((d) => d.domain.slug)).toEqual(["energetyka"]);
  });

  it("filtr dziedziny z URL nie poszerza zakresu klienta", async () => {
    const items = await getItems(clientViewer, { domainSlug: "zdrowie" }, 100);
    expect(items.map((i) => i.externalId)).toEqual(["EH"]);
  });

  it("szczegóły pozycji spoza zakresu zwracają null (IDOR)", async () => {
    expect(await getItemById(clientViewer, ids.healthOnly)).toBeNull();
    expect(await getItemById(clientViewer, ids.untagged)).toBeNull();
    expect(await getItemById(clientViewer, ids.hiddenOnly)).toBeNull();
    expect((await getItemById(clientViewer, ids.energyOnly))?.id).toBe(ids.energyOnly);
    expect((await getItemById(staff, ids.healthOnly))?.id).toBe(ids.healthOnly);
  });

  it("alerty, dziedziny i pulpit są ograniczone do zakresu klienta", async () => {
    const events = await getRecentEvents(clientViewer, {}, 100);
    expect(events.map((e) => e.item.externalId).sort()).toEqual(["E1", "EH"]);

    expect((await getDomains(clientViewer)).map((d) => d.slug)).toEqual(["energetyka"]);
    expect((await getDomainsOverview(clientViewer)).map((d) => d.slug)).toEqual(["energetyka"]);

    const stats = await getDashboardStats(clientViewer);
    expect(stats.totalItems).toBe(2);
    expect(stats.newThisWeek).toBe(2);
    expect(stats.bySource.SEJM).toBe(2);
    expect(stats.recentItems).toHaveLength(2);
    expect(stats.domains.map((d) => d.slug)).toEqual(["energetyka"]);
    expect(stats.lastLogs[0]).not.toHaveProperty("errorMessage");
  });

  it("klient bez dziedzin oraz wyłączony klient nie widzą niczego", async () => {
    for (const viewer of [clientWithoutDomains, inactiveClientViewer, { role: "CLIENT" as const, clientId: null }]) {
      expect(await getItems(viewer, {}, 100)).toHaveLength(0);
      expect(await getRecentEvents(viewer, {}, 100)).toHaveLength(0);
      expect((await getDashboardStats(viewer)).totalItems).toBe(0);
    }
  });

  it("klient nie widzi logów importu ani transkrypcji komisji", async () => {
    expect(await getIngestionLogs(clientViewer)).toEqual([]);
    expect(await getIngestionLogs(staff)).toHaveLength(1);

    const forClient = await getCommitteeByCode(clientViewer, "ESK");
    expect(forClient?.sittings[0].transcript).toBeNull();
    const forStaff = await getCommitteeByCode(staff, "ESK");
    expect(forStaff?.sittings[0].transcript).toBe("Poufna transkrypcja agencji");
  });
});
