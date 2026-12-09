import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowUpRight, CalendarClock, FileStack, Megaphone, NotebookPen, Search, X } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { isStaffRole } from "@/lib/roles";
import { getClientCard, searchForClient } from "@/lib/clients/card";
import { firstParam } from "@/lib/search-params";
import { KIND_LABEL, SOURCE_LABEL, STATUS_LABEL, platformLabel, pluralizePL } from "@/lib/labels";
import { cleanText } from "@/lib/search/text";
import { PROCESS_STATUS_LABEL, PROCESS_STATUS_TONE, STAKEHOLDER_TYPE_LABEL } from "@/lib/journal/labels";
import { EntryRow } from "@/components/journal/EntryCard";
import { MilestoneTimeline, formatDay } from "@/components/journal/Timeline";
import { ResultCard } from "@/app/szukaj/ResultCard";
import {
  Badge,
  Card,
  ChannelChip,
  DomainChip,
  EmptyState,
  List,
  PageHeader,
  Section,
  SectionLink,
  buttonClasses,
  controlClasses,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Karta klienta" };

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const timeFmt = new Intl.DateTimeFormat("pl-PL", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Warsaw" });
const dayFmt = new Intl.DateTimeFormat("pl-PL", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Warsaw" });

function excerptOf(text: string | null, max = 220): string {
  const t = cleanText(text).replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max).replace(/\s\S*$/, "")}…` : t;
}

export default async function ClientCardPage({ params, searchParams }: Props) {
  const user = await requireUser();
  const staff = isStaffRole(user.role);
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,100}$/i.test(slug)) notFound();
  const card = await getClientCard(user, slug);
  if (!card) notFound();
  const q = (firstParam((await searchParams).q) ?? "").slice(0, 300);
  const search = q ? await searchForClient(user, card.client, q) : null;
  const { client } = card;
  const domainMap = new Map(client.domains.map((d) => [d.id, d]));
  const now = new Date();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={staff ? { href: "/klienci", label: "Klienci" } : undefined}
        eyebrow={staff ? "Karta klienta" : "Twoja karta"}
        title={client.name}
        description={
          client.phrases.length
            ? `Marka i frazy obserwowane: ${client.phrases.map((p) => `„${p}”`).join(", ")}`
            : staff
              ? "Brak fraz obserwowanych — dodaj nazwę marki w Panelu admina › Frazy, aby śledzić wzmianki."
              : undefined
        }
        actions={
          staff ? (
            <Link href={`/dziennik?klient=${client.id}#nowy-wpis`} className={buttonClasses({ variant: "primary" })}>
              <NotebookPen size={15} aria-hidden="true" />
              Dodaj wpis
            </Link>
          ) : undefined
        }
      />

      {client.domains.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {client.domains.map((d) => (
            <DomainChip
              key={d.id}
              name={`${d.name} · ${card.domainCounts[d.id] ?? 0}`}
              color={d.color}
              href={`/monitoring?dziedzina=${d.slug}`}
            />
          ))}
        </div>
      )}

      <form method="get" role="search" className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Szukaj w sprawach klienta</span>
          <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder={`Szukaj w sprawach klienta ${client.name}: akty, posiedzenia, media, dziennik…`}
            className={`${controlClasses} h-11 pl-10 pr-3`}
          />
        </label>
        <button type="submit" className={buttonClasses({ variant: "primary", className: "h-11" })}>
          Szukaj
        </button>
      </form>

      {search && (
        <Section
          title={`Wyniki dla „${q}” — ${search.total} ${pluralizePL(search.total, "dokument", "dokumenty", "dokumentów")}`}
          description="Zawężone do dziedzin klienta, rekordów z nim powiązanych i jego fraz; wzmianki o marce są wyżej w rankingu."
          action={
            <Link href={`/klienci/${client.slug}`} className={buttonClasses({ variant: "ghost", size: "sm" })}>
              <X size={14} aria-hidden="true" />
              Wyczyść
            </Link>
          }
        >
          {search.hits.length === 0 ? (
            <EmptyState compact title="Brak wyników" description="Spróbuj innych słów albo pełnej wyszukiwarki." />
          ) : (
            <ul className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
              {search.hits.map((hit) => (
                <ResultCard key={`${hit.kind}:${hit.refId}`} hit={hit} domains={domainMap} />
              ))}
            </ul>
          )}
        </Section>
      )}

      {/* Najważniejsze dla klienta: nadchodzące posiedzenia komisji i kluczowe akty prawne. */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Section
          title={
            <span className="inline-flex items-center gap-2">
              <CalendarClock size={17} aria-hidden="true" />
              Nadchodzące posiedzenia komisji
            </span>
          }
          description="Najbliższe 45 dni — w dziedzinach klienta lub z jego frazą w porządku obrad."
          action={<SectionLink href="/komisje">Komisje</SectionLink>}
        >
          {card.upcomingSittings.length === 0 ? (
            <EmptyState compact title="Brak zaplanowanych posiedzeń w dziedzinach klienta" />
          ) : (
            <List>
              {card.upcomingSittings.map((s) => (
                <li key={s.id} className="flex gap-3 px-4 py-3 sm:px-5">
                  <div className="w-20 shrink-0 text-xs">
                    <p className="font-semibold text-foreground">{s.date ? dayFmt.format(s.date) : "—"}</p>
                    {s.startTime && <p className="tnum text-muted">{timeFmt.format(s.startTime)}</p>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/komisje/${encodeURIComponent(s.committee.code)}#posiedzenie-${s.number}`}
                      className="text-sm font-medium text-accent-text hover:underline"
                    >
                      {s.committee.name} — posiedzenie nr {s.number}
                    </Link>
                    {s.agenda && <p className="mt-0.5 line-clamp-3 text-[0.8125rem] text-muted">{excerptOf(s.agenda, 320)}</p>}
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {s.domainIds.map((id) => {
                        const d = domainMap.get(id);
                        return d ? <DomainChip key={id} name={d.name} color={d.color} size="xs" /> : null;
                      })}
                      {s.matchedPhrases.map((p) => (
                        <Badge key={p} tone="accent" className="h-5 text-[0.6875rem]">
                          „{p}”
                        </Badge>
                      ))}
                      {s.room && <span className="text-xs text-muted">{/^sala\b/i.test(s.room) ? s.room : `sala ${s.room}`}</span>}
                    </div>
                  </div>
                </li>
              ))}
            </List>
          )}
        </Section>

        <Section
          title={
            <span className="inline-flex items-center gap-2">
              <FileStack size={17} aria-hidden="true" />
              Kluczowe akty i projekty
            </span>
          }
          description="Ustawy, projekty i rozporządzenia (Sejm, RCL, Dz.U., EUR-Lex) w dziedzinach klienta — bez obwieszczeń."
          action={<SectionLink href="/monitoring">Monitoring</SectionLink>}
        >
          {card.legislative.length === 0 ? (
            <EmptyState compact title="Brak pozycji w dziedzinach klienta" />
          ) : (
            <List>
              {card.legislative.map((i) => (
                <li key={i.id} className="px-4 py-3 sm:px-5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <ChannelChip channel={i.source} />
                    <span>{KIND_LABEL[i.kind]}</span>
                    <Badge className="h-5 text-[0.6875rem]">{STATUS_LABEL[i.status]}</Badge>
                    {i.documentDate && <span className="tnum">{formatDay(i.documentDate)}</span>}
                  </div>
                  <Link href={`/monitoring/${i.id}`} className="mt-1 block text-sm font-medium text-foreground hover:underline">
                    {i.title}
                  </Link>
                  {i.stage && <p className="text-[0.8125rem] text-muted">Etap: {i.stage}</p>}
                </li>
              ))}
            </List>
          )}
        </Section>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Section title="Zmiany statusu i etapy" description="Ostatnie zdarzenia legislacyjne w dziedzinach klienta." action={<SectionLink href="/alerty">Alerty</SectionLink>}>
          {card.events.length === 0 ? (
            <EmptyState compact title="Brak zdarzeń" />
          ) : (
            <List>
              {card.events.map((e) => (
                <li key={e.id} className="px-4 py-2.5 text-sm sm:px-5">
                  <span className="tnum text-xs text-muted">{formatDay(e.date ?? e.createdAt)}</span>{" "}
                  <span className="font-medium text-foreground">{e.label}</span>
                  <Link href={`/monitoring/${e.item.id}`} className="block truncate text-[0.8125rem] text-accent-text hover:underline">
                    {e.item.title}
                  </Link>
                </li>
              ))}
            </List>
          )}
        </Section>

        <Section
          title={
            <span className="inline-flex items-center gap-2">
              <Megaphone size={17} aria-hidden="true" />
              Wzmianki o marce
            </span>
          }
          description={`${card.mentionsTotal} ${pluralizePL(card.mentionsTotal, "wzmianka", "wzmianki", "wzmianek")} w mediach i social media.`}
          action={client.phrases[0] ? <SectionLink href={`/media?fraza=${encodeURIComponent(client.phrases[0])}`}>Media</SectionLink> : undefined}
        >
          {card.mentions.length === 0 ? (
            <EmptyState compact title="Brak wzmianek" description={client.phrases.length ? undefined : "Klient nie ma fraz obserwowanych."} />
          ) : (
            <List>
              {card.mentions.map((m) => (
                <li key={m.id} className="px-4 py-3 sm:px-5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span className="font-medium text-secondary">{m.platform ? platformLabel(m.platform) : SOURCE_LABEL[m.source]}</span>
                    {m.author && <span>{m.author}</span>}
                    {m.publishedAt && <span className="tnum">{formatDay(m.publishedAt)}</span>}
                  </div>
                  <a
                    href={m.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="mt-1 inline-flex items-start gap-1 text-sm font-medium text-foreground hover:underline"
                  >
                    {m.title}
                    <ArrowUpRight size={13} aria-hidden="true" className="mt-1 shrink-0 text-muted" />
                  </a>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {m.matchedPhrases
                      .filter((p) => client.phrases.includes(p))
                      .map((p) => (
                        <Badge key={p} tone="accent" className="h-5 text-[0.6875rem]">
                          {p}
                        </Badge>
                      ))}
                  </div>
                </li>
              ))}
            </List>
          )}
        </Section>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Section
          title="Dziennik agencji"
          description="Wpisy powiązane z klientem lub jego dziedzinami."
          action={staff ? <SectionLink href={`/dziennik?klient=${client.id}`}>Wszystkie</SectionLink> : <SectionLink href="/dziennik">Dziennik</SectionLink>}
        >
          {card.entries.length === 0 ? (
            <EmptyState compact title="Brak wpisów" />
          ) : (
            <List>
              {card.entries.map((e) => (
                <EntryRow key={e.id} entry={e} showVisibility={staff} />
              ))}
            </List>
          )}
        </Section>

        <div className="flex flex-col gap-6">
          <Section title="Procesy śledzone" action={<SectionLink href="/procesy">Procesy</SectionLink>}>
            {card.processes.length === 0 ? (
              <EmptyState compact title="Brak procesów" />
            ) : (
              <Card>
                <ul className="flex flex-col gap-2">
                  {card.processes.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <Badge tone={PROCESS_STATUS_TONE[p.status]} className="h-5 text-[0.6875rem]">
                        {PROCESS_STATUS_LABEL[p.status]}
                      </Badge>
                      <Link href={`/procesy/${p.id}`} className="font-medium text-accent-text hover:underline">
                        {p.title}
                      </Link>
                      <span className="text-xs text-muted">{p.region}</span>
                    </li>
                  ))}
                </ul>
                {card.nextMilestones.length > 0 && (
                  <div className="mt-4 border-t border-border pt-4">
                    <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">Najbliższe kamienie milowe</p>
                    <MilestoneTimeline milestones={card.nextMilestones} now={now} />
                  </div>
                )}
              </Card>
            )}
          </Section>

          <Section title="Interesariusze" action={<SectionLink href="/ludzie/ekosystem">Ekosystem</SectionLink>}>
            {card.stakeholders.length === 0 ? (
              <EmptyState compact title="Brak powiązanych interesariuszy" />
            ) : (
              <List>
                {card.stakeholders.map((s) => (
                  <li key={s.id} className="px-4 py-2.5 text-sm sm:px-5">
                    <Link href={`/ludzie/ekosystem/${s.id}`} className="font-medium text-accent-text hover:underline">
                      {s.name}
                    </Link>
                    <span className="text-muted">
                      {" "}
                      — {[STAKEHOLDER_TYPE_LABEL[s.type], s.role, s.organization].filter(Boolean).join(", ")}
                    </span>
                  </li>
                ))}
              </List>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
