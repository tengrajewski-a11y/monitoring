import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { firstParam } from "@/lib/search-params";
import { parseStatementSearchParams, SEARCH_PAGE_SIZE } from "@/lib/sejm/params";
import { getSearchFilterOptions } from "@/lib/sejm/queries";
import { searchStatements, searchStatementSpeakers } from "@/lib/sejm/search";
import { formatDayPL, formatTimePL, isoDay, SOURCE_LABEL_PL } from "@/lib/sejm/format";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

function pageHref(sp: SP, page: number): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    const val = firstParam(v);
    if (val && k !== "strona") params.set(k, val);
  }
  if (page > 1) params.set("strona", String(page));
  return `/sejm/szukaj?${params.toString()}`;
}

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
  const inputCls = "mt-1 rounded-md border border-border bg-surface px-3 py-2 text-sm";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/sejm" className="text-sm text-muted hover:text-foreground">
          ← Posiedzenia Sejmu
        </Link>
        <h1 className="mt-2 font-brand text-2xl text-foreground sm:text-3xl">Kto i kiedy mówił o…</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Wyszukiwanie w stenogramach posiedzeń Sejmu i zapisach posiedzeń komisji. Polskie znaki są opcjonalne, słowa
          od 4 liter dopasowują też odmiany (np. „energetyk” → energetyka, energetyki). Frazę ujmij w „cudzysłów”.
        </p>
      </div>

      <form action="/sejm/szukaj" className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-4">
        <label className="flex flex-col text-xs text-muted sm:col-span-4">
          Szukane słowa
          <input name="q" defaultValue={q} placeholder='np. "elektrownia jądrowa" lokalizacja' className={inputCls} />
        </label>
        <label className="flex flex-col text-xs text-muted">
          Mówca
          <input name="mowca" defaultValue={filters.speaker ?? ""} className={inputCls} />
        </label>
        <label className="flex flex-col text-xs text-muted">
          Klub
          <select name="klub" defaultValue={filters.club ?? ""} className={inputCls}>
            <option value="">wszystkie</option>
            {options.clubs.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs text-muted">
          Źródło
          <select
            name="zrodlo"
            defaultValue={filters.source === "PLENARY" ? "plenarne" : filters.source === "COMMITTEE" ? "komisje" : ""}
            className={inputCls}
          >
            <option value="">plenarne i komisje</option>
            <option value="plenarne">posiedzenia Sejmu</option>
            <option value="komisje">posiedzenia komisji</option>
          </select>
        </label>
        <label className="flex flex-col text-xs text-muted">
          Komisja
          <select name="komisja" defaultValue={filters.committeeCode ?? ""} className={inputCls}>
            <option value="">dowolna</option>
            {options.committees.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs text-muted">
          Od
          <input type="date" name="od" defaultValue={filters.from ? isoDay(filters.from) : ""} className={inputCls} />
        </label>
        <label className="flex flex-col text-xs text-muted">
          Do
          <input type="date" name="do" defaultValue={filters.to ? isoDay(filters.to) : ""} className={inputCls} />
        </label>
        <label className="flex flex-col text-xs text-muted">
          Kolejność
          <select name="sort" defaultValue={filters.sort === "date" ? "data" : ""} className={inputCls}>
            <option value="">trafność</option>
            <option value="data">najnowsze</option>
          </select>
        </label>
        {filters.mpSejmId && <input type="hidden" name="posel" value={filters.mpSejmId} />}
        <div className="flex items-end">
          <button type="submit" className="w-full rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background">
            Szukaj
          </button>
        </div>
      </form>

      {speakers.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-foreground">Kto mówił</h2>
          <ul className="flex flex-wrap gap-2 text-xs">
            {speakers.map((sp2) => (
              <li key={`${sp2.speakerName}-${sp2.mpSejmId ?? ""}`} className="rounded-md border border-border bg-surface px-2 py-1">
                {sp2.mpSejmId ? (
                  <Link href={`/ludzie/${sp2.mpSejmId}`} className="font-medium hover:underline">
                    {sp2.speakerName}
                  </Link>
                ) : (
                  <span className="font-medium">{sp2.speakerName}</span>
                )}
                {sp2.club ? ` (${sp2.club})` : ""} · {sp2.statements}× · ostatnio {formatDayPL(sp2.lastDate)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(q || result.total > 0) && <p className="text-sm text-muted">Znaleziono: {result.total}</p>}

      <ol className="flex flex-col gap-3">
        {result.hits.map((h) => (
          <li key={h.id} className="rounded-lg border border-border bg-surface p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-medium text-foreground">
                {h.speakerFunction ? `${h.speakerFunction} ` : ""}
                {h.mpSejmId ? (
                  <Link href={`/ludzie/${h.mpSejmId}`} className="hover:underline">
                    {h.speakerName}
                  </Link>
                ) : (
                  h.speakerName
                )}
                {h.club ? ` (${h.club})` : ""}
              </span>
              <span className="text-xs text-muted">
                {formatDayPL(h.date)}
                {h.startTime ? `, ${formatTimePL(h.startTime)}` : ""}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted">
              {SOURCE_LABEL_PL[h.source]}:{" "}
              {h.source === "PLENARY" ? (
                <Link href={`/sejm/${h.sittingNumber}/${isoDay(h.date)}`} className="hover:underline">
                  {h.sittingNumber}. posiedzenie
                </Link>
              ) : (
                <Link href={`/sejm/komisje/${h.committeeCode}/${h.committeeSittingNumber}#w${h.num}`} className="hover:underline">
                  {h.committeeName}, posiedzenie nr {h.committeeSittingNumber}
                </Link>
              )}
              {h.agendaItem ? ` — ${h.agendaItem.slice(0, 200)}` : ""}
            </p>
            <p className="mt-2 text-sm text-muted">{h.snippet}</p>
            <div className="mt-2 flex flex-wrap gap-4 text-xs">
              <Link href={`/sejm/wypowiedz/${h.id}`} className="font-medium text-foreground hover:underline">
                Cała wypowiedź
              </Link>
              {h.videoUrl && (
                <a href={h.videoUrl} target="_blank" rel="noopener noreferrer" className="text-muted hover:underline">
                  Fragment nagrania (HLS) ↗
                </a>
              )}
            </div>
          </li>
        ))}
      </ol>

      {pages > 1 && (
        <nav className="flex items-center gap-3 text-sm">
          {page > 1 && <Link href={pageHref(sp, page - 1)}>← Poprzednia</Link>}
          <span className="text-muted">
            Strona {page} z {pages}
          </span>
          {page < pages && <Link href={pageHref(sp, page + 1)}>Następna →</Link>}
        </nav>
      )}
    </div>
  );
}
