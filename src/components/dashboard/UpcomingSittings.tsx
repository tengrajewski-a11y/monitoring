import Link from "next/link";
import { CalendarClock, Lock, MapPin } from "lucide-react";
import { committeeDomains } from "@/lib/committee-domains";
import { htmlToText } from "@/lib/text";
import { pluralizePL } from "@/lib/labels";
import { DomainIcon } from "@/components/ui/DomainIcon";
import { EmptyState } from "@/components/ui/Feedback";

export type UpcomingSitting = {
  id: string;
  number: number;
  date: Date | null;
  startTime: Date | null;
  room: string | null;
  agenda: string | null;
  closed: boolean;
  committee: { name: string; code: string };
};

type DomainRef = { slug: string; name: string; color: string; icon: string | null };

const TZ = "Europe/Warsaw";
const dayKeyFmt = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("pl-PL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
const dayNum = new Intl.DateTimeFormat("pl-PL", { timeZone: TZ, day: "numeric" });
const monFmt = new Intl.DateTimeFormat("pl-PL", { timeZone: TZ, month: "short" });
const timeFmt = new Intl.DateTimeFormat("pl-PL", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

function relativeDay(key: string, todayKey: string): string | null {
  const diff = Math.round((Date.parse(key) - Date.parse(todayKey)) / 86_400_000);
  if (diff === 0) return "dziś";
  if (diff === 1) return "jutro";
  if (diff > 1) return `za ${diff} ${pluralizePL(diff, "dzień", "dni", "dni")}`;
  return null;
}

/**
 * Nadchodzące posiedzenia komisji pogrupowane wg dnia: godzina, komisja,
 * fragment porządku obrad, branże właściwe dla komisji. Zawężone globalnym
 * filtrem branż (po stronie serwera, `overview.ts`).
 */
export function UpcomingSittings({
  sittings,
  inHorizon,
  horizonDays,
  domains,
  filtered,
}: {
  sittings: UpcomingSitting[];
  inHorizon: number;
  horizonDays: number;
  domains: DomainRef[];
  filtered: boolean;
}) {
  if (sittings.length === 0) {
    return (
      <EmptyState
        compact
        icon={<CalendarClock size={18} aria-hidden="true" />}
        title={filtered ? "Brak zaplanowanych posiedzeń komisji dla wybranych branż" : "Brak zaplanowanych posiedzeń"}
        description="Kalendarz komisji odświeża się przy każdym imporcie danych z Sejmu."
      />
    );
  }
  const bySlug = new Map(domains.map((d) => [d.slug, d]));
  const todayKey = dayKeyFmt.format(new Date());
  const groups: { key: string; date: Date; items: UpcomingSitting[] }[] = [];
  for (const s of sittings) {
    if (!s.date) continue;
    const key = dayKeyFmt.format(s.date);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(s);
    else groups.push({ key, date: s.date, items: [s] });
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
      {groups.map((g) => {
        const rel = relativeDay(g.key, todayKey);
        return (
          <section key={g.key} aria-label={dayFmt.format(g.date)} className="border-b border-border last:border-0">
            <h3 className="flex items-baseline justify-between gap-3 bg-sunken/60 px-4 py-1.5 text-xs font-semibold text-secondary sm:px-5">
              <span className="first-letter:uppercase">{dayFmt.format(g.date)}</span>
              {rel && <span className="font-medium text-brass-text">{rel}</span>}
            </h3>
            <ul>
              {g.items.map((s) => {
                const ds = committeeDomains(s.committee.code)
                  .map((slug) => bySlug.get(slug))
                  .filter((d): d is DomainRef => Boolean(d));
                const agenda = htmlToText(s.agenda).replace(/\s+/g, " ").trim();
                const start = s.startTime ?? s.date;
                return (
                  <li key={s.id} className="border-t border-border first:border-0">
                    <Link
                      href={`/komisje/${s.committee.code}`}
                      className="group flex gap-3 px-4 py-3 transition-colors hover:bg-sunken/70 focus-visible:outline-offset-[-2px] sm:px-5"
                    >
                      <span className="flex w-11 shrink-0 flex-col items-center rounded-md border border-accent/25 bg-accent-soft py-1 text-accent-text">
                        <span className="tnum text-[0.9375rem] font-semibold leading-tight">{dayNum.format(g.date)}</span>
                        <span className="text-[0.625rem] font-medium uppercase leading-none">{monFmt.format(g.date)}</span>
                        {start && <span className="tnum mt-1 text-[0.6875rem] font-semibold leading-none">{timeFmt.format(start)}</span>}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-start gap-2">
                          <span className="min-w-0 flex-1 text-sm font-semibold leading-snug text-foreground group-hover:underline group-hover:decoration-border-strong group-hover:underline-offset-2">
                            {s.committee.name}
                          </span>
                          {ds.length > 0 && (
                            <span className="flex shrink-0 gap-1">
                              {ds.map((d) => (
                                <span key={d.slug} title={`Branża: ${d.name}`} className="inline-flex">
                                  <DomainIcon icon={d.icon} slug={d.slug} color={d.color} size="xs" />
                                  <span className="sr-only">Branża: {d.name}</span>
                                </span>
                              ))}
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                          <span className="tnum">
                            {s.committee.code} · nr {s.number}
                          </span>
                          {s.room && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={11} aria-hidden="true" />
                              {s.room}
                            </span>
                          )}
                          {s.closed && (
                            <span className="inline-flex items-center gap-1">
                              <Lock size={11} aria-hidden="true" />
                              zamknięte
                            </span>
                          )}
                        </span>
                        {agenda && (
                          <span className="mt-1 line-clamp-2 text-[0.8125rem] leading-snug text-secondary">{agenda}</span>
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <p className="border-t border-border px-4 py-2 text-xs text-muted sm:px-5">
        {inHorizon} {pluralizePL(inHorizon, "posiedzenie", "posiedzenia", "posiedzeń")} w ciągu {horizonDays} dni
        {sittings.length > inHorizon ? " · pokazano także kolejne terminy" : ""}
        {sittings.length < 6 ? " · tyle terminów opublikował dotąd kalendarz Sejmu" : ""}
      </p>
    </div>
  );
}
