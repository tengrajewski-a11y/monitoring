import Link from "next/link";
import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { ArrowRight, Bell, CalendarDays, CirclePlus, FileStack, Newspaper } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { isStaffRole } from "@/lib/roles";
import { UPCOMING_DAYS, getOverview, type TimelineEntry } from "@/lib/overview";
import { pluralizePL } from "@/lib/labels";
import { CHANNELS, channelForSource, type ChannelId } from "@/lib/channels";
import { htmlToText } from "@/lib/text";
import { RefreshButton } from "@/components/RefreshButton";
import { Coverage } from "@/components/dashboard/Coverage";
import { KeyActs } from "@/components/dashboard/KeyActs";
import { UpcomingSittings } from "@/components/dashboard/UpcomingSittings";
import { DomainFilterChips } from "@/components/shell/DomainFilter";
import { getDomainFilter } from "@/lib/domain-filter.server";
import {
  ChannelIcon,
  DomainChip,
  DomainIcon,
  EmptyState,
  EventTypeBadge,
  LinkCard,
  Section,
  SectionLink,
  StatTile,
  buttonClasses,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Przegląd" };

const nf = new Intl.NumberFormat("pl-PL");
const dateLong = new Intl.DateTimeFormat("pl-PL", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const dateShort = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short" });
const timeFmt = new Intl.DateTimeFormat("pl-PL", { hour: "2-digit", minute: "2-digit" });

export default async function DashboardPage() {
  const user = await requireUser();
  const df = await getDomainFilter(user);
  const o = await getOverview(user, df.globalSlugs);
  const now = new Date();
  const k = o.kpis;
  const filterLabel = df.selected.length
    ? df.selected.map((d) => d.name).join(", ")
    : null;

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      {/* ── Nagłówek: data, podsumowanie, akcje ── */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted first-letter:uppercase">
            {dateLong.format(now)}
            {o.lastSync && (
              <span className="font-medium normal-case tracking-normal">
                {" "}
                · synchronizacja {dateShort.format(o.lastSync)}, {timeFmt.format(o.lastSync)}
              </span>
            )}
          </p>
          <h1 className="font-brand mt-1.5 text-[1.875rem] font-medium leading-[1.1] tracking-[-0.015em] text-foreground sm:text-[2.25rem]">
            Przegląd
          </h1>
          <p className="mt-2 max-w-2xl text-[0.9375rem] leading-relaxed text-secondary text-pretty">
            {filterLabel ? (
              <>
                Branże: <strong className="font-semibold text-foreground">{filterLabel}</strong>.{" "}
              </>
            ) : null}
            <strong className="font-semibold text-foreground">{nf.format(k.newWeek)}</strong>{" "}
            {pluralizePL(k.newWeek, "nowa pozycja", "nowe pozycje", "nowych pozycji")} w tygodniu,{" "}
            <strong className="font-semibold text-foreground">{nf.format(k.changesWeek)}</strong>{" "}
            {pluralizePL(k.changesWeek, "zmiana", "zmiany", "zmian")} w procesach i{" "}
            <strong className="font-semibold text-foreground">{nf.format(k.sittingsThisWeek)}</strong>{" "}
            {pluralizePL(k.sittingsThisWeek, "posiedzenie", "posiedzenia", "posiedzeń")} komisji.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link href="/monitoring" className={buttonClasses({ variant: "primary" })}>
            <FileStack size={16} aria-hidden="true" />
            Monitoring
          </Link>
          <Link href="/alerty" className={buttonClasses({ variant: "secondary" })}>
            <Bell size={16} aria-hidden="true" />
            Alerty
          </Link>
          {isStaffRole(user.role) && <RefreshButton />}
        </div>
      </header>

      {/* ── Globalny filtr branż (ten sam stan co w pasku bocznym) ── */}
      <section aria-labelledby="branze-title" className="flex flex-col gap-2.5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="branze-title" className="text-xs font-semibold uppercase tracking-[0.08em] text-muted">
            Branże
          </h2>
          <p className="hidden text-xs text-muted sm:block">Wybór obowiązuje w całej aplikacji i jest zapamiętywany.</p>
        </div>
        <DomainFilterChips counts={o.domainTotals} label="Filtr branż" />
      </section>

      {/* ── Najważniejsze: nadchodzące posiedzenia komisji + kluczowe akty prawne ── */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:gap-6">
        <Section
          id="nadchodzace"
          title="Nadchodzące posiedzenia komisji"
          description={`Najbliższe ${UPCOMING_DAYS} dni${o.filtered ? " · komisje właściwe dla wybranych branż" : ""}`}
          action={<SectionLink href="/komisje">Wszystkie komisje</SectionLink>}
        >
          <UpcomingSittings
            sittings={o.upcoming}
            inHorizon={o.upcomingInHorizon}
            horizonDays={UPCOMING_DAYS}
            domains={df.domains}
            filtered={o.filtered}
          />
        </Section>
        <Section
          id="akty"
          title="Kluczowe akty prawne"
          description={`Ustawy, projekty i rozporządzenia z ruchem w procesie${o.filtered ? " · wybrane branże" : ""}`}
          action={<SectionLink href="/monitoring?status=W_TOKU">Projekty w toku</SectionLink>}
        >
          <KeyActs acts={o.keyActs} filtered={o.filtered} />
        </Section>
      </div>

      {/* ── Zasięg źródeł (zamiast konstelacji) ── */}
      <Coverage channels={o.channels} filtered={o.filtered} />

      {/* ── KPI ── */}
      <section aria-label="Najważniejsze liczby" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Nowe dziś"
          value={nf.format(k.newToday)}
          hint={`${nf.format(k.newWeek)} w ostatnich 7 dniach`}
          trend={k.newTrend}
          trendLabels={k.dayLabels}
          href="/monitoring"
          color="#15803D"
          icon={<CirclePlus size={15} aria-hidden="true" />}
        />
        <StatTile
          label="Zmiany w procesach"
          value={nf.format(k.changesWeek)}
          hint="w ostatnich 7 dniach"
          trend={k.changeTrend}
          trendLabels={k.dayLabels}
          href="/alerty"
          color="#B45309"
          icon={<Bell size={15} aria-hidden="true" />}
        />
        <StatTile
          label="Posiedzenia w tym tygodniu"
          value={nf.format(k.sittingsThisWeek)}
          hint={`${nf.format(o.committeesCount)} komisji w monitoringu`}
          trend={k.sittingWeeks}
          trendLabels={k.weekLabels}
          href="/komisje"
          color="#B3263A"
          icon={<CalendarDays size={15} aria-hidden="true" />}
        />
        <StatTile
          label="Wzmianki medialne"
          value={nf.format(k.mediaWeek)}
          hint={k.mediaTotal > 0 ? "w ostatnich 7 dniach" : "moduł mediów w przygotowaniu"}
          trend={k.mediaTotal > 0 ? k.mediaTrend : undefined}
          trendLabels={k.dayLabels}
          href="/media"
          color="#0F766E"
          icon={<Newspaper size={15} aria-hidden="true" />}
        />
      </section>

      {/* ── Co się zmieniło + posiedzenia ── */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-6">
        <Section
          id="zmiany"
          title="Co się zmieniło"
          description="Wszystkie kanały, od najnowszych"
          action={<SectionLink href="/alerty">Wszystkie zmiany</SectionLink>}
        >
          {o.timeline.length > 0 ? (
            <Timeline entries={o.timeline} />
          ) : (
            <EmptyState
              title="Brak zarejestrowanych zmian"
              description="Zmiany pojawią się po kolejnym imporcie danych ze źródeł."
            />
          )}
        </Section>

        <div className="flex flex-col gap-8">
          <Section
            id="posiedzenia"
            title="Ostatnie posiedzenia"
            action={<SectionLink href="/komisje">Komisje</SectionLink>}
          >
            <Sittings sittings={o.recentSittings.slice(0, 6)} upcoming={false} />
          </Section>
        </div>
      </div>

      {/* ── Dziedziny ── */}
      <Section
        id="dziedziny"
        title="Branże"
        description={o.filtered ? "Wybrane branże — aktywność w tym tygodniu" : "Aktywność w obszarach polityk publicznych"}
        action={<SectionLink href="/dziedziny">Wszystkie dziedziny</SectionLink>}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {o.domains.map((d) => (
            <LinkCard
              key={d.id}
              href={`/monitoring?dziedzina=${d.slug}`}
              className="dm-card flex flex-col"
              style={{ "--d": d.color } as CSSProperties}
            >
              <div className="flex items-start gap-2.5">
                <DomainIcon icon={d.icon} slug={d.slug} color={d.color} size="md" />
                <h3 className="line-clamp-2 min-h-[2.75em] text-sm font-semibold leading-snug text-foreground">{d.name}</h3>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="tnum text-2xl font-semibold tracking-[-0.02em] text-foreground">
                  {nf.format(d.total)}
                </span>
                <span className="text-xs text-muted">{pluralizePL(d.total, "pozycja", "pozycje", "pozycji")}</span>
              </div>
              <p className={`tnum mt-0.5 text-xs font-medium ${d.newWeek > 0 ? "text-brass-text" : "text-muted"}`}>
                {d.newWeek > 0 ? `+${nf.format(d.newWeek)} w tym tygodniu` : "bez zmian w tym tygodniu"}
              </p>
              {d.latest.length > 0 && (
                <ul className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3">
                  {d.latest.map((it) => (
                    <li key={it.id} className="flex items-start gap-2 text-[0.8125rem] leading-snug text-secondary">
                      <ChannelIcon channel={it.source} variant="glyph" size="xs" className="mt-0.5" />
                      <span className="line-clamp-2">{it.title}</span>
                    </li>
                  ))}
                </ul>
              )}
              <span className="mt-auto inline-flex items-center gap-1 pt-3 text-xs font-medium text-accent-text">
                Zobacz pozycje
                <ArrowRight size={13} aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
              </span>
            </LinkCard>
          ))}
        </div>
      </Section>
    </div>
  );
}

function channelColor(channel: string) {
  return (CHANNELS[channel as ChannelId] ?? channelForSource(channel))?.color ?? "var(--subtle)";
}

function Timeline({ entries }: { entries: TimelineEntry[] }) {
  return (
    <ol className="relative overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
      {entries.map((e) => (
        <li key={e.id} className="border-b border-border last:border-0">
          <Link
            href={e.href}
            style={{ "--c": channelColor(e.channel) } as CSSProperties}
            className="ch-rail group flex gap-3 px-4 py-3 transition-colors hover:bg-sunken/70 focus-visible:outline-offset-[-2px] sm:px-5"
          >
            <ChannelIcon channel={e.channel} size="md" className="mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                {e.kind === "posiedzenie" ? (
                  <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-[5px] border border-border bg-sunken px-1.5 text-[0.6875rem] font-semibold text-secondary">
                    <CalendarDays size={12} aria-hidden="true" />
                    Posiedzenie
                  </span>
                ) : (
                  <EventTypeBadge type={e.eventType} />
                )}
                <p className="min-w-0 flex-1 truncate text-[0.8125rem] text-secondary" title={e.label}>
                  {e.kind === "posiedzenie" ? e.label.replace(/^Posiedzenie /, "") : e.label}
                </p>
                <time dateTime={e.date.toISOString()} className="tnum shrink-0 text-xs text-muted">
                  {dateShort.format(e.date)}
                </time>
              </div>
              <p className="mt-0.5 line-clamp-2 text-sm leading-snug text-foreground group-hover:underline group-hover:decoration-border-strong group-hover:underline-offset-2">
                {e.title}
              </p>
              {e.domains.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {e.domains.map((d) => (
                    <DomainChip key={d.id} name={d.name} color={d.color} size="xs" />
                  ))}
                </div>
              )}
            </div>
          </Link>
        </li>
      ))}
    </ol>
  );
}

type SittingRow = {
  id: string;
  number: number;
  date: Date | null;
  agenda: string | null;
  committee: { name: string; code: string };
};

function Sittings({ sittings, upcoming }: { sittings: SittingRow[]; upcoming: boolean }) {
  if (sittings.length === 0) {
    return <EmptyState compact title="Brak posiedzeń" description="Kalendarz komisji pojawi się po imporcie." />;
  }
  const day = new Intl.DateTimeFormat("pl-PL", { day: "numeric" });
  const mon = new Intl.DateTimeFormat("pl-PL", { month: "short" });
  return (
    <ul className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
      {sittings.map((s) => (
        <li key={s.id} className="border-b border-border last:border-0">
          <Link
            href={`/komisje/${s.committee.code}`}
            className="flex gap-3 px-4 py-3 transition-colors hover:bg-sunken/70 focus-visible:outline-offset-[-2px]"
          >
            <span
              className={`flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-md border ${
                upcoming ? "border-accent/25 bg-accent-soft text-accent-text" : "border-border bg-sunken text-secondary"
              }`}
            >
              {s.date ? (
                <>
                  <span className="tnum text-[0.9375rem] font-semibold leading-none">{day.format(s.date)}</span>
                  <span className="mt-0.5 text-[0.625rem] font-medium uppercase leading-none">{mon.format(s.date)}</span>
                </>
              ) : (
                <span className="text-xs">—</span>
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-1 text-sm font-medium text-foreground">{s.committee.name}</span>
              <span className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted">
                Posiedzenie nr {s.number}
                {s.agenda ? ` · ${htmlToText(s.agenda)}` : ""}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
