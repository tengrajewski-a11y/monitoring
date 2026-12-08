import Link from "next/link";
import type { Metadata } from "next";
import { Search } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getRecentCommitteeRecords, getRecentPlenarySittings } from "@/lib/sejm/queries";
import { formatDayPL, formatDayShort, isoDay } from "@/lib/sejm/format";
import { Badge, ChannelIcon, EmptyState, PageHeader, Section, buttonClasses, controlClasses } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Sejm" };

export default async function SejmPage() {
  const user = await requireUser();
  const [sittings, records] = await Promise.all([getRecentPlenarySittings(user, 25), getRecentCommitteeRecords(user, 15)]);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-5">
        <PageHeader
          eyebrow="Legislacja"
          title="Posiedzenia Sejmu"
          description="Oficjalne stenogramy posiedzeń plenarnych (wypowiedź po wypowiedzi) i zapisy posiedzeń komisji z API Sejmu."
        />
        <form action="/sejm/szukaj" role="search" className="flex max-w-2xl gap-2">
          <label className="relative flex-1">
            <span className="sr-only">Szukaj w stenogramach</span>
            <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              type="search"
              name="q"
              placeholder="Kto i kiedy mówił o… (np. energetyka jądrowa)"
              className={`${controlClasses} h-11 pl-10 pr-3`}
            />
          </label>
          <button type="submit" className={buttonClasses({ variant: "primary", size: "lg" })}>
            Szukaj
          </button>
        </form>
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-6">
        <Section id="plenarne" title="Posiedzenia plenarne" description="Dni obrad ze stenogramem — wybierz dzień">
          {sittings.length === 0 ? (
            <EmptyState title="Brak danych" description="Uruchom import: npx tsx scripts/ingest-sejm.ts" />
          ) : (
            <ul className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
              {sittings.map((s) => (
                <li key={s.id} className="flex gap-3 border-b border-border px-4 py-4 last:border-0 sm:px-5">
                  <ChannelIcon channel="POSIEDZENIA" size="md" className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-foreground">{s.title}</h3>
                      {s.current && (
                        <Badge tone="accent" dot>
                          bieżące
                        </Badge>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {s.dates.map((d) => {
                        const day = s.days.find((x) => isoDay(x.date) === isoDay(d));
                        const count = day?._count.statements ?? 0;
                        return count > 0 ? (
                          <Link
                            key={isoDay(d)}
                            href={`/sejm/${s.number}/${isoDay(d)}`}
                            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-secondary transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent-text"
                          >
                            <span className="tnum">{formatDayShort(d)}</span>
                            <span className="tnum text-muted">· {count}</span>
                          </Link>
                        ) : (
                          <span
                            key={isoDay(d)}
                            className="inline-flex h-7 items-center rounded-md border border-dashed border-border px-2.5 text-xs text-muted"
                          >
                            <span className="tnum">{formatDayShort(d)}</span>
                            <span className="ml-1">· {day?.statementsCount === 0 && day ? "brak stenogramu" : "nie pobrano"}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section id="komisje" title="Zapisy posiedzeń komisji" description="Najnowsze oficjalne zapisy przebiegu">
          {records.length === 0 ? (
            <EmptyState compact title="Brak pobranych zapisów" />
          ) : (
            <ul className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
              {records.map((r) => (
                <li key={`${r.committee.code}-${r.number}`} className="border-b border-border last:border-0">
                  <Link
                    href={`/sejm/komisje/${r.committee.code}/${r.number}`}
                    className="flex gap-3 px-4 py-3 transition-colors hover:bg-sunken/70 focus-visible:outline-offset-[-2px]"
                  >
                    <ChannelIcon channel="KOMISJE" size="sm" className="mt-0.5" />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-sm font-medium text-foreground">{r.committee.name}</span>
                      <span className="tnum mt-0.5 block text-xs text-muted">
                        nr {r.number} · {formatDayPL(r.date)} · {r._count.statements} wypowiedzi
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}
