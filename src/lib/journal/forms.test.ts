import { describe, expect, it } from "vitest";
import {
  ids,
  itemIdsFromText,
  parseJournalEntryForm,
  parseMilestoneForm,
  parseProcessForm,
  parseStakeholderForm,
} from "./forms";

function form(entries: Record<string, string | string[]>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) for (const x of Array.isArray(v) ? v : [v]) fd.append(k, x);
  return fd;
}

describe("formularz wpisu dziennika", () => {
  const now = new Date("2026-12-08T10:00:00Z");

  it("szybkie dodanie: sama treść → tytuł, data teraz, linki i tagi z treści, domyślnie tylko agencja", () => {
    const r = parseJournalEntryForm(
      form({ body: "Spotkanie z posłem X w sprawie AI Act #ai\nhttps://gov.pl/komunikat", type: "spotkanie" }),
      now,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({
      type: "NOTATKA", // nieznana wartość → domyślny typ
      title: "Spotkanie z posłem X w sprawie AI Act #ai",
      occurredAt: now,
      links: ["https://gov.pl/komunikat"],
      tags: ["ai"],
      visibility: "AGENCY",
    });
  });

  it("pełny formularz: typ, data w czasie polskim, powiązania (id filtrowane)", () => {
    const r = parseJournalEntryForm(
      form({
        type: "PROTEST",
        title: "Protest przed Sejmem",
        occurredAt: "2026-12-08T09:15",
        visibility: "SHARED",
        domainIds: ["d1", "d2", "d1", "zły id!"],
        clientIds: "c1,c2",
        itemLinks: "http://localhost:3107/monitoring/cmabc123xyz456def789gh0 https://x.pl",
      }),
      now,
    );
    expect(r.ok && r.data).toMatchObject({
      type: "PROTEST",
      occurredAt: new Date("2026-12-08T08:15:00Z"),
      visibility: "SHARED",
      domainIds: ["d1", "d2"],
      clientIds: ["c1", "c2"],
      itemIds: ["cmabc123xyz456def789gh0"],
    });
  });

  it("błędy: brak tytułu i treści, zła data, nieznana widoczność → agencja", () => {
    expect(parseJournalEntryForm(form({ body: "  " }), now)).toEqual({ ok: false, error: "Podaj tytuł albo treść wpisu." });
    expect(parseJournalEntryForm(form({ title: "X y z", occurredAt: "wczoraj" }), now).ok).toBe(false);
    const r = parseJournalEntryForm(form({ title: "Tytuł", visibility: "PUBLIC" }), now);
    expect(r.ok && r.data.visibility).toBe("AGENCY");
  });
});

describe("formularz interesariusza", () => {
  it("waliduje typ, e-mail, telefon i stronę WWW", () => {
    const ok = parseStakeholderForm(
      form({ type: "RUCH", name: "Ruch Stop Wiatrakom", email: "Kontakt@Ruch.PL", phone: "+48 600 100 200", website: "ruch.pl" }),
    );
    expect(ok.ok && ok.data).toMatchObject({
      type: "RUCH",
      email: "kontakt@ruch.pl",
      website: "https://ruch.pl/",
      visibility: "AGENCY",
      active: true,
    });
    expect(parseStakeholderForm(form({ type: "X", name: "Ab" })).ok).toBe(false);
    expect(parseStakeholderForm(form({ type: "FIRMA", name: "A" })).ok).toBe(false);
    expect(parseStakeholderForm(form({ type: "FIRMA", name: "Firma", email: "zły" })).ok).toBe(false);
    expect(parseStakeholderForm(form({ type: "FIRMA", name: "Firma", website: "javascript:alert(1)" })).ok).toBe(false);
  });
});

describe("formularz procesu i kamienia milowego", () => {
  it("proces: daty, kolejność dat, domyślny obszar", () => {
    const r = parseProcessForm(form({ title: "AI Act — wdrożenie", startDate: "2027-01-01", tags: "ai, ue" }));
    expect(r.ok && r.data).toMatchObject({ region: "PL", status: "W_TOKU", tags: ["ai", "ue"] });
    expect(parseProcessForm(form({ title: "AI Act", startDate: "2027-02-01", endDate: "2027-01-01" })).ok).toBe(false);
  });

  it("kamień: wymaga daty; data faktyczna → zrealizowany", () => {
    expect(parseMilestoneForm(form({ title: "Publikacja" })).ok).toBe(false);
    const r = parseMilestoneForm(form({ title: "Publikacja w Dz.U.", actualDate: "2027-01-15" }));
    expect(r.ok && r.data.status).toBe("ZREALIZOWANY");
    const p = parseMilestoneForm(form({ title: "Głosowanie", plannedDate: "2027-03-01", status: "OPOZNIONY" }));
    expect(p.ok && p.data.status).toBe("OPOZNIONY");
  });
});

describe("pomocnicze", () => {
  it("id z pól wielokrotnych i linków do pozycji", () => {
    expect(ids(form({ a: ["x", "y,z", "x", "<bad>"] }), "a")).toEqual(["x", "y", "z"]);
    expect(itemIdsFromText("/monitoring/abc_1?x=1 https://app/monitoring/def2#a cmxxxxxxxxxxxxxxxxxxxxxx")).toEqual([
      "abc_1",
      "def2",
      "cmxxxxxxxxxxxxxxxxxxxxxx",
    ]);
  });
});
