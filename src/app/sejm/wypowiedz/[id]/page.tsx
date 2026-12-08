import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getStatementById } from "@/lib/sejm/queries";
import { formatDayPL, formatTimePL, isoDay } from "@/lib/sejm/format";
import { Card, PageHeader } from "@/components/ui";
import { ExternalLink, Speaker } from "@/components/sejm/StatementItem";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Wypowiedź" };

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

  const time = `${s.startTime ? ` · ${formatTimePL(s.startTime)}` : ""}${s.endTime ? `–${formatTimePL(s.endTime)}` : ""}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={back}
        eyebrow={`${s.source === "PLENARY" ? "Stenogram posiedzenia Sejmu" : "Zapis posiedzenia komisji"} · ${formatDayPL(s.date)}${time}`}
        title={<Speaker name={s.speakerName} fn={s.speakerFunction} mpSejmId={s.mp?.sejmId} club={s.club} />}
        description={s.agendaItem ?? undefined}
      />

      <div className="flex flex-wrap gap-2">
        <ExternalLink href={s.url}>Źródło (API Sejmu)</ExternalLink>
        {s.videoUrl && <ExternalLink href={s.videoUrl}>Fragment nagrania</ExternalLink>}
        {s.plenaryDay?.videoUrl && <ExternalLink href={s.plenaryDay.videoUrl}>Nagranie obrad</ExternalLink>}
        {s.committeeSitting?.videoUrl && <ExternalLink href={s.committeeSitting.videoUrl}>Nagranie posiedzenia</ExternalLink>}
      </div>

      <Card padding="lg" as="article">
        <div className="max-w-[72ch] whitespace-pre-line text-[0.9375rem] leading-[1.7] text-foreground">
          {s.text ?? "Treść wypowiedzi nie została jeszcze pobrana."}
        </div>
      </Card>
    </div>
  );
}
