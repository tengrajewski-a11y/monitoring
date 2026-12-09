import Link from "next/link";
import type { Metadata } from "next";
import { Milestone as MilestoneIcon } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getDomains } from "@/lib/queries";
import { isStaffRole } from "@/lib/roles";
import {
  getJournalFormOptions,
  getMilestoneTimeline,
  getProcesses,
  milestoneDate,
  parseProcessSearchParams,
  type ProcessListRow,
} from "@/lib/journal/queries";
import { PROCESS_STATUSES, PROCESS_STATUS_LABEL, PROCESS_STATUS_TONE, VISIBILITY_LABEL } from "@/lib/journal/labels";
import { toEntryFormOptions } from "@/lib/journal/form-options";
import { pluralizePL } from "@/lib/labels";
import { ProcessForm } from "@/components/journal/ProcessForms";
import { MilestoneTimeline, formatDay } from "@/components/journal/Timeline";
import {
  Badge,
  Card,
  DomainChip,
  EmptyState,
  FilterChip,
  PageHeader,
  Section,
  Select,
  buttonClasses,
  hrefWith,
} from "@/components/ui";
import { createProcessAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Procesy śledzone" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const DAY = 86_400_000;

function nextMilestone(p: ProcessListRow, now: Date) {
  return p.milestones
    .filter((m) => m.status === "PLANOWANY" || m.status === "OPOZNIONY")
    .map((m) => ({ m, d: milestoneDate(m) }))
    .filter((x) => x.d && x.d.getTime() >= now.getTime() - DAY)
    .sort((a, b) => a.d!.getTime() - b.d!.getTime())[0]?.m;
}

function ProcessCard({ p, staff, now }: { p: ProcessListRow; staff: boolean; now: Date }) {
  const done = p.milestones.filter((m) => m.status === "ZREALIZOWANY").length;
  const next = nextMilestone(p, now);
  return (
    <li>
      <Link
        href={`/procesy/${p.id}`}
        className="group flex h-full flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-xs transition-colors hover:border-border-strong"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge tone={PROCESS_STATUS_TONE[p.status]}>{PROCESS_STATUS_LABEL[p.status]}</Badge>
          <span className="font-medium text-secondary">{p.region}</span>
          {staff && p.visibility === "SHARED" && <span>{VISIBILITY_LABEL.SHARED}</span>}
        </div>
        <p className="font-semibold leading-snug text-foreground group-hover:underline">{p.title}</p>
        {p.milestones.length > 0 && (
          <div>
            <div className="h-1.5 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
              <div className="h-full rounded-full bg-success" style={{ width: `${Math.round((done / p.milestones.length) * 100)}%` }} />
            </div>
            <p className="mt-1 text-xs text-muted">
              {done}/{p.milestones.length} {pluralizePL(p.milestones.length, "kamień milowy", "kamienie milowe", "kamieni milowych")}
            </p>
          </div>
        )}
        {next && (
          <p className="text-[0.8125rem] text-secondary">
            Następny: <span className="font-medium text-foreground">{next.title}</span> · {formatDay(milestoneDate(next))}
          </p>
        )}
        <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
          {p.domains.map((d) => (
            <DomainChip key={d.id} name={d.name} color={d.color} size="xs" />
          ))}
          {p.clients &&
            p.clients.map((c) => (
              <Badge key={c.id} className="h-5 text-[0.6875rem]">
                {c.name}
              </Badge>
            ))}
        </div>
      </Link>
    </li>
  );
}

export default async function ProcessesPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const staff = isStaffRole(user.role);
  const filters = parseProcessSearchParams(await searchParams);
  const now = new Date();
  const [processes, timeline, domains, options] = await Promise.all([
    getProcesses(user, filters),
    getMilestoneTimeline(user, { from: new Date(now.getTime() - 30 * DAY), to: new Date(now.getTime() + 180 * DAY) }),
    getDomains(user),
    getJournalFormOptions(user),
  ]);
  const params = { status: filters.status, dziedzina: filters.domainSlug, klient: filters.clientId };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Agencja"
        title="Procesy śledzone ręcznie"
        description="Procesy spoza automatycznego monitoringu — np. wdrożenie AI Act, legislacja w USA, wydarzenia gospodarcze — z kamieniami milowymi i osią czasu."
        actions={
          staff ? (
            <a href="#nowy" className={buttonClasses({ variant: "primary" })}>
              Nowy proces
            </a>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <nav aria-label="Status" className="flex flex-wrap gap-2">
          <FilterChip active={!filters.status} href={hrefWith("/procesy", { ...params, status: undefined })}>
            Wszystkie
          </FilterChip>
          {PROCESS_STATUSES.map((s) => (
            <FilterChip key={s} active={filters.status === s} href={hrefWith("/procesy", { ...params, status: s })}>
              {PROCESS_STATUS_LABEL[s]}
            </FilterChip>
          ))}
        </nav>
        <form method="get" action="/procesy" className="flex gap-2">
          {filters.status && <input type="hidden" name="status" value={filters.status} />}
          <Select name="dziedzina" defaultValue={filters.domainSlug ?? ""} aria-label="Dziedzina" size="sm">
            <option value="">Wszystkie dziedziny</option>
            {domains.map((d) => (
              <option key={d.slug} value={d.slug}>
                {d.name}
              </option>
            ))}
          </Select>
          <button type="submit" className={buttonClasses({ variant: "secondary", size: "sm" })}>
            Filtruj
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Section title={`${processes.length} ${pluralizePL(processes.length, "proces", "procesy", "procesów")}`}>
          {processes.length === 0 ? (
            <EmptyState
              icon={<MilestoneIcon size={18} aria-hidden="true" />}
              title="Brak procesów"
              description={staff ? "Dodaj pierwszy proces, np. „AI Act — wdrożenie od stycznia”." : "Brak udostępnionych procesów."}
            />
          ) : (
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {processes.map((p) => (
                <ProcessCard key={p.id} p={p} staff={staff} now={now} />
              ))}
            </ul>
          )}
        </Section>

        <Section title="Oś czasu" description="Kamienie milowe: ostatnie 30 dni i najbliższe 6 miesięcy.">
          <Card>
            {timeline.length === 0 ? (
              <p className="text-sm text-muted">Brak kamieni milowych w tym okresie.</p>
            ) : (
              <MilestoneTimeline milestones={timeline} now={now} />
            )}
          </Card>
        </Section>
      </div>

      {staff && options && (
        <Section id="nowy" title="Nowy proces">
          <Card>
            <ProcessForm action={createProcessAction} options={toEntryFormOptions(options)} />
          </Card>
        </Section>
      )}
    </div>
  );
}
