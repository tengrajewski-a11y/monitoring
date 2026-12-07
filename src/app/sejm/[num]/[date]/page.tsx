import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { firstParam } from "@/lib/search-params";
import { getPlenaryDay } from "@/lib/sejm/queries";
import { parseCode, parseSittingDayParams } from "@/lib/sejm/params";
import { formatDayPL, formatTimePL } from "@/lib/sejm/format";

export const dynamic = "force-dynamic";

export default async function PlenaryDayPage({
  params,
  searchParams,
}: {
  params: Promise<{ num: string; date: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const { num, date } = await params;
  const parsed = parseSittingDayParams(num, date);
  if (!parsed) notFound();
  const sp = await searchParams;
  const club = parseCode(firstParam(sp.klub));
  const speaker = firstParam(sp.mowca)?.slice(0, 100);

  const data = await getPlenaryDay(user, parsed.number, parsed.date, { club, speaker });
  if (!data) notFound();
  const { sitting, day, statements, clubs } = data;

  return (
    <div className="flex flex-col gap-6">
      <Link href="/sejm" className="text-sm text-muted hover:text-foreground">
        ← Posiedzenia Sejmu
      </Link>

      <div className="rounded-lg border border-border bg-surface p-5">
        <h1 className="text-xl font-semibold text-foreground">{sitting.title}</h1>
        <p className="mt-1 text-sm text-muted">Dzień obrad: {formatDayPL(parsed.date)}</p>
        {day && (
          <div className="mt-3 flex flex-wrap gap-4 text-sm">
            {day.transcriptPdfUrl && (
              <a href={day.transcriptPdfUrl} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
                Stenogram PDF ↗
              </a>
            )}
            {day.videoUrl && (
              <a href={day.videoUrl} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
                Nagranie obrad ↗
              </a>
            )}
          </div>
        )}
        {sitting.agendaText && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-medium text-foreground">Porządek dzienny posiedzenia</summary>
            <p className="mt-2 whitespace-pre-line text-sm text-muted">{sitting.agendaText}</p>
          </details>
        )}
      </div>

      <form className="flex flex-wrap items-end gap-2" action={`/sejm/${sitting.number}/${date}`}>
        <label className="flex flex-col text-xs text-muted">
          Mówca
          <input name="mowca" defaultValue={speaker ?? ""} className="mt-1 rounded-md border border-border bg-surface px-3 py-2 text-sm" />
        </label>
        <label className="flex flex-col text-xs text-muted">
          Klub
          <select name="klub" defaultValue={club ?? ""} className="mt-1 rounded-md border border-border bg-surface px-3 py-2 text-sm">
            <option value="">wszystkie</option>
            {clubs.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background">
          Filtruj
        </button>
      </form>

      {!day && <p className="text-sm text-muted">Stenogram tego dnia nie został jeszcze pobrany.</p>}

      <p className="text-sm text-muted">{statements.length} wypowiedzi</p>
      <ol className="flex flex-col gap-2">
        {statements.map((s) => (
          <li key={s.id} className="rounded-lg border border-border bg-surface p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-medium text-foreground">
                {s.num === 0 ? "Przebieg posiedzenia" : null}
                {s.num !== 0 && (
                  <>
                    {s.speakerFunction ? `${s.speakerFunction} ` : ""}
                    {s.mpSejmId ? (
                      <Link href={`/ludzie/${s.mpSejmId}`} className="hover:underline">
                        {s.speakerName}
                      </Link>
                    ) : (
                      s.speakerName
                    )}
                    {s.club ? ` (${s.club})` : ""}
                  </>
                )}
                {s.rapporteur && <span className="ml-2 text-xs text-muted">sprawozdawca</span>}
                {s.unspoken && <span className="ml-2 text-xs text-muted">niewygłoszone</span>}
              </span>
              <span className="text-xs text-muted">
                nr {s.num}
                {s.startTime ? ` · ${formatTimePL(s.startTime)}` : ""}
                {s.endTime ? `–${formatTimePL(s.endTime)}` : ""}
              </span>
            </div>
            {s.agendaItem && <p className="mt-1 text-xs text-muted">{s.agendaItem}</p>}
            {s.excerpt ? (
              <p className="mt-2 text-sm text-muted">
                {s.excerpt.replace(/\s+/g, " ")}
                {s.textLength > s.excerpt.length ? " …" : ""}
              </p>
            ) : (
              <p className="mt-2 text-xs text-muted">Treść jeszcze niedostępna.</p>
            )}
            <div className="mt-2 flex flex-wrap gap-4 text-xs">
              <Link href={`/sejm/wypowiedz/${s.id}`} className="font-medium text-foreground hover:underline">
                Cała wypowiedź
              </Link>
              {s.videoUrl && (
                <a href={s.videoUrl} target="_blank" rel="noopener noreferrer" className="text-muted hover:underline">
                  Fragment nagrania (HLS) ↗
                </a>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
