import Link from "next/link";
import { DOC_TYPE_LABEL, type DocType, type SnippetSegment } from "@/lib/search/types";
import type { SearchHit } from "@/lib/search/search";

type DomainInfo = { id: string; name: string; color: string };

const SOURCE_LABEL: Record<string, string> = {
  SEJM: "Sejm RP",
  RCL: "RCL",
  EUR_LEX: "EUR-Lex",
  KOMISJE: "Komisje sejmowe",
  MEDIA: "Media",
  SOCIAL: "Social media",
};

export function Highlighted({ segments }: { segments: SnippetSegment[] }) {
  return (
    <>
      {segments.map((s, i) =>
        s.hit ? (
          <mark key={i} className="rounded-sm bg-yellow-200/70 px-0.5 text-inherit">
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  );
}

function safeExternalUrl(v: unknown): string | null {
  return typeof v === "string" && /^https?:\/\//i.test(v) ? v : null;
}

export function ResultCard({ hit, domains }: { hit: SearchHit; domains: Map<string, DomainInfo> }) {
  const external = safeExternalUrl(hit.meta.externalUrl);
  const internal = hit.url.startsWith("/");
  const hitDomains = hit.domainIds.map((id) => domains.get(id)).filter((d): d is DomainInfo => Boolean(d));

  return (
    <article className="rounded-lg border border-border bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span className="rounded-full border border-border px-2 py-0.5 font-medium text-foreground">
          {DOC_TYPE_LABEL[hit.docType as DocType] ?? hit.docType}
        </span>
        {hit.source && <span>{SOURCE_LABEL[hit.source] ?? hit.source}</span>}
        {hit.date && <span>· {new Date(hit.date).toLocaleDateString("pl-PL")}</span>}
        {hitDomains.map((d) => (
          <span key={d.id} className="rounded-full px-2 py-0.5 text-white" style={{ backgroundColor: d.color }}>
            {d.name}
          </span>
        ))}
      </div>

      <h2 className="mt-2 text-base font-semibold leading-snug text-foreground">
        {internal ? (
          <Link href={hit.url} className="hover:underline">
            <Highlighted segments={hit.titleSegments} />
          </Link>
        ) : (
          <a href={hit.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
            <Highlighted segments={hit.titleSegments} />
          </a>
        )}
      </h2>

      {hit.text && (
        <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted">
          <Highlighted segments={hit.snippet} />
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
        <Link
          href={`/szukaj?podobne=${encodeURIComponent(`${hit.kind}:${hit.refId}`)}`}
          className="font-medium text-foreground underline-offset-2 hover:underline"
        >
          Podobne →
        </Link>
        {external && (
          <a href={external} target="_blank" rel="noopener noreferrer" className="text-muted hover:text-foreground">
            Źródło ↗
          </a>
        )}
        {hit.matchedChunks > 1 && <span className="text-muted">{hit.matchedChunks} pasujące fragmenty</span>}
        <span className="ml-auto text-muted" title="Pozycja w rankingu pełnotekstowym / semantycznym">
          {hit.ftsRank ? `tekst #${hit.ftsRank}` : ""}
          {hit.ftsRank && hit.vectorRank ? " · " : ""}
          {hit.vectorRank ? `znaczenie #${hit.vectorRank}` : ""}
        </span>
      </div>
    </article>
  );
}
