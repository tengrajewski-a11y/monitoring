import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FileClock, Phone } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getCommitteeSittingRecord } from "@/lib/sejm/queries";
import { parseCode, parsePositiveInt } from "@/lib/sejm/params";
import { formatDayPL, formatTimePL } from "@/lib/sejm/format";
import { htmlToText } from "@/lib/sejm/text";
import { Card, ChannelIcon, EmptyState, PageHeader } from "@/components/ui";
import { ExternalLink, Speaker, StatementItem, StatementList } from "@/components/sejm/StatementItem";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Zapis posiedzenia komisji" };

export default async function CommitteeRecordPage({ params }: { params: Promise<{ code: string; num: string }> }) {
  const user = await requireUser();
  const p = await params;
  const code = parseCode(decodeURIComponent(p.code));
  const num = parsePositiveInt(p.num, 100_000);
  if (!code || !num) notFound();
  const sitting = await getCommitteeSittingRecord(user, code, num);
  if (!sitting) notFound();
  const videoUrl = sitting.videoUrl ?? sitting.remoteUrl;
  const when = `${formatDayPL(sitting.date)}${sitting.startTime ? `, ${formatTimePL(sitting.startTime)}` : ""}${
    sitting.endTime ? `–${formatTimePL(sitting.endTime)}` : ""
  }${sitting.room ? ` · ${sitting.room}` : ""}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/komisje/${sitting.committee.code}`, label: sitting.committee.name }}
        eyebrow={
          <span className="inline-flex items-center gap-2">
            <ChannelIcon channel="KOMISJE" size="xs" /> Oficjalny zapis przebiegu posiedzenia
          </span>
        }
        title={`${sitting.committee.name} — posiedzenie nr ${sitting.number}`}
        description={when}
      />

      <Card>
        {sitting.agenda && <p className="whitespace-pre-line text-sm leading-relaxed text-secondary">{htmlToText(sitting.agenda)}</p>}
        <div className={`flex flex-wrap items-center gap-2 ${sitting.agenda ? "mt-4 border-t border-border pt-4" : ""}`}>
          {sitting.recordPdfUrl && <ExternalLink href={sitting.recordPdfUrl}>Zapis PDF</ExternalLink>}
          {sitting.recordUrl && <ExternalLink href={sitting.recordUrl}>Zapis HTML (API Sejmu)</ExternalLink>}
          {videoUrl && <ExternalLink href={videoUrl}>Nagranie</ExternalLink>}
          {sitting.committee.phone && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted">
              <Phone size={13} aria-hidden="true" />
              Sekretariat: {sitting.committee.phone}
            </span>
          )}
        </div>
      </Card>

      {!sitting.recordFetchedAt && (
        <EmptyState
          icon={<FileClock size={18} aria-hidden="true" />}
          title="Zapis nie jest jeszcze opublikowany"
          description="Oficjalny zapis zwykle pojawia się w API Sejmu po 2–4 tygodniach. Do tego czasu można skorzystać z transkrypcji nagrania na stronie komisji."
        />
      )}

      {sitting.statements.length > 0 && (
        <StatementList>
          {sitting.statements.map((s) => (
            <StatementItem
              key={s.id}
              id={s.id}
              anchor={`w${s.num}`}
              source="COMMITTEE"
              showLink={false}
              title={
                s.num === 0 ? (
                  "Wstęp (skład, goście, porządek)"
                ) : (
                  <Speaker name={s.speakerName} fn={s.speakerFunction} mpSejmId={s.mp?.sejmId} club={s.club} />
                )
              }
              meta={`nr ${s.num}`}
              body={s.text}
              fullText
            />
          ))}
        </StatementList>
      )}
    </div>
  );
}
