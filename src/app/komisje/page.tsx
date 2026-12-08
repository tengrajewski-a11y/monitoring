import type { Metadata } from "next";
import { CalendarDays } from "lucide-react";
import { getCommittees } from "@/lib/queries";
import { FallbackNotice } from "@/components/badges";
import { COMMITTEE_TYPE_LABEL, pluralizePL } from "@/lib/labels";
import { requireUser } from "@/lib/auth";
import { Badge, ChannelIcon, EmptyState, LinkCard, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Komisje" };

const dateFmt = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", year: "numeric" });

export default async function KomisjePage() {
  const user = await requireUser();
  const committees = await getCommittees(user);
  const total = committees.reduce((s, c) => s + c._count.sittings, 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Legislacja"
        title="Komisje sejmowe"
        description={`${committees.length} ${pluralizePL(committees.length, "komisja", "komisje", "komisji")} i ${total.toLocaleString("pl-PL")} ${pluralizePL(total, "posiedzenie", "posiedzenia", "posiedzeń")} w bazie — porządki obrad, nagrania i transkrypcje.`}
      />

      {committees.length === 0 ? (
        <EmptyState title="Brak danych o komisjach" description="Uruchom import danych (npm run db:seed lub „Odśwież dane”)." />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {committees.map((committee) => {
            const lastSitting = committee.sittings[0];
            return (
              <LinkCard key={committee.id} href={`/komisje/${committee.code}`} className="flex flex-col">
                <div className="flex items-start gap-3">
                  <ChannelIcon channel="KOMISJE" size="md" />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[0.9375rem] font-semibold leading-snug text-foreground group-hover:underline group-hover:decoration-border-strong group-hover:underline-offset-2">
                      {committee.name}
                    </h2>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <Badge>{committee.code}</Badge>
                      {committee.type && COMMITTEE_TYPE_LABEL[committee.type] && (
                        <Badge>{COMMITTEE_TYPE_LABEL[committee.type]}</Badge>
                      )}
                      {committee.isFallback && <FallbackNotice />}
                    </div>
                  </div>
                </div>
                {committee.scope && <p className="mt-3 line-clamp-2 text-[0.8125rem] text-muted">{committee.scope}</p>}
                <div aria-hidden="true" className="min-h-4 flex-1" />
                <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted">
                  <span className="tnum">
                    {committee._count.sittings}{" "}
                    {pluralizePL(committee._count.sittings, "posiedzenie", "posiedzenia", "posiedzeń")}
                  </span>
                  {lastSitting?.date && (
                    <span className="tnum inline-flex items-center gap-1">
                      <CalendarDays size={13} aria-hidden="true" />
                      {dateFmt.format(new Date(lastSitting.date))}
                    </span>
                  )}
                </div>
              </LinkCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
