import Link from "next/link";
import type { Metadata } from "next";
import { Search, SearchX, Sparkle } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getDomainFilter } from "@/lib/domain-filter.server";
import { DomainScopeNote } from "@/components/shell/DomainScopeNote";
import { SEARCH_SOURCES, parseSearchParams, type SearchPageParams } from "@/lib/search/params";
import { runSearch } from "@/lib/search/service";
import { DOC_TYPES, DOC_TYPE_LABEL } from "@/lib/search/types";
import { pluralizePL } from "@/lib/labels";
import { Card, EmptyState, FilterChip, FormMessage, PageHeader, Select, buttonClasses, controlClasses } from "@/components/ui";
import { ResultCard } from "./ResultCard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Szukaj" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function dayValue(d: Date | undefined): string {
  return d ? d.toISOString().slice(0, 10) : "";
}

/** URL z bieżącymi filtrami i podmienionymi typami (do chipów z licznikami). */
function hrefWithTypes(params: SearchPageParams, docTypes: string[]): string {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  for (const t of docTypes) sp.append("typ", t);
  if (params.source) sp.set("zrodlo", params.source);
  if (params.domainSlug) sp.set("dziedzina", params.domainSlug);
  if (params.from) sp.set("od", dayValue(params.from));
  if (params.to) sp.set("do", dayValue(params.to));
  return `/szukaj?${sp.toString()}`;
}

const MODE_LABEL = {
  hybrid: "hybrydowo (pełny tekst + znaczenie)",
  fts: "pełnotekstowo",
  vector: "semantycznie (znaczenie)",
  browse: "najnowsze",
} as const;

function ResultList({ children }: { children: React.ReactNode }) {
  return <ol className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs">{children}</ol>;
}

export default async function SzukajPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const params = parseSearchParams(await searchParams);
  // Dziedzina z URL ma pierwszeństwo przed globalnym filtrem branż (ciasteczko).
  const df = await getDomainFilter(user, params.domainSlug);
  const domains = df.domains;
  const out = await runSearch(user, { ...params, domainSlugs: df.query.domainSlugs });
  const domainMap = new Map(domains.map((d) => [d.id, d]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={<span lang="en">One Intelligence</span>}
        title="Wyszukiwanie kontekstowe"
        description={
          <>
            Jedno pole dla wszystkich kanałów: akty i projekty, posiedzenia komisji, wypowiedzi, media. Szukamy po słowach
            (z odmianą) i po znaczeniu — „wsparcie dla OZE” znajdzie też „promowanie wytwarzania energii z odnawialnych
            źródeł”. Składnia:{" "}
            <code className="rounded bg-sunken px-1 font-mono text-[0.8125rem] text-secondary">&quot;dokładna fraza&quot;</code>,{" "}
            <code className="rounded bg-sunken px-1 font-mono text-[0.8125rem] text-secondary">-wyklucz</code>.
          </>
        }
      />

      <DomainScopeNote urlDomain={df.urlDomain} clearUrlHref={hrefWithTypes({ ...params, domainSlug: undefined }, params.docTypes)} />

      <Card as="section" aria-label="Kryteria wyszukiwania">
        <form action="/szukaj" method="get" role="search" className="flex flex-col gap-4">
          <div className="flex gap-2">
            <label className="relative flex-1">
              <span className="sr-only">Szukaj we wszystkich kanałach</span>
              <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="search"
                name="q"
                defaultValue={params.q}
                placeholder="np. morskie farmy wiatrowe, refundacja leków…"
                className={`${controlClasses} h-12 pl-10 pr-3 text-[0.9375rem]`}
                maxLength={500}
                autoFocus
              />
            </label>
            <button type="submit" className={buttonClasses({ variant: "primary", size: "lg", className: "h-12" })}>
              Szukaj
            </button>
          </div>

          <fieldset>
            <legend className="mb-2 text-[0.8125rem] font-medium text-secondary">Typ dokumentu</legend>
            <div className="flex flex-wrap gap-1.5">
              {DOC_TYPES.map((t) => (
                <label
                  key={t}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-[0.8125rem] font-medium text-secondary transition-colors hover:border-border-strong has-[:checked]:border-accent/40 has-[:checked]:bg-accent-soft has-[:checked]:text-accent-text has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent"
                >
                  <input type="checkbox" name="typ" value={t} defaultChecked={params.docTypes.includes(t)} className="sr-only" />
                  {DOC_TYPE_LABEL[t]}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Select name="dziedzina" aria-label="Dziedzina" defaultValue={params.domainSlug ?? ""} wrapperClassName="w-full">
              <option value="">
                {df.selected.length ? `Wg filtra branż (${df.selected.length})` : "Wszystkie dziedziny"}
              </option>
              {domains.map((d) => (
                <option key={d.id} value={d.slug}>
                  {d.name}
                </option>
              ))}
            </Select>
            <Select name="zrodlo" aria-label="Źródło" defaultValue={params.source ?? ""} wrapperClassName="w-full">
              <option value="">Wszystkie źródła</option>
              {SEARCH_SOURCES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
            <label className="flex min-w-0 items-center gap-2 text-xs text-muted">
              od
              <input type="date" name="od" defaultValue={dayValue(params.from)} className={`${controlClasses} h-10 min-w-0 px-2`} />
            </label>
            <label className="flex min-w-0 items-center gap-2 text-xs text-muted">
              do
              <input type="date" name="do" defaultValue={dayValue(params.to)} className={`${controlClasses} h-10 min-w-0 px-2`} />
            </label>
          </div>
        </form>
      </Card>

      {out.type === "similar" ? (
        <section className="flex flex-col gap-3" aria-label="Podobne dokumenty">
          {out.result.source ? (
            <p className="inline-flex flex-wrap items-center gap-1.5 text-sm text-muted">
              <Sparkle size={14} aria-hidden="true" className="text-accent-text" />
              Dokumenty podobne do:
              <Link href={out.result.source.url} className="rounded-sm font-medium text-foreground hover:underline">
                {out.result.source.title}
              </Link>
              <span className="text-xs">
                ({out.result.mode === "vector" ? "podobieństwo znaczeniowe" : "wspólne słowa kluczowe"})
              </span>
            </p>
          ) : (
            <EmptyState compact title="Nie znaleziono dokumentu źródłowego" />
          )}
          {out.result.hits.length > 0 && (
            <ResultList>
              {out.result.hits.map((hit) => (
                <ResultCard key={`${hit.kind}:${hit.refId}`} hit={hit} domains={domainMap} />
              ))}
            </ResultList>
          )}
          {out.result.source && out.result.hits.length === 0 && <EmptyState compact title="Brak podobnych dokumentów" />}
        </section>
      ) : (
        <section className="flex flex-col gap-3" aria-label="Wyniki">
          <p className="text-[0.8125rem] text-muted" aria-live="polite">
            <span className="tnum font-medium text-secondary">{out.result.total}</span>{" "}
            {pluralizePL(out.result.total, "dokument", "dokumenty", "dokumentów")} · {MODE_LABEL[out.result.mode]} ·{" "}
            <span className="tnum">{out.result.tookMs} ms</span>
          </p>
          {Object.keys(out.result.typeCounts).length > 0 && (
            <div className="relative -mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:overflow-visible sm:px-0 sm:pb-0">
              <div className="flex w-max gap-1.5 sm:w-auto sm:flex-wrap" role="group" aria-label="Zawęź do typu">
                {Object.entries(out.result.typeCounts)
                  .sort((a, b) => b[1] - a[1])
                  .map(([type, count]) => {
                    const active = params.docTypes.length === 1 && params.docTypes[0] === type;
                    return (
                      <FilterChip key={type} active={active} href={hrefWithTypes(params, active ? [] : [type])} count={count}>
                        {DOC_TYPE_LABEL[type as keyof typeof DOC_TYPE_LABEL] ?? type}
                      </FilterChip>
                    );
                  })}
              </div>
            </div>
          )}
          {out.result.vectorError && (
            <FormMessage tone="info">Wyszukiwanie semantyczne jest chwilowo niedostępne — pokazuję wyniki pełnotekstowe.</FormMessage>
          )}
          {out.result.hits.length > 0 ? (
            <ResultList>
              {out.result.hits.map((hit) => (
                <ResultCard key={`${hit.kind}:${hit.refId}`} hit={hit} domains={domainMap} />
              ))}
            </ResultList>
          ) : (
            <EmptyState
              icon={<SearchX size={18} aria-hidden="true" />}
              title="Brak wyników"
              description="Spróbuj innych słów, usuń filtry albo opisz temat własnymi słowami."
            />
          )}
        </section>
      )}
    </div>
  );
}
