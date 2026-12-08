import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDomains } from "@/lib/queries";
import { SEARCH_SOURCES, parseSearchParams, type SearchPageParams } from "@/lib/search/params";
import { runSearch } from "@/lib/search/service";
import { DOC_TYPES, DOC_TYPE_LABEL } from "@/lib/search/types";
import { ResultCard } from "./ResultCard";

export const dynamic = "force-dynamic";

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

export default async function SzukajPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const params = parseSearchParams(await searchParams);
  const [domains, out] = await Promise.all([getDomains(user), runSearch(user, params)]);
  const domainMap = new Map(domains.map((d) => [d.id, d]));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted">One Intelligence</p>
        <h1 className="mt-2 font-brand text-2xl text-foreground sm:text-3xl">Wyszukiwanie kontekstowe</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Jedno pole dla wszystkich kanałów: akty i projekty, posiedzenia komisji, wypowiedzi, media. Szukamy po słowach
          (z odmianą) i po znaczeniu — „wsparcie dla OZE” znajdzie też „promowanie wytwarzania energii z
          odnawialnych źródeł”. Składnia: <code>&quot;dokładna fraza&quot;</code>, <code>-wyklucz</code>.
        </p>
      </div>

      <form action="/szukaj" method="get" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
        <div className="flex gap-2">
          <input
            name="q"
            defaultValue={params.q}
            placeholder="np. morskie farmy wiatrowe, refundacja leków, „krajowy system cyberbezpieczeństwa”"
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground"
            maxLength={500}
            autoFocus
          />
          <button type="submit" className="shrink-0 rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background">
            Szukaj
          </button>
        </div>

        <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
          <legend className="sr-only">Typ dokumentu</legend>
          {DOC_TYPES.map((t) => (
            <label key={t} className="flex items-center gap-1.5 text-xs text-muted">
              <input type="checkbox" name="typ" value={t} defaultChecked={params.docTypes.includes(t)} />
              {DOC_TYPE_LABEL[t]}
            </label>
          ))}
        </fieldset>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <select
            name="dziedzina"
            defaultValue={params.domainSlug ?? ""}
            className="rounded-md border border-border bg-background px-2 py-2 text-sm"
          >
            <option value="">Wszystkie dziedziny</option>
            {domains.map((d) => (
              <option key={d.id} value={d.slug}>
                {d.name}
              </option>
            ))}
          </select>
          <select
            name="zrodlo"
            defaultValue={params.source ?? ""}
            className="rounded-md border border-border bg-background px-2 py-2 text-sm"
          >
            <option value="">Wszystkie źródła</option>
            {SEARCH_SOURCES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-xs text-muted">
            od
            <input
              type="date"
              name="od"
              defaultValue={dayValue(params.from)}
              className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-muted">
            do
            <input
              type="date"
              name="do"
              defaultValue={dayValue(params.to)}
              className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
            />
          </label>
        </div>
      </form>

      {out.type === "similar" ? (
        <section className="flex flex-col gap-3">
          {out.result.source ? (
            <p className="text-sm text-muted">
              Dokumenty podobne do:{" "}
              <Link href={out.result.source.url} className="font-medium text-foreground hover:underline">
                {out.result.source.title}
              </Link>{" "}
              <span className="text-xs">
                ({out.result.mode === "vector" ? "podobieństwo znaczeniowe" : "wspólne słowa kluczowe"})
              </span>
            </p>
          ) : (
            <p className="text-sm text-muted">Nie znaleziono dokumentu źródłowego.</p>
          )}
          {out.result.hits.map((hit) => (
            <ResultCard key={`${hit.kind}:${hit.refId}`} hit={hit} domains={domainMap} />
          ))}
          {out.result.source && out.result.hits.length === 0 && (
            <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted">
              Brak podobnych dokumentów.
            </p>
          )}
        </section>
      ) : (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted">
              {out.result.total} {out.result.total === 1 ? "dokument" : "dokumentów"} · {MODE_LABEL[out.result.mode]} ·{" "}
              {out.result.tookMs} ms
            </span>
            {Object.entries(out.result.typeCounts)
              .sort((a, b) => b[1] - a[1])
              .map(([type, count]) => {
                const active = params.docTypes.length === 1 && params.docTypes[0] === type;
                return (
                  <Link
                    key={type}
                    href={hrefWithTypes(params, active ? [] : [type])}
                    className={`rounded-full border px-2 py-0.5 ${
                      active ? "border-foreground bg-foreground text-background" : "border-border text-muted hover:text-foreground"
                    }`}
                  >
                    {DOC_TYPE_LABEL[type as keyof typeof DOC_TYPE_LABEL] ?? type} ({count})
                  </Link>
                );
              })}
          </div>
          {out.result.vectorError && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Wyszukiwanie semantyczne jest chwilowo niedostępne — pokazuję wyniki pełnotekstowe.
            </p>
          )}
          {out.result.hits.map((hit) => (
            <ResultCard key={`${hit.kind}:${hit.refId}`} hit={hit} domains={domainMap} />
          ))}
          {out.result.hits.length === 0 && (
            <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted">
              Brak wyników. Spróbuj innych słów, usuń filtry albo opisz temat własnymi słowami.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
