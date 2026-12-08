/**
 * Adapter wypowiedzi z posiedzeń Sejmu (plenarne stenogramy + oficjalne zapisy
 * posiedzeń komisji, model Statement). Oficjalne dane publiczne → widoczne dla
 * każdego zalogowanego (visibility "public"); dziedziny z DomainKeyword.
 */
import type { IndexableDocument } from "../types";
import type { SearchAdapter } from "./types";
import { classifyDomains, loadDomainKeywords, type DomainKeywords } from "./sittings";
import { cleanText } from "../text";

export const STATEMENT_KIND = "statement";

let cachedKeywords: DomainKeywords | null = null;

export const statementsAdapter: SearchAdapter = {
  kind: STATEMENT_KIND,
  async loadPage({ db, afterId, take }) {
    if (!cachedKeywords || !afterId) cachedKeywords = await loadDomainKeywords(db);
    const keywords = cachedKeywords;
    const rows = await db.statement.findMany({
      where: afterId ? { id: { gt: afterId } } : undefined,
      orderBy: { id: "asc" },
      take,
      include: {
        plenaryDay: { select: { sitting: { select: { number: true } } } },
        committeeSitting: { select: { number: true, committee: { select: { code: true, name: true } } } },
      },
    });
    const docs: IndexableDocument[] = [];
    for (const r of rows) {
      const text = cleanText(r.text);
      if (!text) continue;
      const day = r.date.toISOString().slice(0, 10);
      const context =
        r.source === "PLENARY"
          ? `${r.plenaryDay?.sitting.number ?? "?"}. posiedzenie Sejmu, ${day}`
          : `${r.committeeSitting?.committee.name ?? "Komisja"}, posiedzenie nr ${r.committeeSitting?.number ?? "?"}, ${day}`;
      const speaker = [r.speakerName, r.club ? `(${r.club})` : null].filter(Boolean).join(" ");
      docs.push({
        kind: STATEMENT_KIND,
        refId: r.id,
        docType: "wypowiedz",
        source: r.source === "PLENARY" ? "SEJM" : "KOMISJE",
        title: `${speaker} — ${context}`,
        text,
        url: `/sejm/wypowiedz/${r.id}`,
        date: r.date,
        domainIds: classifyDomains(`${r.agendaItem ?? ""}\n${text.slice(0, 20_000)}`, keywords),
        visibility: "public",
        meta: {
          speaker: r.speakerName,
          club: r.club,
          statementSource: r.source,
          committeeCode: r.committeeSitting?.committee.code ?? null,
          externalUrl: r.url,
        },
      });
    }
    return { docs, lastId: rows.at(-1)?.id };
  },
};
