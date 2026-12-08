import { describe, expect, it } from "vitest";
import { journalToDocument, processToDocument, stakeholderToDocument } from "./adapters/journal";
import { phrasesTsQuery } from "./query";
import { filtersSql } from "./search";

describe("adaptery dziennika agencji", () => {
  const entry = {
    id: "e1",
    type: "SPOTKANIE" as const,
    title: "Spotkanie z wiceministrem",
    body: "Rozmowa o **AI Act**",
    occurredAt: new Date("2026-12-08T10:00:00Z"),
    place: "Warszawa, KPRM",
    links: ["https://gov.pl/x"],
    tags: ["ai"],
    visibility: "SHARED" as const,
    domains: [{ id: "d2" }, { id: "d1" }],
    clients: [{ id: "c1" }],
    mps: [{ firstLastName: "Jan Kowalski", club: "KO" }],
    stakeholders: [{ name: "Fundacja X", organization: null }],
    attachments: [{ id: "a1" }],
  };

  it("wpis udostępniony klientowi → visibility client + clientIds", () => {
    const doc = journalToDocument(entry);
    expect(doc).toMatchObject({
      kind: "journal",
      docType: "wpis",
      source: "DZIENNIK",
      url: "/dziennik/e1",
      domainIds: ["d1", "d2"],
      visibility: "client",
      clientIds: ["c1"],
    });
    expect(doc.text).toContain("Uczestnicy: Jan Kowalski (KO), Fundacja X");
    expect(doc.keywords).toContain("Spotkanie");
  });

  it("wpis agencji → staff", () => {
    expect(journalToDocument({ ...entry, visibility: "AGENCY" }).visibility).toBe("staff");
  });

  it("notatki interesariusza trafiają do indeksu tylko dla zespołu", () => {
    const s = {
      id: "s1",
      type: "POLITYK" as const,
      name: "Anna Nowak",
      role: "radna",
      organization: "Sejmik",
      notes: "poufne: preferuje kontakt SMS",
      website: null,
      visibility: "SHARED" as const,
      updatedAt: new Date(),
      domains: [{ id: "d1" }],
      clients: [],
      mp: null,
    };
    expect(stakeholderToDocument(s)).toMatchObject({ visibility: "domain", url: "/ludzie/ekosystem/s1" });
    expect(stakeholderToDocument(s).text).not.toContain("poufne");
    expect(stakeholderToDocument({ ...s, visibility: "AGENCY" }).text).toContain("poufne");
  });

  it("proces z kamieniami milowymi", () => {
    const doc = processToDocument({
      id: "p1",
      title: "AI Act — wdrożenie",
      description: null,
      region: "UE",
      status: "W_TOKU",
      startDate: new Date("2027-01-01"),
      endDate: null,
      tags: [],
      visibility: "AGENCY",
      createdAt: new Date(),
      domains: [],
      clients: [],
      milestones: [{ title: "Zakazane praktyki", plannedDate: new Date("2027-02-02"), actualDate: null, status: "PLANOWANY" }],
    });
    expect(doc.text).toContain("2027-02-02: Zakazane praktyki (Planowany)");
    expect(doc.docType).toBe("proces");
  });
});

describe("wyszukiwanie zawężone do klienta", () => {
  it("frazy → bezpieczne zapytanie OR fraz", () => {
    expect(phrasesTsQuery(["Orlen"])).toBe("orlen:*");
    expect(phrasesTsQuery(["Polska Grupa Energetyczna", "PGE", 'x"; DROP'])).toMatch(/^\(.+ \| .+\)$/);
    expect(phrasesTsQuery(["Polska Grupa Energetyczna"])).toContain("<->");
    expect(phrasesTsQuery([])).toBeNull();
    expect(phrasesTsQuery(['"; DROP TABLE x; --'])).not.toMatch(/[;'"]/);
  });

  it("filtr related: OR dziedzin, klientów i fraz; pusty → FALSE", () => {
    const sql = filtersSql({ related: { domainIds: ["d1"], clientIds: ["c1"], phrases: ["Orlen"] } });
    expect(sql.sql).toBe(
      `(c."domainIds" && ?::text[] OR c."clientIds" && ?::text[] OR c.tsv @@ to_tsquery('simple', ?))`,
    );
    expect(sql.values).toEqual([["d1"], ["c1"], "orlen:*"]);
    expect(filtersSql({ related: {} }).sql).toBe("FALSE");
  });
});
