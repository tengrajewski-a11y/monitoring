import Link from "next/link";
import { ArrowUpRight, Sparkle } from "lucide-react";
import { DOC_TYPE_LABEL, type DocType, type SnippetSegment } from "@/lib/search/types";
import type { SearchHit } from "@/lib/search/search";
import { channelForSource, type ChannelId } from "@/lib/channels";
import { Badge, ChannelIcon, DomainChip } from "@/components/ui";

export type DomainInfo = { id: string; name: string; color: string };

const SOURCE_LABEL: Record<string, string> = {
  SEJM: "Sejm RP",
  RCL: "RCL",
  EUR_LEX: "EUR-Lex",
  KOMISJE: "Komisje sejmowe",
  MEDIA: "Media",
  SOCIAL: "Social media",
  DZIENNIK: "Dziennik agencji",
};

export function Highlighted({ segments }: { segments: SnippetSegment[] }) {
  return (
    <>
      {segments.map((s, i) =>
        s.hit ? (
          <mark key={i} className="rounded-[3px] bg-accent/15 px-0.5 font-medium text-foreground">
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

/** Kanał trafienia (ikona): platforma social → źródło → typ dokumentu. */
function hitChannel(hit: SearchHit): ChannelId | string {
  const platform = typeof hit.meta.platform === "string" ? channelForSource(hit.meta.platform) : null;
  if (platform) return platform.id;
  if (hit.docType === "wypowiedz") return hit.source === "KOMISJE" ? "KOMISJE" : "POSIEDZENIA";
  if (hit.docType === "posiedzenie" || hit.docType === "transkrypcja") return "KOMISJE";
  return channelForSource(hit.source)?.id ?? hit.source ?? "";
}

const dateFmt = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", year: "numeric" });

export function ResultCard({ hit, domains }: { hit: SearchHit; domains: Map<string, DomainInfo> }) {
  const external = safeExternalUrl(hit.meta.externalUrl);
  const internal = hit.url.startsWith("/");
  const hitDomains = hit.domainIds.map((id) => domains.get(id)).filter((d): d is DomainInfo => Boolean(d));

  return (
    <li className="flex gap-3 border-b border-border px-4 py-4 last:border-0 sm:px-5">
      <ChannelIcon channel={hitChannel(hit)} size="md" className="mt-0.5" />
      <article className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <span className="font-medium text-secondary">{DOC_TYPE_LABEL[hit.docType as DocType] ?? hit.docType}</span>
          {hit.source && (
            <>
              <span aria-hidden="true">·</span>
              <span>{SOURCE_LABEL[hit.source] ?? hit.source}</span>
            </>
          )}
          {hit.date && (
            <time className="tnum ml-auto whitespace-nowrap" dateTime={new Date(hit.date).toISOString()}>
              {dateFmt.format(new Date(hit.date))}
            </time>
          )}
        </div>

        <h2 className="mt-1 text-[0.9375rem] font-semibold leading-snug text-foreground">
          {internal ? (
            <Link href={hit.url} className="rounded-sm hover:underline hover:decoration-border-strong hover:underline-offset-2">
              <Highlighted segments={hit.titleSegments} />
            </Link>
          ) : (
            <a href={hit.url} target="_blank" rel="noopener noreferrer" className="rounded-sm hover:underline">
              <Highlighted segments={hit.titleSegments} />
            </a>
          )}
        </h2>

        {hit.text && (
          <p className="mt-1.5 line-clamp-4 whitespace-pre-line break-words text-sm leading-relaxed text-secondary">
            <Highlighted segments={hit.snippet} />
          </p>
        )}

        {hitDomains.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {hitDomains.map((d) => (
              <DomainChip key={d.id} name={d.name} color={d.color} size="xs" />
            ))}
          </div>
        )}

        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <Link
            href={`/szukaj?podobne=${encodeURIComponent(`${hit.kind}:${hit.refId}`)}`}
            className="inline-flex items-center gap-1 rounded-sm font-medium text-accent-text hover:underline"
          >
            <Sparkle size={12} aria-hidden="true" />
            Podobne
          </Link>
          {external && (
            <a href={external} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-sm text-secondary hover:underline">
              Źródło
              <ArrowUpRight size={12} aria-hidden="true" />
              <span className="sr-only">(otwiera się w nowej karcie)</span>
            </a>
          )}
          {hit.matchedChunks > 1 && <Badge>{hit.matchedChunks} pasujące fragmenty</Badge>}
          <span className="tnum ml-auto text-subtle" title="Pozycja w rankingu pełnotekstowym / semantycznym">
            {hit.ftsRank ? `tekst #${hit.ftsRank}` : ""}
            {hit.ftsRank && hit.vectorRank ? " · " : ""}
            {hit.vectorRank ? `znaczenie #${hit.vectorRank}` : ""}
          </span>
        </div>
      </article>
    </li>
  );
}
