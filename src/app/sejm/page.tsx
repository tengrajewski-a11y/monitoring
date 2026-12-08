import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getRecentCommitteeRecords, getRecentPlenarySittings } from "@/lib/sejm/queries";
import { formatDayPL, formatDayShort, isoDay } from "@/lib/sejm/format";

export const dynamic = "force-dynamic";

export default async function SejmPage() {
  const user = await requireUser();
  const [sittings, records] = await Promise.all([getRecentPlenarySittings(user, 25), getRecentCommitteeRecords(user, 15)]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted">Sejm RP — stenogramy</p>
        <h1 className="mt-2 font-brand text-2xl text-foreground sm:text-3xl">Posiedzenia Sejmu</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Oficjalne stenogramy posiedzeń plenarnych (wypowiedź po wypowiedzi) i zapisy posiedzeń komisji z API Sejmu.
        </p>
        <form action="/sejm/szukaj" className="mt-4 flex max-w-xl gap-2">
          <input
            name="q"
            placeholder="Kto i kiedy mówił o… (np. energetyka jądrowa)"
            className="flex-1 rounded-md border border-border bg-surface px-3 py-2 text-sm"
          />
          <button type="submit" className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background">
            Szukaj
          </button>
        </form>
      </div>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-foreground">Posiedzenia plenarne</h2>
        <div className="flex flex-col gap-2">
          {sittings.map((s) => (
            <div key={s.id} className="rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-medium text-foreground">{s.title}</span>
                {s.current && <span className="text-xs font-medium text-muted">bieżące</span>}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {s.dates.map((d) => {
                  const day = s.days.find((x) => isoDay(x.date) === isoDay(d));
                  const count = day?._count.statements ?? 0;
                  return count > 0 ? (
                    <Link
                      key={isoDay(d)}
                      href={`/sejm/${s.number}/${isoDay(d)}`}
                      className="rounded-md border border-border px-2 py-1 text-xs text-foreground hover:border-foreground/40"
                    >
                      {formatDayShort(d)} · {count} wypowiedzi
                    </Link>
                  ) : (
                    <span key={isoDay(d)} className="rounded-md border border-dashed border-border px-2 py-1 text-xs text-muted">
                      {formatDayShort(d)} · {day?.statementsCount === 0 && day ? "brak stenogramu" : "nie pobrano"}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
          {sittings.length === 0 && (
            <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted">
              Brak danych — uruchom import: <code>npx tsx scripts/ingest-sejm.ts</code>
            </p>
          )}
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-foreground">
          Najnowsze oficjalne zapisy posiedzeń komisji
        </h2>
        <ul className="flex flex-col gap-1 text-sm">
          {records.map((r) => (
            <li key={`${r.committee.code}-${r.number}`}>
              <Link href={`/sejm/komisje/${r.committee.code}/${r.number}`} className="text-foreground hover:underline">
                {r.committee.name} — posiedzenie nr {r.number}
              </Link>{" "}
              <span className="text-muted">
                ({formatDayPL(r.date)}, {r._count.statements} wypowiedzi)
              </span>
            </li>
          ))}
          {records.length === 0 && <li className="text-muted">Brak pobranych zapisów.</li>}
        </ul>
      </section>
    </div>
  );
}
