import type { Metadata } from "next";
import { CalendarDays } from "lucide-react";
import { getCommittees } from "@/lib/queries";
import { FallbackNotice } from "@/components/badges";
import { COMMITTEE_TYPE_LABEL, pluralizePL } from "@/lib/labels";
import { requireUser } from "@/lib/auth";
import { Badge, ChannelIcon, DomainIcon, EmptyState, LinkCard, PageHeader, Section } from "@/components/ui";
import { getDomainFilter, type VisibleDomain } from "@/lib/domain-filter.server";
import { committeeDomains } from "@/lib/committee-domains";
import { firstParam } from "@/lib/search-params";
import { DomainFilterChips } from "@/components/shell/DomainFilter";
import { DomainScopeNote } from "@/components/shell/DomainScopeNote";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Komisje" };

const dateFmt = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", year: "numeric" });

type Committee = Awaited<ReturnType<typeof getCommittees>>[number];

export default async function KomisjePage({
  searchParams,
}: {
  searchParams: Promise<{ dziedzina?: string | string[] }>;
}) {
  const user = await requireUser();
  const urlSlug = firstParam((await searchParams).dziedzina)?.slice(0, 100);
  const [committees, df] = await Promise.all([getCommittees(user), getDomainFilter(user, urlSlug)]);
  const total = committees.reduce((s, c) => s + c._count.sittings, 0);
  const domainBySlug = new Map(df.domains.map((d) => [d.slug, d]));
  // Komisje nie są tagowane w bazie — filtr branż korzysta ze statycznego
  // przypisania komisji do dziedzin (committee-domains.ts): właściwe komisje
  // wyróżnione na górze, pozostałe niżej.
  const relevant = df.applied.length
    ? committees.filter((c) => committeeDomains(c.code).some((d) => df.applied.includes(d)))
    : [];
  const others = df.applied.length ? committees.filter((c) => !relevant.includes(c)) : committees;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Legislacja"
        title="Komisje sejmowe"
        description={`${committees.length} ${pluralizePL(committees.length, "komisja", "komisje", "komisji")} i ${total.toLocaleString("pl-PL")} ${pluralizePL(total, "posiedzenie", "posiedzenia", "posiedzeń")} w bazie — porządki obrad, nagrania i transkrypcje.`}
      />

      <DomainFilterChips />
      {df.urlDomain && <DomainScopeNote urlDomain={df.urlDomain} clearUrlHref="/komisje" />}

      {committees.length === 0 ? (
        <EmptyState title="Brak danych o komisjach" description="Uruchom import danych (npm run db:seed lub „Odśwież dane”)." />
      ) : (
        <>
          {df.applied.length > 0 && (
            <Section
              title="Komisje właściwe dla wybranych branż"
              description={
                relevant.length
                  ? `${relevant.length} ${pluralizePL(relevant.length, "komisja", "komisje", "komisji")}`
                  : "Brak komisji przypisanych do wybranych branż."
              }
            >
              {relevant.length > 0 && <CommitteeGrid committees={relevant} domainBySlug={domainBySlug} />}
            </Section>
          )}
          <Section title={df.applied.length ? "Pozostałe komisje" : undefined}>
            <CommitteeGrid committees={others} domainBySlug={domainBySlug} />
          </Section>
        </>
      )}
    </div>
  );
}

function CommitteeGrid({
  committees,
  domainBySlug,
}: {
  committees: Committee[];
  domainBySlug: Map<string, VisibleDomain>;
}) {
  return (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {committees.map((committee) => {
            const domains = committeeDomains(committee.code)
              .map((slug) => domainBySlug.get(slug))
              .filter((d): d is VisibleDomain => Boolean(d));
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
                      {domains.map((d) => (
                        <span key={d.slug} title={`Branża: ${d.name}`} className="inline-flex">
                          <DomainIcon icon={d.icon} slug={d.slug} color={d.color} size="sm" />
                          <span className="sr-only">Branża: {d.name}</span>
                        </span>
                      ))}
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
  );
}
