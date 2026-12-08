import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight, CalendarX, FileText } from "lucide-react";
import { getCommitteeByCode } from "@/lib/queries";
import { FallbackNotice } from "@/components/badges";
import { COMMITTEE_TYPE_LABEL, pluralizePL } from "@/lib/labels";
import { htmlToText } from "@/lib/text";
import { TranscriptPanel } from "@/components/TranscriptPanel";
import { requireUser } from "@/lib/auth";
import { isStaffRole } from "@/lib/roles";
import { isTranscriptionConfigured } from "@/lib/transcription";
import { Badge, Card, ChannelIcon, EmptyState, MetaList, PageHeader, Section } from "@/components/ui";

export const dynamic = "force-dynamic";
// Transkrypcja dłuższych nagrań przez Whisper API może potrwać kilka minut.
export const maxDuration = 300;

export const metadata: Metadata = { title: "Komisja" };

const day = new Intl.DateTimeFormat("pl-PL", { day: "numeric" });
const mon = new Intl.DateTimeFormat("pl-PL", { month: "short" });
const year = new Intl.DateTimeFormat("pl-PL", { year: "numeric" });
const weekday = new Intl.DateTimeFormat("pl-PL", { weekday: "long" });

export default async function KomisjaDetailPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const user = await requireUser();
  const committee = await getCommitteeByCode(user, code);
  if (!committee) notFound();

  const canEditTranscript = isStaffRole(user.role);
  const transcriptionConfigured = isTranscriptionConfigured();
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const meta = [
    { label: "Kod komisji", value: committee.code },
    committee.type && { label: "Typ", value: COMMITTEE_TYPE_LABEL[committee.type] ?? committee.type },
    committee.phone && { label: "Telefon", value: committee.phone },
    {
      label: "Posiedzenia w bazie",
      value: `${committee.sittings.length} ${pluralizePL(committee.sittings.length, "posiedzenie", "posiedzenia", "posiedzeń")}`,
    },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: "/komisje", label: "Komisje" }}
        eyebrow={
          <span className="inline-flex items-center gap-2">
            <ChannelIcon channel="KOMISJE" size="xs" /> Komisja sejmowa
          </span>
        }
        title={committee.name}
        description={committee.scope ?? undefined}
        actions={committee.isFallback ? <FallbackNotice /> : undefined}
      />

      <Card>
        <MetaList items={meta} className="sm:grid-cols-4" />
      </Card>

      <Section id="posiedzenia" title="Posiedzenia" description="Porządek obrad, nagrania i transkrypcje — od najnowszych">
        {committee.sittings.length === 0 ? (
          <EmptyState
            icon={<CalendarX size={18} aria-hidden="true" />}
            title="Brak zarejestrowanych posiedzeń"
            description="Posiedzenia tej komisji pojawią się po kolejnym imporcie z API Sejmu."
          />
        ) : (
          <ol className="flex flex-col gap-3">
            {committee.sittings.map((sitting) => {
              const date = sitting.date ? new Date(sitting.date) : null;
              const upcoming = date ? date >= today : false;
              const agenda = htmlToText(sitting.agenda);
              return (
                <li key={sitting.id} id={`posiedzenie-${sitting.number}`} className="scroll-mt-20">
                  <Card as="article" className="flex gap-4">
                    <div
                      className={`flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-lg border ${
                        upcoming ? "border-accent/25 bg-accent-soft text-accent-text" : "border-border bg-sunken text-secondary"
                      }`}
                    >
                      {date ? (
                        <>
                          <span className="tnum text-lg font-semibold leading-none">{day.format(date)}</span>
                          <span className="mt-1 text-[0.6875rem] font-medium uppercase leading-none">{mon.format(date)}</span>
                        </>
                      ) : (
                        <span className="text-xs">—</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h3 className="text-[0.9375rem] font-semibold text-foreground">Posiedzenie nr {sitting.number}</h3>
                        {upcoming && <Badge tone="accent" dot>Nadchodzące</Badge>}
                        {sitting.transcript && (
                          <Badge tone="success">
                            <FileText size={12} aria-hidden="true" />
                            Transkrypcja
                          </Badge>
                        )}
                      </div>
                      {date && (
                        <p className="mt-0.5 text-xs text-muted first-letter:uppercase">
                          {weekday.format(date)}, {year.format(date)}
                        </p>
                      )}
                      {agenda && (
                        <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-secondary">{agenda}</p>
                      )}
                      {sitting.remoteUrl && (
                        <a
                          href={sitting.remoteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-3 inline-flex items-center gap-1 rounded-md text-sm font-medium text-accent-text hover:underline"
                        >
                          Transmisja / nagranie
                          <ArrowUpRight size={14} aria-hidden="true" />
                          <span className="sr-only">(otwiera się w nowej karcie)</span>
                        </a>
                      )}
                      {sitting.recordFetchedAt && (
                        <Link
                          href={`/sejm/komisje/${committee.code}/${sitting.number}`}
                          className="mt-3 ml-4 inline-flex items-center gap-1 rounded-md text-sm font-medium text-accent-text hover:underline"
                        >
                          Oficjalny zapis posiedzenia (Sejm) →
                        </Link>
                      )}
                      {canEditTranscript ? (
                        <TranscriptPanel
                          sittingId={sitting.id}
                          transcript={sitting.transcript}
                          transcriptionConfigured={transcriptionConfigured}
                        />
                      ) : (
                        sitting.transcript && (
                          <details className="group mt-3 rounded-md border border-border bg-sunken/50 px-3 py-2">
                            <summary className="text-sm font-medium text-foreground">Transkrypcja</summary>
                            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-secondary">
                              {sitting.transcript}
                            </p>
                          </details>
                        )
                      )}
                    </div>
                  </Card>
                </li>
              );
            })}
          </ol>
        )}
      </Section>
    </div>
  );
}
