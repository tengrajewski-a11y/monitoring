import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getStatementById } from "@/lib/sejm/queries";
import { formatDayPL, formatTimePL, isoDay } from "@/lib/sejm/format";

export const dynamic = "force-dynamic";

export default async function StatementPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[a-z0-9]{10,40}$/.test(id)) notFound();
  const s = await getStatementById(user, id);
  if (!s) notFound();

  const back = s.plenaryDay
    ? { href: `/sejm/${s.plenaryDay.sitting.number}/${isoDay(s.plenaryDay.date)}`, label: `${s.plenaryDay.sitting.number}. posiedzenie Sejmu, ${formatDayPL(s.plenaryDay.date)}` }
    : s.committeeSitting
      ? {
          href: `/sejm/komisje/${s.committeeSitting.committee.code}/${s.committeeSitting.number}`,
          label: `${s.committeeSitting.committee.name}, posiedzenie nr ${s.committeeSitting.number}`,
        }
      : { href: "/sejm", label: "Sejm" };

  return (
    <div className="flex flex-col gap-6">
      <Link href={back.href} className="text-sm text-muted hover:text-foreground">
        ← {back.label}
      </Link>
      <article className="rounded-lg border border-border bg-surface p-5 sm:p-8">
        <p className="text-xs uppercase tracking-wide text-muted">
          {s.source === "PLENARY" ? "Stenogram posiedzenia Sejmu" : "Zapis posiedzenia komisji"} · {formatDayPL(s.date)}
          {s.startTime ? ` · ${formatTimePL(s.startTime)}` : ""}
          {s.endTime ? `–${formatTimePL(s.endTime)}` : ""}
        </p>
        <h1 className="mt-2 text-xl font-semibold text-foreground">
          {s.speakerFunction ? `${s.speakerFunction} ` : ""}
          {s.mp ? (
            <Link href={`/ludzie/${s.mp.sejmId}`} className="hover:underline">
              {s.speakerName}
            </Link>
          ) : (
            s.speakerName
          )}
          {s.club ? ` (${s.club})` : ""}
        </h1>
        {s.agendaItem && <p className="mt-2 text-sm text-muted">{s.agendaItem}</p>}
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <a href={s.url} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
            Źródło (API Sejmu) ↗
          </a>
          {s.videoUrl && (
            <a href={s.videoUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
              Fragment nagrania (HLS) ↗
            </a>
          )}
          {s.plenaryDay?.videoUrl && (
            <a href={s.plenaryDay.videoUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
              Nagranie obrad ↗
            </a>
          )}
          {s.committeeSitting?.videoUrl && (
            <a href={s.committeeSitting.videoUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
              Nagranie posiedzenia ↗
            </a>
          )}
        </div>
        <div className="mt-6 whitespace-pre-line text-sm leading-relaxed text-foreground">
          {s.text ?? "Treść wypowiedzi nie została jeszcze pobrana."}
        </div>
      </article>
    </div>
  );
}
