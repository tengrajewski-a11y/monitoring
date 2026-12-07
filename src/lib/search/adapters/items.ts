/**
 * Adapter pozycji monitoringu (MonitoringItem): akty prawne, projekty, akty UE
 * oraz — po scaleniu modułu mediów — artykuły i posty (source MEDIA / SOCIAL).
 */
import type { ItemKind } from "../../../generated/prisma/client";
import { KIND_LABEL, SOURCE_LABEL, STATUS_LABEL } from "../../labels";
import { cleanText } from "../text";
import type { DocType, IndexableDocument } from "../types";
import type { SearchAdapter } from "./types";

export const ITEM_KIND = "item";

export function itemDocType(kind: ItemKind | string, source: string): DocType {
  const socialSource = source === "SOCIAL";
  switch (kind) {
    case "USTAWA":
      return "ustawa";
    case "ROZPORZADZENIE":
      return "rozporzadzenie";
    case "PROJEKT":
      return "projekt";
    case "AKT_MP":
      return "akt";
    case "DYREKTYWA_UE":
    case "ROZPORZADZENIE_UE":
    case "KOMUNIKAT_UE":
    case "WNIOSEK_UE":
      return "ue";
    case "ARTYKUL_MEDIALNY":
      return socialSource ? "post" : "artykul";
    default:
      if (socialSource) return "post";
      if (source === "MEDIA") return "artykul";
      return "inne";
  }
}

function fmtDate(d: Date | null | undefined): string {
  return d ? d.toISOString().slice(0, 10) : "";
}

type ItemRow = {
  id: string;
  source: string;
  kind: ItemKind;
  status: keyof typeof STATUS_LABEL;
  title: string;
  summary: string | null;
  stage: string | null;
  institution: string | null;
  url: string;
  documentDate: Date | null;
  publishedAt: Date | null;
  createdAt: Date;
  domains: { domainId: string }[];
  events: { label: string; date: Date | null }[];
};

export function itemToDocument(item: ItemRow): IndexableDocument {
  const lines: string[] = [];
  const summary = cleanText(item.summary);
  if (summary) lines.push(summary);
  const sourceLabel = (SOURCE_LABEL as Record<string, string>)[item.source] ?? item.source;
  lines.push(
    [
      `Rodzaj: ${KIND_LABEL[item.kind] ?? item.kind}`,
      `Status: ${STATUS_LABEL[item.status] ?? item.status}`,
      `Źródło: ${sourceLabel}`,
    ].join(" · "),
  );
  if (item.institution) lines.push(`Instytucja: ${item.institution}`);
  if (item.stage) lines.push(`Etap: ${item.stage}`);
  const events = item.events.filter((e) => e.label);
  if (events.length > 0) {
    lines.push("Przebieg:");
    for (const e of events) lines.push(`- ${e.date ? `${fmtDate(e.date)}: ` : ""}${e.label}`);
  }

  return {
    kind: ITEM_KIND,
    refId: item.id,
    docType: itemDocType(item.kind, item.source),
    source: item.source,
    title: cleanText(item.title) || "(bez tytułu)",
    text: lines.join("\n"),
    url: `/monitoring/${item.id}`,
    date: item.documentDate ?? item.publishedAt ?? item.createdAt,
    domainIds: item.domains.map((d) => d.domainId).sort(),
    visibility: "domain",
    meta: {
      externalUrl: item.url,
      itemKind: item.kind,
      status: item.status,
      institution: item.institution,
    },
  };
}

export const itemsAdapter: SearchAdapter = {
  kind: ITEM_KIND,
  async loadPage({ db, afterId, take }) {
    const rows = await db.monitoringItem.findMany({
      where: afterId ? { id: { gt: afterId } } : undefined,
      orderBy: { id: "asc" },
      take,
      select: {
        id: true,
        source: true,
        kind: true,
        status: true,
        title: true,
        summary: true,
        stage: true,
        institution: true,
        url: true,
        documentDate: true,
        publishedAt: true,
        createdAt: true,
        domains: { select: { domainId: true } },
        events: { select: { label: true, date: true }, orderBy: [{ date: "asc" }, { createdAt: "asc" }], take: 30 },
      },
    });
    return { docs: rows.map(itemToDocument), lastId: rows.at(-1)?.id };
  },
};
