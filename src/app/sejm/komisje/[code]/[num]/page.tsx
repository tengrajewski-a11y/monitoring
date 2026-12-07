import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getCommitteeSittingRecord } from "@/lib/sejm/queries";
import { parseCode, parsePositiveInt } from "@/lib/sejm/params";
import { formatDayPL, formatTimePL } from "@/lib/sejm/format";
import { htmlToText } from "@/lib/sejm/text";

export const dynamic = "force-dynamic";

export default async function CommitteeRecordPage({ params }: { params: Promise<{ code: string; num: string }> }) {
  const user = await requireUser();
  const p = await params;
  const code = parseCode(decodeURIComponent(p.code));
  const num = parsePositiveInt(p.num, 100_000);
  if (!code || !num) notFound();
  const sitting = await getCommitteeSittingRecord(user, code, num);
  if (!sitting) notFound();
  const videoUrl = sitting.videoUrl ?? sitting.remoteUrl;

  return (
    <div className="flex flex-col gap-6">
      <Link href={`/komisje/${sitting.committee.code}`} className="text-sm text-muted hover:text-foreground">
        ← {sitting.committee.name}
      </Link>
      <div className="rounded-lg border border-border bg-surface p-5">
        <p className="text-xs uppercase tracking-wide text-muted">Oficjalny zapis przebiegu posiedzenia komisji</p>
        <h1 className="mt-2 text-xl font-semibold text-foreground">
          {sitting.committee.name} — posiedzenie nr {sitting.number}
        </h1>
        <p className="mt-1 text-sm text-muted">
          {formatDayPL(sitting.date)}
          {sitting.startTime ? `, ${formatTimePL(sitting.startTime)}` : ""}
          {sitting.endTime ? `–${formatTimePL(sitting.endTime)}` : ""}
          {sitting.room ? ` · ${sitting.room}` : ""}
        </p>
        {sitting.agenda && <p className="mt-3 whitespace-pre-line text-sm text-muted">{htmlToText(sitting.agenda)}</p>}
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          {sitting.recordPdfUrl && (
            <a href={sitting.recordPdfUrl} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
              Zapis PDF ↗
            </a>
          )}
          {sitting.recordUrl && (
            <a href={sitting.recordUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
              Zapis HTML (API Sejmu) ↗
            </a>
          )}
          {videoUrl && (
            <a href={videoUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
              Nagranie ↗
            </a>
          )}
          {sitting.committee.phone && <span className="text-muted">Sekretariat komisji: {sitting.committee.phone}</span>}
        </div>
      </div>

      {!sitting.recordFetchedAt && (
        <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted">
          Oficjalny zapis tego posiedzenia nie jest jeszcze opublikowany w API Sejmu (zwykle pojawia się po 2–4 tygodniach).
          Do tego czasu można skorzystać z transkrypcji nagrania na stronie komisji.
        </p>
      )}

      <ol className="flex flex-col gap-3">
        {sitting.statements.map((s) => (
          <li key={s.id} id={`w${s.num}`} className="rounded-lg border border-border bg-surface p-4">
            <p className="text-sm font-medium text-foreground">
              {s.num === 0 ? (
                "Wstęp (skład, goście, porządek)"
              ) : (
                <>
                  {s.speakerFunction ? `${s.speakerFunction} ` : ""}
                  {s.mp ? (
                    <Link href={`/ludzie/${s.mp.sejmId}`} className="hover:underline">
                      {s.speakerName}
                    </Link>
                  ) : (
                    s.speakerName
                  )}
                  {s.club ? ` (${s.club})` : ""}
                </>
              )}
            </p>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted">{s.text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
