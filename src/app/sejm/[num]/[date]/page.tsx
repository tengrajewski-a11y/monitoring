import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { X } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { firstParam } from "@/lib/search-params";
import { getPlenaryDay } from "@/lib/sejm/queries";
import { parseCode, parseSittingDayParams } from "@/lib/sejm/params";
import { formatDayPL, formatTimePL } from "@/lib/sejm/format";
import { pluralizePL } from "@/lib/labels";
import { Card, EmptyState, PageHeader, Select, buttonClasses, controlClasses } from "@/components/ui";
import { ExternalLink, Speaker, StatementItem, StatementList } from "@/components/sejm/StatementItem";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Stenogram" };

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
      <PageHeader
        back={{ href: "/sejm", label: "Posiedzenia Sejmu" }}
        eyebrow={`Stenogram · ${formatDayPL(parsed.date)}`}
        title={sitting.title}
      />

      {(day?.transcriptPdfUrl || day?.videoUrl || sitting.agendaText) && (
        <Card>
          {(day?.transcriptPdfUrl || day?.videoUrl) && (
            <div className="flex flex-wrap gap-2">
              {day?.transcriptPdfUrl && <ExternalLink href={day.transcriptPdfUrl}>Stenogram PDF</ExternalLink>}
              {day?.videoUrl && <ExternalLink href={day.videoUrl}>Nagranie obrad</ExternalLink>}
            </div>
          )}
          {sitting.agendaText && (
            <details className={day?.transcriptPdfUrl || day?.videoUrl ? "mt-4 border-t border-border pt-3" : undefined}>
              <summary className="rounded-sm text-sm font-medium text-foreground">Porządek dzienny posiedzenia</summary>
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-secondary">{sitting.agendaText}</p>
            </details>
          )}
        </Card>
      )}

      <form className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center" action={`/sejm/${sitting.number}/${date}`}>
        <label className="col-span-2 sm:w-64">
          <span className="sr-only">Mówca</span>
          <input name="mowca" defaultValue={speaker ?? ""} placeholder="Mówca…" className={`${controlClasses} h-10 px-3`} />
        </label>
        <Select name="klub" aria-label="Klub" defaultValue={club ?? ""} wrapperClassName="min-w-0" className="sm:w-44">
          <option value="">Wszystkie kluby</option>
          {clubs.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
        <button type="submit" className={buttonClasses({ variant: "primary" })}>
          Filtruj
        </button>
        {(club || speaker) && (
          <Link href={`/sejm/${sitting.number}/${date}`} className={buttonClasses({ variant: "ghost", className: "col-span-2 sm:col-auto" })}>
            <X size={15} aria-hidden="true" />
            Wyczyść
          </Link>
        )}
      </form>

      {!day ? (
        <EmptyState title="Stenogram nie został jeszcze pobrany" description="Pojawi się po kolejnym imporcie danych Sejmu." />
      ) : (
        <>
          <p className="text-[0.8125rem] text-muted">
            <span className="tnum font-medium text-secondary">{statements.length}</span>{" "}
            {pluralizePL(statements.length, "wypowiedź", "wypowiedzi", "wypowiedzi")}
          </p>
          {statements.length === 0 ? (
            <EmptyState compact title="Brak wypowiedzi dla wybranych filtrów" />
          ) : (
            <StatementList>
              {statements.map((s) => (
                <StatementItem
                  key={s.id}
                  id={s.id}
                  source="PLENARY"
                  title={
                    s.num === 0 ? (
                      "Przebieg posiedzenia"
                    ) : (
                      <Speaker name={s.speakerName} fn={s.speakerFunction} mpSejmId={s.mpSejmId} club={s.club} />
                    )
                  }
                  meta={`nr ${s.num}${s.startTime ? ` · ${formatTimePL(s.startTime)}` : ""}${s.endTime ? `–${formatTimePL(s.endTime)}` : ""}`}
                  flags={[s.rapporteur && "sprawozdawca", s.unspoken && "niewygłoszone"].filter(Boolean) as string[]}
                  context={s.agendaItem}
                  body={
                    s.excerpt ? (
                      <>
                        {s.excerpt.replace(/\s+/g, " ")}
                        {s.textLength > s.excerpt.length ? " …" : ""}
                      </>
                    ) : (
                      <span className="text-xs text-muted">Treść jeszcze niedostępna.</span>
                    )
                  }
                  videoUrl={s.videoUrl}
                />
              ))}
            </StatementList>
          )}
        </>
      )}
    </div>
  );
}
