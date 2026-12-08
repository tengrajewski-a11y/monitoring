import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, PlayCircle } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { ChannelIcon } from "@/components/ui/ChannelIcon";

/** Mówca: funkcja + nazwisko (link do profilu posła) + klub. */
export function Speaker({
  name,
  fn,
  mpSejmId,
  club,
}: {
  name: string;
  fn?: string | null;
  mpSejmId?: number | null;
  club?: string | null;
}) {
  return (
    <>
      {fn && <span className="font-normal text-muted">{fn} </span>}
      {mpSejmId ? (
        <Link href={`/ludzie/${mpSejmId}`} className="rounded-sm hover:underline hover:underline-offset-2">
          {name}
        </Link>
      ) : (
        name
      )}
      {club && <span className="ml-1.5 align-middle text-xs font-medium text-muted">({club})</span>}
    </>
  );
}

/**
 * Wypowiedź (stenogram Sejmu / zapis komisji) — wspólny wzorzec dla
 * stron Sejmu, wyszukiwarki i profilu posła.
 */
export function StatementItem({
  id,
  anchor,
  source,
  title,
  meta,
  context,
  body,
  fullText = false,
  flags,
  videoUrl,
  showLink = true,
}: {
  id: string;
  anchor?: string;
  source: "PLENARY" | "COMMITTEE";
  title: ReactNode;
  meta?: ReactNode;
  context?: ReactNode;
  body?: ReactNode;
  fullText?: boolean;
  flags?: string[];
  videoUrl?: string | null;
  showLink?: boolean;
}) {
  return (
    <li id={anchor} className="flex scroll-mt-20 gap-3 border-b border-border px-4 py-4 last:border-0 sm:px-5">
      <ChannelIcon channel={source === "PLENARY" ? "POSIEDZENIA" : "KOMISJE"} size="md" className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="text-sm font-semibold text-foreground">{title}</p>
          {meta && <p className="tnum text-xs text-muted">{meta}</p>}
        </div>
        {flags && flags.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {flags.map((f) => (
              <Badge key={f}>{f}</Badge>
            ))}
          </div>
        )}
        {context && <div className="mt-1 text-xs leading-relaxed text-muted">{context}</div>}
        {body && (
          <div
            className={
              fullText
                ? "mt-2 whitespace-pre-line text-sm leading-relaxed text-secondary"
                : "mt-2 text-sm leading-relaxed text-secondary"
            }
          >
            {body}
          </div>
        )}
        {(showLink || videoUrl) && (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {showLink && (
              <Link href={`/sejm/wypowiedz/${id}`} className="rounded-sm font-medium text-accent-text hover:underline">
                Cała wypowiedź
              </Link>
            )}
            {videoUrl && (
              <a
                href={videoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-sm text-secondary hover:underline"
              >
                <PlayCircle size={13} aria-hidden="true" />
                Fragment nagrania
                <ArrowUpRight size={12} aria-hidden="true" />
                <span className="sr-only">(otwiera się w nowej karcie)</span>
              </a>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** Lista wypowiedzi (karta z separatorami). */
export function StatementList({ children }: { children: ReactNode }) {
  return <ol className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs">{children}</ol>;
}

/** Link zewnętrzny w stylu przycisku drugorzędnego (PDF, nagranie, źródło). */
export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[0.8125rem] font-medium text-secondary shadow-xs transition-colors hover:border-border-strong hover:text-foreground"
    >
      {children}
      <ArrowUpRight size={14} aria-hidden="true" />
      <span className="sr-only">(otwiera się w nowej karcie)</span>
    </a>
  );
}
