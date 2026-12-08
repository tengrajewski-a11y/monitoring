import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowUpRight, Mail, MessageSquareQuote, Phone, Search } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { parsePositiveInt } from "@/lib/sejm/params";
import { getMpProfile } from "@/lib/sejm/queries";
import { formatDayPL, isoDay, SOURCE_LABEL_PL } from "@/lib/sejm/format";
import { Badge, Card, ChannelIcon, EmptyState, MetaList, PageHeader, Section, buttonClasses } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Poseł" };

export default async function MpPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const sejmId = parsePositiveInt((await params).id, 100_000);
  if (!sejmId) notFound();
  const profile = await getMpProfile(user, sejmId);
  if (!profile) notFound();
  const { mp, club, statements } = profile;

  const meta = [
    { label: "Klub", value: club?.name ?? mp.club ?? "—" },
    {
      label: "Okręg wyborczy",
      value: `${mp.districtNum ? `nr ${mp.districtNum} — ${mp.districtName ?? ""}` : "—"}${mp.voivodeship ? ` (woj. ${mp.voivodeship})` : ""}`,
    },
    { label: "Zawód", value: mp.profession ?? "—" },
    { label: "Głosy w wyborach", value: mp.numberOfVotes ? mp.numberOfVotes.toLocaleString("pl-PL") : "—" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: "/ludzie", label: "Posłowie" }}
        eyebrow={`Poseł na Sejm RP · ${mp.term}. kadencja`}
        title={mp.firstLastName}
        description={!mp.active ? `Mandat wygasł${mp.inactiveCause ? ` (${mp.inactiveCause})` : ""}.` : undefined}
        actions={
          <>
            {mp.email && (
              <a href={`mailto:${mp.email}`} className={buttonClasses({ variant: "primary" })}>
                <Mail size={16} aria-hidden="true" />
                Napisz e-mail
              </a>
            )}
            <Link href={`/sejm/szukaj?posel=${mp.sejmId}&sort=data`} className={buttonClasses({ variant: "secondary" })}>
              <Search size={16} aria-hidden="true" />
              Wypowiedzi
            </Link>
          </>
        }
      />

      <Card>
        <MetaList items={meta} className="lg:grid-cols-4" />
        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-border pt-4 text-[0.8125rem]">
          {mp.email && (
            <a href={`mailto:${mp.email}`} className="inline-flex min-w-0 items-center gap-1.5 text-accent-text hover:underline">
              <Mail size={14} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{mp.email}</span>
            </a>
          )}
          {club?.email && (
            <a href={`mailto:${club.email}`} className="inline-flex min-w-0 items-center gap-1.5 text-secondary hover:underline">
              <Mail size={14} aria-hidden="true" className="shrink-0" />
              <span className="truncate">Klub: {club.email}</span>
            </a>
          )}
          {mp.photoUrl && (
            <a
              href={mp.photoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-secondary hover:underline"
            >
              Zdjęcie (API Sejmu)
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          )}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <Section title="Komisje" description={`${mp.committees.length} członkostw`}>
          {mp.committees.length === 0 ? (
            <EmptyState compact title="Brak członkostwa" description="Poseł nie zasiada w komisjach (wg API Sejmu)." />
          ) : (
            <ul className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
              {mp.committees.map((c) => (
                <li key={c.committee.code} className="border-b border-border px-4 py-3 last:border-0">
                  <Link href={`/komisje/${c.committee.code}`} className="rounded-sm text-sm font-medium text-foreground hover:underline">
                    {c.committee.name}
                  </Link>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                    <span>{c.function ?? "członek"}</span>
                    {c.committee.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone size={12} aria-hidden="true" />
                        {c.committee.phone}
                      </span>
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          title="Ostatnie wypowiedzi"
          description={`${mp._count.statements.toLocaleString("pl-PL")} w bazie`}
          action={
            <Link href={`/sejm/szukaj?posel=${mp.sejmId}&sort=data`} className="rounded-sm text-[0.8125rem] font-medium text-accent-text hover:underline">
              Szukaj w wypowiedziach →
            </Link>
          }
        >
          {statements.length === 0 ? (
            <EmptyState
              compact
              icon={<MessageSquareQuote size={18} aria-hidden="true" />}
              title="Brak wypowiedzi"
              description="W pobranym okresie nie zarejestrowano wypowiedzi tego posła."
            />
          ) : (
            <ol className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
              {statements.map((s) => (
                <li key={s.id} className="flex gap-3 border-b border-border px-4 py-3.5 last:border-0 sm:px-5">
                  <ChannelIcon channel={s.source === "PLENARY" ? "POSIEDZENIA" : "KOMISJE"} size="md" className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
                      <span className="tnum">{formatDayPL(s.date)}</span>
                      <span aria-hidden="true">·</span>
                      {s.source === "PLENARY" ? (
                        <Link href={`/sejm/${s.sittingNumber}/${isoDay(s.date)}`} className="rounded-sm font-medium text-secondary hover:underline">
                          {s.sittingNumber}. posiedzenie Sejmu
                        </Link>
                      ) : (
                        <Link href={`/komisje/${s.committeeCode}`} className="rounded-sm font-medium text-secondary hover:underline">
                          {s.committeeName ?? SOURCE_LABEL_PL[s.source]}
                        </Link>
                      )}
                    </p>
                    {s.agendaItem && <p className="mt-1 line-clamp-2 text-xs text-muted">{s.agendaItem.slice(0, 250)}</p>}
                    <p className="mt-1.5 text-sm leading-relaxed text-secondary">
                      {(s.excerpt ?? "").replace(/\s+/g, " ")}
                      {s.textLength > (s.excerpt?.length ?? 0) ? " …" : ""}
                    </p>
                    <Link href={`/sejm/wypowiedz/${s.id}`} className="mt-1.5 inline-block rounded-sm text-xs font-medium text-accent-text hover:underline">
                      Cała wypowiedź
                    </Link>
                  </div>
                </li>
              ))}
            </ol>
          )}
          {!mp.active && <Badge className="w-fit border-dashed">mandat wygasł</Badge>}
        </Section>
      </div>
    </div>
  );
}
