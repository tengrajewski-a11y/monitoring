import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDomain, createItem, hasTestDb, prisma, resetDb } from "./helpers";
import { createFakeProvider } from "../../src/lib/search/embeddings/fake";
import { getIndexStats, indexDocument, indexPending, reindexAll } from "../../src/lib/search/indexer";
import { hybridSearch, moreLikeThis } from "../../src/lib/search/search";
import { resetSearchSchemaMemo } from "../../src/lib/search/schema-sql";
import { setEmbeddingProviderOverride } from "../../src/lib/search/embeddings";
import type { AccessScope } from "../../src/lib/queries";

/**
 * Indeksowanie + wyszukiwanie hybrydowe na prawdziwym PostgreSQL (pgvector, tsvector)
 * z deterministycznym dostawcą osadzeń (bez sieci i modeli).
 */
describe.skipIf(!hasTestDb)("wyszukiwanie hybrydowe (indeks + FTS + kNN + zakres)", () => {
  const provider = createFakeProvider(64);
  const staff: AccessScope = { all: true };
  let energyClient: AccessScope;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    resetSearchSchemaMemo();
    setEmbeddingProviderOverride(provider);
    await resetDb();
    const energy = await createDomain("energetyka");
    const health = await createDomain("zdrowie");
    await prisma.domainKeyword.createMany({
      data: [
        { domainId: energy.id, term: "energi" },
        { domainId: energy.id, term: "wiatrow" },
        { domainId: health.id, term: "lek" },
      ],
    });
    energyClient = { all: false, domainIds: [energy.id] };
    ids.energy = energy.id;
    ids.health = health.id;

    ids.wind = (await createItem("W1", [energy.id], { title: "Projekt ustawy o morskich farmach wiatrowych" })).id;
    ids.drugs = (await createItem("L1", [health.id], { title: "Ustawa o refundacji leków i wyrobów medycznych" })).id;
    ids.grid = (
      await createItem("G1", [energy.id], { title: "Rozporządzenie w sprawie przyłączania magazynów energii do sieci" })
    ).id;
    ids.untagged = (await createItem("U1", [], { title: "Ustawa o farmach wiatrowych bez dziedziny" })).id;

    const committee = await prisma.committee.create({
      data: {
        code: "ESK",
        name: "Komisja do Spraw Energii",
        sittings: {
          create: [
            {
              number: 1,
              date: new Date("2026-10-01"),
              agenda: "<div>Informacja o rozwoju morskiej energetyki wiatrowej na Bałtyku</div>",
              transcript: "Poseł: farmy wiatrowe na morzu to tajny temat negocjacji. ".repeat(60),
            },
            { number: 2, date: new Date("2026-10-08"), agenda: "<div>Sprawy bieżące</div>" },
          ],
        },
      },
      include: { sittings: true },
    });
    ids.sitting1 = committee.sittings.find((s) => s.number === 1)!.id;
  });

  afterAll(() => setEmbeddingProviderOverride(undefined));

  it("pierwszy przebieg indeksuje wszystkie rodzaje, drugi nic (przyrostowo)", async () => {
    const first = await indexPending({ provider });
    expect(first.status).toBe("ran");
    if (first.status !== "ran") return;
    const byKind = Object.fromEntries(first.summary.kinds.map((k) => [k.kind, k]));
    expect(byKind.item.indexed).toBe(4);
    expect(byKind.sitting.indexed).toBe(2);
    expect(byKind["sitting-transcript"].indexed).toBe(1);
    // Długa transkrypcja jest dzielona na kilka fragmentów.
    expect(byKind["sitting-transcript"].chunks).toBeGreaterThan(1);

    const stats = await getIndexStats(prisma);
    expect(stats.every((s) => s.embedded === s.chunks)).toBe(true);
    expect(stats.find((s) => s.kind === "item")?.model).toBe(provider.id);

    const second = await indexPending({ provider });
    expect(second.status === "ran" && second.summary.kinds.every((k) => k.indexed === 0 && k.removed === 0)).toBe(
      true,
    );
  });

  it("FTS znajduje odmiany słów (bez diakrytyków), tytuł waży więcej", async () => {
    const r = await hybridSearch({ q: "farma wiatrowa", scope: staff, provider: null });
    expect(r.mode).toBe("fts");
    const titles = r.hits.map((h) => h.title);
    expect(titles).toContain("Projekt ustawy o morskich farmach wiatrowych");
    expect(r.hits.find((h) => h.refId === ids.wind)?.titleSegments.some((s) => s.hit)).toBe(true);

    const noAccents = await hybridSearch({ q: "lekow refundacja", scope: staff, provider: null });
    expect(noAccents.hits[0]?.refId).toBe(ids.drugs);

    // Słowa dodatkowe (status, źródło) są wyszukiwalne, ale nie trafiają do snippetu.
    await indexDocument(
      { kind: "kw", refId: "1", docType: "inne", title: "Bez treści", text: "", url: "/x", domainIds: [], keywords: "unikalnaetykieta" },
      { provider: null },
    );
    const kw = await hybridSearch({ q: "unikalnaetykieta", scope: staff, provider: null });
    expect(kw.hits.map((h) => h.refId)).toEqual(["1"]);
    expect(kw.hits[0].text).toBe("");
    await prisma.$executeRaw`DELETE FROM "SearchChunk" WHERE kind = 'kw'`;
    await prisma.searchDocument.deleteMany({ where: { kind: "kw" } });
  });

  it("tryb hybrydowy łączy FTS i kNN (RRF) i grupuje fragmenty w dokumenty", async () => {
    const r = await hybridSearch({ q: "farmy wiatrowe", scope: staff, provider });
    expect(r.mode).toBe("hybrid");
    const refIds = r.hits.map((h) => `${h.kind}:${h.refId}`);
    expect(new Set(refIds).size).toBe(refIds.length); // jeden wynik na dokument
    const wind = r.hits.find((h) => h.refId === ids.wind)!;
    expect(wind.ftsRank).not.toBeNull();
    expect(wind.vectorRank).not.toBeNull();
    const transcript = r.hits.find((h) => h.kind === "sitting-transcript");
    expect(transcript?.matchedChunks).toBeGreaterThan(1);
  });

  it("klient widzi tylko swoje dziedziny i dane publiczne — nigdy transkrypcji", async () => {
    for (const p of [provider, null]) {
      const r = await hybridSearch({ q: "farmy wiatrowe leki energia", scope: energyClient, provider: p });
      const kinds = new Set(r.hits.map((h) => h.kind));
      expect(kinds.has("sitting-transcript")).toBe(false);
      const itemRefs = r.hits.filter((h) => h.kind === "item").map((h) => h.refId);
      expect(itemRefs).not.toContain(ids.drugs);
      expect(itemRefs).not.toContain(ids.untagged);
      expect(itemRefs).toContain(ids.wind);
      expect(r.hits.some((h) => h.kind === "sitting")).toBe(true);
    }
    const noDomains = await hybridSearch({ q: "farmy wiatrowe", scope: { all: false, domainIds: [] }, provider });
    expect(noDomains.hits.every((h) => h.kind === "sitting")).toBe(true);
  });

  it("filtry (typ, dziedzina, daty, wykluczenia) nie poszerzają zakresu", async () => {
    const onlySittings = await hybridSearch({
      q: "wiatrowe",
      scope: staff,
      provider,
      filters: { docTypes: ["posiedzenie"] },
    });
    expect(onlySittings.hits.length).toBeGreaterThan(0);
    expect(onlySittings.hits.every((h) => h.docType === "posiedzenie")).toBe(true);

    // Klient filtruje po cudzej dziedzinie → pusto (filtr AND zakres).
    const foreign = await hybridSearch({
      q: "refundacja leków",
      scope: energyClient,
      provider,
      filters: { domainIds: [ids.health] },
    });
    expect(foreign.hits).toHaveLength(0);

    const dated = await hybridSearch({
      q: "posiedzenie",
      scope: staff,
      provider: null,
      filters: { from: new Date("2026-10-05"), kinds: ["sitting"] },
    });
    expect(dated.hits.map((h) => h.refId)).not.toContain(ids.sitting1);

    const excluded = await hybridSearch({ q: "farmy wiatrowe -morskich", scope: staff, provider });
    expect(excluded.hits.map((h) => h.refId)).not.toContain(ids.wind);
  });

  it("puste zapytanie = przeglądanie najnowszych z licznikami typów", async () => {
    const r = await hybridSearch({ q: "", scope: energyClient, provider });
    expect(r.mode).toBe("browse");
    expect(r.typeCounts.posiedzenie).toBe(2);
    expect(r.hits.some((h) => h.refId === ids.drugs)).toBe(false);
  });

  it("„podobne” zwraca pokrewne dokumenty i respektuje zakres", async () => {
    const similar = await moreLikeThis({ kind: "item", refId: ids.wind, scope: staff, provider });
    expect(similar.mode).toBe("vector");
    expect(similar.source?.refId).toBe(ids.wind);
    expect(similar.hits.map((h) => h.refId)).not.toContain(ids.wind);
    expect(similar.hits[0].refId).toBe(ids.untagged); // „farmach wiatrowych” — najbliższy tytuł

    const ftsSimilar = await moreLikeThis({ kind: "item", refId: ids.wind, scope: staff, provider: null });
    expect(ftsSimilar.mode).toBe("fts");
    expect(ftsSimilar.hits.length).toBeGreaterThan(0);

    // Klient nie może pytać o „podobne” do dokumentu spoza zakresu.
    const hidden = await moreLikeThis({ kind: "item", refId: ids.drugs, scope: energyClient, provider });
    expect(hidden).toEqual({ source: null, hits: [], mode: "none" });
    const forClient = await moreLikeThis({ kind: "item", refId: ids.wind, scope: energyClient, provider });
    expect(forClient.hits.map((h) => h.kind)).not.toContain("sitting-transcript");
    expect(forClient.hits.map((h) => h.refId)).not.toContain(ids.untagged);
  });

  it("zmiana i usunięcie rekordu źródłowego są wykrywane; zmiana modelu wymusza ponowne osadzenie", async () => {
    await prisma.monitoringItem.update({ where: { id: ids.grid }, data: { title: "Rozporządzenie o magazynach wodoru" } });
    await prisma.monitoringItem.delete({ where: { id: ids.untagged } });
    const run = await indexPending({ provider, kinds: ["item"] });
    expect(run.status).toBe("ran");
    if (run.status !== "ran") return;
    expect(run.summary.kinds[0]).toMatchObject({ indexed: 1, removed: 1, unchanged: 2 });
    const r = await hybridSearch({ q: "wodoru", scope: staff, provider: null });
    expect(r.hits[0]?.refId).toBe(ids.grid);

    const other = createFakeProvider(32);
    const rerun = await indexPending({ provider: other, kinds: ["item"] });
    expect(rerun.status === "ran" && rerun.summary.kinds[0].indexed).toBe(3);
    const withOther = await hybridSearch({ q: "wodoru", scope: staff, provider: other });
    expect(withOther.hits[0]?.vectorRank).not.toBeNull();
  });

  it("indexDocument — generyczne API dla innych modułów (np. wypowiedzi z Sejmu)", async () => {
    await indexDocument(
      {
        kind: "statement",
        refId: "st-1",
        docType: "wypowiedz",
        source: "SEJM",
        title: "Poseł Kowalski (KO): wypowiedź o energetyce jądrowej",
        text: "Elektrownia jądrowa na Pomorzu powinna powstać do 2036 roku.",
        url: "/sejm/wypowiedzi/st-1",
        date: new Date("2026-11-20"),
        domainIds: [ids.energy],
        visibility: "public",
        meta: { speaker: "Jan Kowalski", club: "KO" },
      },
      { provider },
    );
    const r = await hybridSearch({ q: "elektrownia jądrowa", scope: energyClient, provider });
    expect(r.hits[0]).toMatchObject({ kind: "statement", docType: "wypowiedz", meta: { club: "KO" } });

    // Pełna przebudowa nie zna adaptera „statement” → zostaje usunięty tylko przez reindexAll bez filtra.
    const full = await reindexAll({ provider, kinds: ["item"] });
    expect(full.status).toBe("ran");
    expect((await hybridSearch({ q: "elektrownia", scope: staff, provider: null })).hits).toHaveLength(1);
  });
});
