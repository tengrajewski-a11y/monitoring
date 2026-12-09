import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDomain, createItem, hasTestDb, prisma, resetDb } from "./helpers";
import type { Viewer } from "../../src/lib/queries";
import type { JournalEntryInput } from "../../src/lib/journal/forms";
import {
  addMilestone,
  createJournalEntry,
  createProcess,
  createStakeholder,
  deleteAttachment,
  deleteJournalEntry,
  updateMilestone,
} from "../../src/lib/journal/mutations";
import {
  getAttachmentForViewer,
  getJournalEntries,
  getJournalEntry,
  getMilestoneTimeline,
  getProcess,
  getRecentJournal,
  getStakeholder,
  getStakeholders,
} from "../../src/lib/journal/queries";
import { getClientCard, getClientsOverview, searchForClient, resolveClientForViewer } from "../../src/lib/clients/card";
import { syncSearchRecord } from "../../src/lib/journal/search-sync";
import { indexPending } from "../../src/lib/search/indexer";
import { hybridSearch } from "../../src/lib/search/search";
import { resetSearchSchemaMemo } from "../../src/lib/search/schema-sql";
import { setEmbeddingProviderOverride } from "../../src/lib/search/embeddings";
import { JOURNAL_KIND, PROCESS_KIND, STAKEHOLDER_KIND } from "../../src/lib/search/adapters/journal";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, 1, 1]);

function file(name: string, data: Uint8Array, type = "image/jpeg") {
  return { name, type, size: data.byteLength, arrayBuffer: async () => data.slice().buffer };
}

function entryInput(over: Partial<JournalEntryInput> = {}): JournalEntryInput {
  return {
    type: "NOTATKA",
    title: "Wpis",
    body: null,
    occurredAt: new Date("2026-12-08T10:00:00Z"),
    place: null,
    links: [],
    tags: [],
    visibility: "AGENCY",
    domainIds: [],
    clientIds: [],
    mpIds: [],
    stakeholderIds: [],
    itemIds: [],
    processIds: [],
    ...over,
  };
}

describe.skipIf(!hasTestDb)("dziennik agencji, interesariusze, procesy i karta klienta", () => {
  const staff: Viewer = { role: "AGENCY", clientId: null };
  let clientA: Viewer;
  let clientB: Viewer;
  let orphanClient: Viewer;
  let uploadsRoot = "";
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    resetSearchSchemaMemo();
    setEmbeddingProviderOverride(null);
    await resetDb();
    uploadsRoot = await mkdtemp(path.join(os.tmpdir(), "omni-journal-"));
    const energy = await createDomain("energetyka");
    const health = await createDomain("zdrowie");
    ids.energy = energy.id;
    ids.health = health.id;
    await prisma.domainKeyword.createMany({ data: [{ domainId: energy.id, term: "energi" }] });

    const a = await prisma.client.create({
      data: { name: "EnergiaPlus", slug: "energiaplus", domains: { create: [{ domainId: energy.id }] } },
    });
    const b = await prisma.client.create({
      data: { name: "Zdrowie SA", slug: "zdrowie-sa", domains: { create: [{ domainId: health.id }] } },
    });
    const orphan = await prisma.client.create({ data: { name: "Bez dziedzin", slug: "bez" } });
    ids.clientA = a.id;
    ids.clientB = b.id;
    clientA = { role: "CLIENT", clientId: a.id };
    clientB = { role: "CLIENT", clientId: b.id };
    orphanClient = { role: "CLIENT", clientId: orphan.id };
    await prisma.watchPhrase.create({ data: { phrase: "EnergiaPlus", clientId: a.id } });

    ids.item = (await createItem("S1", [energy.id], { title: "Projekt ustawy o magazynach energii" })).id;
    await prisma.monitoringItem.create({
      data: {
        source: "MEDIA",
        externalId: "M1",
        kind: "ARTYKUL_MEDIALNY",
        title: "EnergiaPlus otwiera farmę",
        url: "https://example.test/m1",
        publishedAt: new Date(),
        matchedPhrases: ["EnergiaPlus"],
      },
    });
    const committee = await prisma.committee.create({ data: { code: "ESK", name: "Komisja do Spraw Energii" } });
    await prisma.committeeSitting.createMany({
      data: [
        { committeeId: committee.id, number: 1, date: new Date(Date.now() + 3 * 86_400_000), agenda: "Magazyny energii" },
        { committeeId: committee.id, number: 2, date: new Date(Date.now() + 4 * 86_400_000), agenda: "Sprawy bieżące" },
        { committeeId: committee.id, number: 3, date: new Date(Date.now() + 5 * 86_400_000), agenda: "Informacja o grupie EnergiaPlus" },
        { committeeId: committee.id, number: 4, date: new Date(Date.now() - 5 * 86_400_000), agenda: "Energia — archiwum" },
      ],
    });
    const mp = await prisma.mp.create({
      data: { term: 10, sejmId: 1, firstName: "Jan", lastName: "Kowalski", firstLastName: "Jan Kowalski", lastFirstName: "Kowalski Jan", club: "KO" },
    });
    ids.mp = mp.id;
  });

  afterAll(async () => {
    setEmbeddingProviderOverride(undefined);
    if (uploadsRoot) await rm(uploadsRoot, { recursive: true, force: true });
  });

  it("zapis wpisu ze zdjęciem; nieistniejące powiązania są pomijane", async () => {
    const r = await createJournalEntry(
      null,
      entryInput({
        type: "SPOTKANIE",
        title: "Spotkanie z posłem ws. energii",
        visibility: "SHARED",
        clientIds: [ids.clientA, "nie-istnieje"],
        domainIds: [ids.energy],
        mpIds: [ids.mp],
        itemIds: [ids.item, "brak"],
      }),
      [file("foto.jpg", JPEG)],
      { uploadsRoot },
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    ids.sharedA = r.id;
    const entry = await prisma.journalEntry.findUniqueOrThrow({
      where: { id: r.id },
      include: { clients: true, items: true, attachments: true, mps: true },
    });
    expect(entry.clients.map((c) => c.id)).toEqual([ids.clientA]);
    expect(entry.items.map((i) => i.id)).toEqual([ids.item]);
    expect(entry.attachments).toHaveLength(1);
    expect(entry.attachments[0].mimeType).toBe("image/jpeg");
    const files = await readdir(path.join(uploadsRoot, path.dirname(entry.attachments[0].storagePath)));
    expect(files).toHaveLength(1);
  });

  it("odrzuca fałszywe zdjęcie i nic nie zapisuje", async () => {
    const before = await prisma.journalEntry.count();
    const r = await createJournalEntry(null, entryInput({ title: "Zły plik" }), [
      file("x.jpg", new TextEncoder().encode("<html>nie obraz</html>")),
    ], { uploadsRoot });
    expect(r.ok).toBe(false);
    expect(await prisma.journalEntry.count()).toBe(before);
  });

  it("widoczność wpisów: agencja / udostępnione klientowi / przez dziedzinę", async () => {
    ids.agency = (await createJournalEntry(null, entryInput({ title: "Wewnętrzna notatka", clientIds: [ids.clientA] }), [], { uploadsRoot }) as { id: string }).id;
    ids.sharedDomain = (
      (await createJournalEntry(null, entryInput({ title: "Konferencja energetyczna", visibility: "SHARED", domainIds: [ids.energy] }), [], {
        uploadsRoot,
      })) as { id: string }
    ).id;
    ids.sharedB = (
      (await createJournalEntry(null, entryInput({ title: "Dla klienta B", visibility: "SHARED", clientIds: [ids.clientB], domainIds: [ids.energy] }), [], {
        uploadsRoot,
      })) as { id: string }
    ).id;

    const titles = async (v: Viewer) => (await getJournalEntries(v, { page: 1 })).entries.map((e) => e.title).sort();
    expect(await titles(staff)).toHaveLength(4);
    expect(await titles(clientA)).toEqual(["Konferencja energetyczna", "Spotkanie z posłem ws. energii"]);
    expect(await titles(clientB)).toEqual(["Dla klienta B"]);
    expect(await titles(orphanClient)).toEqual([]);

    // IDOR: szczegóły i załączniki spoza zakresu → null
    expect(await getJournalEntry(clientB, ids.sharedA)).toBeNull();
    expect(await getJournalEntry(clientA, ids.agency)).toBeNull();
    const own = await getJournalEntry(clientA, ids.sharedA);
    expect(own?.title).toContain("Spotkanie");
    // Klient nie dostaje listy klientów wpisu ani autora.
    expect(own?.clients).toBeUndefined();
    expect(own?.author).toBeUndefined();
    const att = own!.attachments[0];
    expect((await getAttachmentForViewer(clientA, att.id))?.id).toBe(att.id);
    expect(await getAttachmentForViewer(clientB, att.id)).toBeNull();

    // Filtr klienta z URL nie poszerza zakresu klienta.
    const filtered = await getJournalEntries(clientB, { page: 1, clientId: ids.clientA });
    expect(filtered.entries.map((e) => e.title)).toEqual(["Dla klienta B"]);

    const recent = await getRecentJournal(staff, { clientId: ids.clientA });
    expect(recent.map((e) => e.title).sort()).toEqual([
      "Konferencja energetyczna",
      "Spotkanie z posłem ws. energii",
      "Wewnętrzna notatka",
    ]);
  });

  it("interesariusze: notatki tylko dla zespołu, zakres jak we wpisach", async () => {
    const r = await createStakeholder({
      type: "RUCH",
      name: "Ruch Stop Wiatrakom",
      role: null,
      organization: null,
      email: null,
      phone: null,
      website: null,
      notes: "poufne",
      mpId: null,
      visibility: "SHARED",
      active: true,
      domainIds: [ids.energy],
      clientIds: [],
    });
    expect(r.ok).toBe(true);
    ids.stakeholder = (r as { id: string }).id;
    await prisma.journalEntry.update({
      where: { id: ids.sharedDomain },
      data: { stakeholders: { connect: { id: ids.stakeholder } } },
    });

    const forA = await getStakeholder(clientA, ids.stakeholder);
    expect(forA?.name).toBe("Ruch Stop Wiatrakom");
    expect(forA && "notes" in forA ? forA.notes : undefined).toBeUndefined();
    expect(forA?.entries.map((e) => e.title)).toEqual(["Konferencja energetyczna"]);
    expect((await getStakeholder(staff, ids.stakeholder))?.notes).toBe("poufne");
    expect(await getStakeholder(clientB, ids.stakeholder)).toBeNull();
    expect((await getStakeholders(clientB, { page: 1 })).total).toBe(0);
  });

  it("procesy i kamienie milowe na osi czasu", async () => {
    const r = await createProcess({
      title: "AI Act — wdrożenie",
      description: null,
      region: "UE",
      status: "W_TOKU",
      startDate: new Date("2027-01-01"),
      endDate: null,
      tags: ["ai"],
      visibility: "SHARED",
      domainIds: [],
      clientIds: [ids.clientA],
      stakeholderIds: [],
      itemIds: [],
    });
    ids.process = (r as { id: string }).id;
    const m = await addMilestone(ids.process, {
      title: "Zakazane praktyki",
      description: null,
      plannedDate: new Date("2027-02-02"),
      actualDate: null,
      status: "PLANOWANY",
      itemId: ids.item,
    });
    expect(m.ok).toBe(true);
    // Kamień z innego procesu nie może być edytowany „przez” ten proces.
    expect((await updateMilestone("inny-proces", (m as { id: string }).id, {
      title: "x",
      description: null,
      plannedDate: null,
      actualDate: new Date(),
      status: "ZREALIZOWANY",
      itemId: null,
    })).ok).toBe(false);

    const range = { from: new Date("2027-01-01"), to: new Date("2027-03-01") };
    expect((await getMilestoneTimeline(clientA, range)).map((x) => x.title)).toEqual(["Zakazane praktyki"]);
    expect(await getMilestoneTimeline(clientB, range)).toEqual([]);
    expect((await getProcess(clientA, ids.process))?.milestones[0].item?.id).toBe(ids.item);
    expect(await getProcess(clientB, ids.process)).toBeNull();
  });

  it("karta klienta: dostęp, posiedzenia, wzmianki, wpisy, procesy", async () => {
    expect(await resolveClientForViewer(clientB, "energiaplus")).toBeNull();
    expect((await getClientsOverview(clientA)).map((c) => c.slug)).toEqual(["energiaplus"]);
    expect((await getClientsOverview(staff)).length).toBe(3);

    const card = await getClientCard(staff, "energiaplus");
    expect(card).not.toBeNull();
    if (!card) return;
    // Posiedzenia przyszłe komisji energetycznej (dziedzina z nazwy komisji i porządku obrad), bez przeszłych (nr 4).
    expect(card.upcomingSittings.map((s) => s.number)).toEqual([1, 2, 3]);
    expect(card.upcomingSittings.find((s) => s.number === 3)?.matchedPhrases).toEqual(["EnergiaPlus"]);
    expect(card.mentions.map((m) => m.title)).toEqual(["EnergiaPlus otwiera farmę"]);
    expect(card.legislative.map((i) => i.id)).toEqual([ids.item]);
    expect(card.entries.map((e) => e.title).sort()).toEqual([
      "Konferencja energetyczna",
      "Spotkanie z posłem ws. energii",
      "Wewnętrzna notatka",
    ]);
    expect(card.processes.map((p) => p.title)).toEqual(["AI Act — wdrożenie"]);
    expect(card.nextMilestones.map((m) => m.title)).toEqual(["Zakazane praktyki"]);

    const own = await getClientCard(clientA, "energiaplus");
    expect(own?.entries.map((e) => e.title).sort()).toEqual(["Konferencja energetyczna", "Spotkanie z posłem ws. energii"]);
    expect(await getClientCard(clientB, "energiaplus")).toBeNull();
  });

  it("indeks wyszukiwania: adaptery, widoczność client/staff i wyszukiwanie zawężone do klienta", async () => {
    const run = await indexPending({ provider: null, kinds: ["item", JOURNAL_KIND, STAKEHOLDER_KIND, PROCESS_KIND] });
    expect(run.status).toBe("ran");

    const rows = await prisma.$queryRaw<{ refId: string; visibility: string; clientIds: string[] }[]>`
      SELECT "refId", visibility, "clientIds" FROM "SearchChunk" WHERE kind = 'journal' AND "chunkIndex" = 0`;
    const byId = new Map(rows.map((r) => [r.refId, r]));
    expect(byId.get(ids.sharedA)).toMatchObject({ visibility: "client", clientIds: [ids.clientA] });
    expect(byId.get(ids.agency)).toMatchObject({ visibility: "staff", clientIds: [ids.clientA] });
    expect(byId.get(ids.sharedDomain)?.visibility).toBe("domain");

    const scopeA = { all: false as const, domainIds: [ids.energy], clientId: ids.clientA };
    const scopeB = { all: false as const, domainIds: [ids.health], clientId: ids.clientB };
    const titlesFor = async (scope: Parameters<typeof hybridSearch>[0]["scope"], q: string) =>
      (await hybridSearch({ q, scope, provider: null, filters: { kinds: [JOURNAL_KIND] } })).hits.map((h) => h.title).sort();

    expect(await titlesFor(scopeA, "spotkanie")).toEqual(["Spotkanie z posłem ws. energii"]);
    expect(await titlesFor(scopeB, "spotkanie")).toEqual([]);
    expect(await titlesFor(scopeA, "wewnętrzna")).toEqual([]);
    expect(await titlesFor({ all: true }, "wewnętrzna")).toEqual(["Wewnętrzna notatka"]);

    // Wyszukiwarka klienta: zawężona do jego dziedzin/rekordów/fraz.
    const client = (await resolveClientForViewer(staff, "energiaplus"))!;
    const hits = await searchForClient(staff, client, "energii");
    expect(hits.hits.some((h) => h.refId === ids.item)).toBe(true);
    const clientB = (await resolveClientForViewer(staff, "zdrowie-sa"))!;
    const hitsB = await searchForClient(staff, clientB, "wewnętrzna");
    expect(hitsB.hits).toEqual([]);

    // Usunięcie wpisu (wraz z plikiem) → zniknięcie z indeksu po synchronizacji.
    const entry = await prisma.journalEntry.findUniqueOrThrow({ where: { id: ids.sharedA }, include: { attachments: true } });
    expect((await deleteAttachment(entry.attachments[0].id, { uploadsRoot })).ok).toBe(true);
    expect((await deleteJournalEntry(ids.sharedA, { uploadsRoot })).ok).toBe(true);
    expect(await syncSearchRecord("journal", ids.sharedA)).toBe("removed");
    const left = await prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "SearchChunk" WHERE "refId" = ${ids.sharedA}`;
    expect(Number(left[0].n)).toBe(0);
  });
});
