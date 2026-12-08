import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, Bell, CalendarDays, FileStack, Newspaper, RefreshCw, Sparkles } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { isStaffRole } from "@/lib/roles";
import { getOverview, type TimelineEntry } from "@/lib/overview";
import { CHANNELS, CHANNEL_GROUP_LABEL, type ChannelGroup } from "@/lib/channels";
import { pluralizePL } from "@/lib/labels";
import { htmlToText } from "@/lib/text";
import { RefreshButton } from "@/components/RefreshButton";
import { Constellation } from "@/components/dashboard/Constellation";
import { Tagline } from "@/components/brand/Brand";
import {
  ChannelIcon,
  DomainChip,
  DomainDot,
  EmptyState,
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

function greeting(d: Date) {
  const h = d.getHours();
  if (h < 5 || h >= 18) return "Dobry wieczór";
  return "Dzień dobry";
}

function firstName(name: string | null, email: string) {
  if (name) return name.split(/\s+/)[0];
  return email.split("@")[0];
}

export default async function DashboardPage() {
  const user = await requireUser();
  const o = await getOverview(user);
  const now = new Date();
  const k = o.kpis;
  const totalSignals = o.channels.reduce((s, c) => s + c.count, 0);

  return (
    <div className="flex flex-col gap-8 lg:gap-10">
      {/* ── Hero: tagline + konstelacja kanałów ── */}
      <section
        aria-labelledby="hero-title"
        className="relative overflow-hidden rounded-xl border border-border bg-surface shadow-xs"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_80%_at_85%_40%,var(--glow),transparent_70%)]"
        />
        <div className="relative grid items-center gap-2 p-5 sm:p-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-6 lg:p-8">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted first-letter:uppercase">
              {dateLong.format(now)}
            </p>
            <h1
              id="hero-title"
              className="font-brand mt-2 text-[1.875rem] font-medium leading-[1.1] tracking-[-0.015em] text-foreground sm:text-[2.375rem]"
            >
              {greeting(now)}, {firstName(user.name, user.email)}
            </h1>
            <Tagline className="mt-2 block text-[0.9375rem]" />
            <p className="mt-4 max-w-md text-[0.9375rem] leading-relaxed text-secondary text-pretty">
              {o.activeChannels} z {o.channels.length} kanałów aktywnych ·{" "}
              <strong className="font-semibold text-foreground">{nf.format(k.newWeek)}</strong>{" "}
              {pluralizePL(k.newWeek, "nowa pozycja", "nowe pozycje", "nowych pozycji")} w tygodniu,{" "}
              <strong className="font-semibold text-foreground">{nf.format(k.changesWeek)}</strong>{" "}
              {pluralizePL(k.changesWeek, "zmiana", "zmiany", "zmian")} statusu i{" "}
              <strong className="font-semibold text-foreground">{nf.format(k.sittingsThisWeek)}</strong>{" "}
              {pluralizePL(k.sittingsThisWeek, "posiedzenie", "posiedzenia", "posiedzeń")} komisji.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <Link href="/monitoring" className={buttonClasses({ variant: "primary" })}>
                <FileStack size={16} aria-hidden="true" />
                Otwórz monitoring
              </Link>
              <Link href="/alerty" className={buttonClasses({ variant: "secondary" })}>
                <Bell size={16} aria-hidden="true" />
                Alerty
              </Link>
              {isStaffRole(user.role) && <RefreshButton />}
            </div>
            {o.lastSync && (
              <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-muted">
                <RefreshCw size={12} aria-hidden="true" />
                Ostatnia synchronizacja {dateShort.format(o.lastSync)}, {timeFmt.format(o.lastSync)}
              </p>
            )}
          </div>
          <div className="-mx-2 mt-4 min-w-0 sm:mx-0 lg:mt-0">
            <Constellation channels={o.channels} total={totalSignals} />
          </div>
        </div>
      </section>

      {/* ── KPI ── */}
      <section aria-label="Najważniejsze liczby" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Nowe dziś"
          value={nf.format(k.newToday)}
          hint={`${nf.format(k.newWeek)} w ostatnich 7 dniach`}
          trend={k.newTrend}
          trendLabels={k.dayLabels}
          href="/monitoring"
          icon={<Sparkles size={15} aria-hidden="true" />}
        />
        <StatTile
          label="Zmiany statusu"
          value={nf.format(k.changesWeek)}
          hint="w ostatnich 7 dniach"
          trend={k.changeTrend}
          trendLabels={k.dayLabels}
          href="/alerty"
          icon={<Bell size={15} aria-hidden="true" />}
        />
        <StatTile
          label="Posiedzenia w tym tygodniu"
          value={nf.format(k.sittingsThisWeek)}
          hint={`${nf.format(o.committeesCount)} komisji w monitoringu`}
          trend={k.sittingWeeks}
          trendLabels={k.weekLabels}
          href="/komisje"
          icon={<CalendarDays size={15} aria-hidden="true" />}
        />
        <StatTile
          label="Wzmianki medialne"
          value={nf.format(k.mediaWeek)}
          hint={k.mediaTotal > 0 ? "w ostatnich 7 dniach" : "moduł mediów w przygotowaniu"}
          trend={k.mediaTotal > 0 ? k.mediaTrend : undefined}
          trendLabels={k.dayLabels}
          href="/media"
          icon={<Newspaper size={15} aria-hidden="true" />}
        />
      </section>

      {/* ── Co się zmieniło + posiedzenia ── */}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-6">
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
            title={o.upcoming.length ? "Najbliższe posiedzenia" : "Ostatnie posiedzenia"}
            action={<SectionLink href="/komisje">Komisje</SectionLink>}
          >
            <Sittings sittings={o.upcoming.length ? o.upcoming : o.recentSittings} upcoming={o.upcoming.length > 0} />
          </Section>

          <Section id="kanaly" title="Kanały" description={`${o.activeChannels} aktywnych z ${o.channels.length}`}>
            <ChannelList channels={o.channels} />
          </Section>
        </div>
      </div>

      {/* ── Dziedziny ── */}
      <Section
        id="dziedziny"
        title="Dziedziny"
        description="Aktywność w obszarach polityk publicznych"
        action={<SectionLink href="/dziedziny">Wszystkie dziedziny</SectionLink>}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(200px,1fr))]">
          {o.domains.map((d) => (
            <LinkCard key={d.id} href={`/monitoring?dziedzina=${d.slug}`} className="flex flex-col">
              <div className="flex items-start gap-2">
                <DomainDot color={d.color} className="mt-1.5 h-2.5 w-2.5" />
                <h3 className="line-clamp-2 min-h-[2.75em] text-sm font-semibold leading-snug text-foreground">{d.name}</h3>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="tnum text-2xl font-semibold tracking-[-0.02em] text-foreground">
                  {nf.format(d.total)}
                </span>
                <span className="text-xs text-muted">{pluralizePL(d.total, "pozycja", "pozycje", "pozycji")}</span>
              </div>
              <p className={`tnum mt-0.5 text-xs font-medium ${d.newWeek > 0 ? "text-accent-text" : "text-muted"}`}>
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

function Timeline({ entries }: { entries: TimelineEntry[] }) {
  return (
    <ol className="relative overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
      {entries.map((e) => (
        <li key={e.id} className="border-b border-border last:border-0">
          <Link
            href={e.href}
            className="group flex gap-3 px-4 py-3.5 transition-colors hover:bg-sunken/70 focus-visible:outline-offset-[-2px] sm:px-5"
          >
            <ChannelIcon channel={e.channel} size="md" className="mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <p className="text-[0.8125rem] font-medium text-accent-text">{e.label}</p>
                <time dateTime={e.date.toISOString()} className="tnum text-xs text-muted">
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

function ChannelList({ channels }: { channels: { id: keyof typeof CHANNELS; count: number; live: boolean | null }[] }) {
  const groups = (Object.keys(CHANNEL_GROUP_LABEL) as ChannelGroup[]).map((g) => ({
    g,
    items: channels.filter((c) => CHANNELS[c.id].group === g),
  }));
  return (
    <div className="rounded-lg border border-border bg-surface p-4 shadow-xs">
      <dl className="flex flex-col gap-3">
        {groups.map(({ g, items }) => (
          <div key={g}>
            <dt className="text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-muted">
              {CHANNEL_GROUP_LABEL[g]}
            </dt>
            <dd className="mt-1.5 flex flex-wrap gap-1.5">
              {items.map((c) => (
                <span
                  key={c.id}
                  title={
                    c.count > 0
                      ? `${CHANNELS[c.id].label}: ${nf.format(c.count)}${c.live === false ? " (dane przykładowe)" : ""}`
                      : `${CHANNELS[c.id].label}: w przygotowaniu`
                  }
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md border pl-0.5 pr-2 text-xs font-medium ${
                    c.count > 0 ? "border-border bg-surface text-secondary" : "border-dashed border-border text-muted"
                  }`}
                >
                  <ChannelIcon channel={c.id} size="sm" className={c.count > 0 ? undefined : "opacity-50 grayscale"} />
                  {CHANNELS[c.id].short}
                  {c.count > 0 && <span className="tnum text-muted">{nf.format(c.count)}</span>}
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
