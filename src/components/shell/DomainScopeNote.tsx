"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import { ListFilter, Link2, X } from "lucide-react";
import { DomainIcon } from "@/components/ui/DomainIcon";
import { useDomainFilter } from "./DomainFilter";

/**
 * Wskaźnik aktywnego zawężenia dziedzin na stronie:
 *  - dziedzina z parametru URL (ma pierwszeństwo przed filtrem globalnym) —
 *    z linkiem „Pokaż wg filtra branż”,
 *  - filtr globalny (opcjonalnie, gdy strona nie ma własnych chipów) — z „Wyczyść”.
 */
export function DomainScopeNote({
  urlDomain,
  clearUrlHref,
  showGlobal = true,
}: {
  urlDomain?: { slug: string; name: string; color: string; icon: string | null } | null;
  clearUrlHref?: string;
  showGlobal?: boolean;
}) {
  const ctx = useDomainFilter();

  if (urlDomain) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-border bg-surface px-3 py-2 text-[0.8125rem] text-secondary">
        <span className="inline-flex items-center gap-1.5 text-muted">
          <Link2 size={14} aria-hidden="true" />
          Dziedzina z linku:
        </span>
        <span
          className="dm-chip inline-flex h-7 items-center gap-1.5 rounded-full border pl-1 pr-2.5 font-medium text-foreground"
          style={{ "--d": urlDomain.color } as CSSProperties}
        >
          <DomainIcon icon={urlDomain.icon} slug={urlDomain.slug} color={urlDomain.color} size="xs" className="rounded-full" />
          {urlDomain.name}
        </span>
        {clearUrlHref && (
          <Link href={clearUrlHref} className="ml-auto inline-flex items-center gap-1 rounded-md font-medium text-accent-text hover:underline">
            <ListFilter size={14} aria-hidden="true" />
            {ctx && ctx.selected.length > 0 ? "Pokaż wg filtra branż" : "Pokaż wszystkie branże"}
          </Link>
        )}
      </div>
    );
  }

  if (!showGlobal || !ctx || ctx.selected.length === 0) return null;
  const selected = ctx.domains.filter((d) => ctx.selected.includes(d.slug));
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-[0.8125rem] text-accent-text"
      aria-live="polite"
    >
      <span className="inline-flex items-center gap-1.5 font-medium">
        <ListFilter size={14} aria-hidden="true" />
        Filtr branż:
      </span>
      <span className="flex flex-wrap gap-1.5">
        {selected.map((d) => (
          <span
            key={d.slug}
            className="dm-chip inline-flex h-6 items-center gap-1.5 rounded-full border bg-surface pl-0.5 pr-2 text-xs font-medium text-foreground"
            style={{ "--d": d.color } as CSSProperties}
          >
            <DomainIcon icon={d.icon} slug={d.slug} color={d.color} size="xs" className="rounded-full" />
            {d.name}
          </span>
        ))}
      </span>
      <button
        type="button"
        onClick={ctx.clear}
        className="ml-auto inline-flex h-7 items-center gap-1 rounded-md px-1.5 font-medium hover:bg-accent/10"
      >
        <X size={14} aria-hidden="true" />
        Wyczyść
      </button>
    </div>
  );
}
