import Link from "next/link";
import type { Metadata } from "next";
import { BellOff } from "lucide-react";
import { getDomains, getRecentEvents } from "@/lib/queries";
import { StatusBadge } from "@/components/badges";
import { requireUser } from "@/lib/auth";
import { firstParam } from "@/lib/search-params";
import { ChannelIcon, DomainChip, EmptyState, FilterChip, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Alerty" };

type SearchParams = Promise<{ dziedzina?: string | string[] }>;

const dayKey = new Intl.DateTimeFormat("pl-PL", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("pl-PL", { hour: "2-digit", minute: "2-digit" });
const dateFmt = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", year: "numeric" });

export default async function AlertyPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const user = await requireUser();
  const sp = { dziedzina: firstParam((await searchParams).dziedzina)?.slice(0, 100) };
  const [domains, events] = await Promise.all([
    getDomains(user),
    getRecentEvents(user, { domainSlug: sp.dziedzina || undefined }, 80),
  ]);

  // Grupowanie wg dnia wykrycia zmiany.
  const groups: { day: string; events: typeof events }[] = [];
  for (const e of events) {
    const key = dayKey.format(e.createdAt);
    const last = groups[groups.length - 1];
    if (last && last.day === key) last.events.push(e);
    else groups.push({ day: key, events: [e] });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Legislacja"
        title="Alerty"
        description="Nowe pozycje oraz zmiany statusu i etapu wykryte przy kolejnych odświeżeniach danych — chronologicznie."
      />

      <div className="relative -mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:overflow-visible sm:px-0 sm:pb-0">
        <nav aria-label="Filtr dziedziny" className="flex w-max gap-2 sm:w-auto sm:flex-wrap">
          <FilterChip active={!sp.dziedzina} href="/alerty">
            Wszystkie dziedziny
          </FilterChip>
          {domains.map((d) => (
            <FilterChip key={d.slug} active={sp.dziedzina === d.slug} href={`/alerty?dziedzina=${d.slug}`} color={d.color}>
              {d.name}
            </FilterChip>
          ))}
        </nav>
      </div>

      {events.length === 0 ? (
        <EmptyState
          icon={<BellOff size={18} aria-hidden="true" />}
          title="Brak zarejestrowanych zmian"
          description="Zmiany pojawią się po kolejnym imporcie danych (npm run db:seed lub przycisk „Odśwież dane” na pulpicie)."
        />
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map((g) => (
            <section key={g.day} aria-label={g.day}>
              <h2 className="sticky top-14 z-10 -mx-1 mb-2 bg-background/90 px-1 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted backdrop-blur first-letter:uppercase lg:top-0">
                {g.day}
              </h2>
              <ol className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
                {g.events.map((event) => (
                  <li key={event.id} className="border-b border-border last:border-0">
                    <Link
                      href={`/monitoring/${event.item.id}`}
                      className="group flex gap-3 px-4 py-3.5 transition-colors hover:bg-sunken/70 focus-visible:outline-offset-[-2px] sm:px-5"
                    >
                      <ChannelIcon channel={event.item.source} size="md" className="mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <p className="text-[0.8125rem] font-medium text-accent-text">{event.label}</p>
                          <time dateTime={event.createdAt.toISOString()} className="tnum text-xs text-muted">
                            {timeFmt.format(event.createdAt)}
                          </time>
                        </div>
                        <p className="mt-0.5 text-sm leading-snug text-foreground group-hover:underline group-hover:decoration-border-strong group-hover:underline-offset-2">
                          {event.item.title}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={event.item.status} />
                          {event.item.domains.map(({ domain }) => (
                            <DomainChip key={domain.id} name={domain.name} color={domain.color} size="xs" />
                          ))}
                          {event.date && (
                            <span className="tnum text-xs text-muted">· data zdarzenia {dateFmt.format(event.date)}</span>
                          )}
                        </div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
