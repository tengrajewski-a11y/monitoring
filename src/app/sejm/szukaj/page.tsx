import Link from "next/link";
import type { Metadata } from "next";
import { MessageSquareQuote, Search } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { firstParam } from "@/lib/search-params";
import { parseStatementSearchParams, SEARCH_PAGE_SIZE } from "@/lib/sejm/params";
import { getSearchFilterOptions } from "@/lib/sejm/queries";
import { searchStatements, searchStatementSpeakers } from "@/lib/sejm/search";
import { formatDayPL, formatTimePL, isoDay, SOURCE_LABEL_PL } from "@/lib/sejm/format";
import { pluralizePL } from "@/lib/labels";
import { Card, EmptyState, Field, PageHeader, Pagination, Section, Select, buttonClasses, controlClasses } from "@/components/ui";
import { Speaker, StatementItem, StatementList } from "@/components/sejm/StatementItem";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Szukaj w stenogramach" };

type SP = Record<string, string | string[] | undefined>;

export default async function SejmSearchPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const { q, page, filters } = parseStatementSearchParams(sp);
  const [options, result, speakers] = await Promise.all([
    getSearchFilterOptions(user),
    searchStatements(q, filters),
    searchStatementSpeakers(q, { ...filters, limit: undefined, offset: undefined }),
  ]);
  const pages = Math.ceil(result.total / SEARCH_PAGE_SIZE);
  const pageParams: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(sp)) if (k !== "strona") pageParams[k] = firstParam(v);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: "/sejm", label: "Posiedzenia Sejmu" }}
        eyebrow="Sejm · wyszukiwarka"
        title="Kto i kiedy mówił o…"
        description="Stenogramy posiedzeń Sejmu i zapisy posiedzeń komisji. Polskie znaki są opcjonalne, słowa od 4 liter dopasowują odmiany (np. „energetyk” → energetyka, energetyki). Frazę ujmij w „cudzysłów”."
      />

      <Card as="section" aria-label="Kryteria wyszukiwania">
        <form action="/sejm/szukaj" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="relative sm:col-span-2 lg:col-span-4">
            <span className="sr-only">Szukane słowa</span>
            <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder='np. "elektrownia jądrowa" lokalizacja'
              className={`${controlClasses} h-11 pl-10 pr-3`}
            />
          </label>
          <Field label="Mówca" htmlFor="f-mowca">
            <input id="f-mowca" name="mowca" defaultValue={filters.speaker ?? ""} className={`${controlClasses} h-10 px-3`} />
          </Field>
          <Field label="Klub" htmlFor="f-klub">
            <Select id="f-klub" name="klub" defaultValue={filters.club ?? ""} wrapperClassName="w-full">
              <option value="">Wszystkie</option>
              {options.clubs.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Źródło" htmlFor="f-zrodlo">
            <Select
              id="f-zrodlo"
              name="zrodlo"
              defaultValue={filters.source === "PLENARY" ? "plenarne" : filters.source === "COMMITTEE" ? "komisje" : ""}
              wrapperClassName="w-full"
            >
              <option value="">Plenarne i komisje</option>
              <option value="plenarne">Posiedzenia Sejmu</option>
              <option value="komisje">Posiedzenia komisji</option>
            </Select>
          </Field>
          <Field label="Komisja" htmlFor="f-komisja">
            <Select id="f-komisja" name="komisja" defaultValue={filters.committeeCode ?? ""} wrapperClassName="w-full">
              <option value="">Dowolna</option>
              {options.committees.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Od" htmlFor="f-od">
            <input id="f-od" type="date" name="od" defaultValue={filters.from ? isoDay(filters.from) : ""} className={`${controlClasses} h-10 px-3`} />
          </Field>
          <Field label="Do" htmlFor="f-do">
            <input id="f-do" type="date" name="do" defaultValue={filters.to ? isoDay(filters.to) : ""} className={`${controlClasses} h-10 px-3`} />
          </Field>
          <Field label="Kolejność" htmlFor="f-sort">
            <Select id="f-sort" name="sort" defaultValue={filters.sort === "date" ? "data" : ""} wrapperClassName="w-full">
              <option value="">Trafność</option>
              <option value="data">Najnowsze</option>
            </Select>
          </Field>
          {filters.mpSejmId && <input type="hidden" name="posel" value={filters.mpSejmId} />}
          <div className="flex items-end">
            <button type="submit" className={buttonClasses({ variant: "primary", className: "w-full" })}>
              Szukaj
            </button>
          </div>
        </form>
      </Card>

      {speakers.length > 0 && (
        <Section title="Kto mówił" description="Mówcy z największą liczbą trafień">
          <ul className="flex flex-wrap gap-1.5">
            {speakers.map((sp2) => (
              <li
                key={`${sp2.speakerName}-${sp2.mpSejmId ?? ""}`}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted"
              >
                <span className="min-w-0 truncate font-medium text-foreground">
                  {sp2.mpSejmId ? (
                    <Link href={`/ludzie/${sp2.mpSejmId}`} className="rounded-sm hover:underline">
                      {sp2.speakerName}
                    </Link>
                  ) : (
                    sp2.speakerName
                  )}
                </span>
                {sp2.club && <span>({sp2.club})</span>}
                <span className="tnum whitespace-nowrap">· {sp2.statements}× · {formatDayPL(sp2.lastDate)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {(q || result.total > 0) && (
        <p className="text-[0.8125rem] text-muted" aria-live="polite">
          Znaleziono <span className="tnum font-medium text-secondary">{result.total}</span>{" "}
          {pluralizePL(result.total, "wypowiedź", "wypowiedzi", "wypowiedzi")}
        </p>
      )}

      {result.hits.length > 0 ? (
        <StatementList>
          {result.hits.map((h) => (
            <StatementItem
              key={h.id}
              id={h.id}
              source={h.source}
              title={<Speaker name={h.speakerName} fn={h.speakerFunction} mpSejmId={h.mpSejmId} club={h.club} />}
              meta={`${formatDayPL(h.date)}${h.startTime ? `, ${formatTimePL(h.startTime)}` : ""}`}
              context={
                <>
                  {SOURCE_LABEL_PL[h.source]}:{" "}
                  {h.source === "PLENARY" ? (
                    <Link href={`/sejm/${h.sittingNumber}/${isoDay(h.date)}`} className="rounded-sm font-medium text-secondary hover:underline">
                      {h.sittingNumber}. posiedzenie
                    </Link>
                  ) : (
                    <Link
                      href={`/sejm/komisje/${h.committeeCode}/${h.committeeSittingNumber}#w${h.num}`}
                      className="rounded-sm font-medium text-secondary hover:underline"
                    >
                      {h.committeeName}, posiedzenie nr {h.committeeSittingNumber}
                    </Link>
                  )}
                  {h.agendaItem ? ` — ${h.agendaItem.slice(0, 200)}` : ""}
                </>
              }
              body={h.snippet}
              videoUrl={h.videoUrl}
            />
          ))}
        </StatementList>
      ) : (
        q && (
          <EmptyState
            icon={<MessageSquareQuote size={18} aria-hidden="true" />}
            title="Brak wypowiedzi dla tego zapytania"
            description="Spróbuj krótszej frazy, innej odmiany słowa lub poszerz zakres dat."
          />
        )
      )}

      <Pagination base="/sejm/szukaj" params={pageParams} page={page} pages={pages} />
    </div>
  );
}
