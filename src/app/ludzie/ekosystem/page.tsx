import Link from "next/link";
import type { Metadata } from "next";
import { Network, Search, X } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getDomains } from "@/lib/queries";
import { isStaffRole } from "@/lib/roles";
import { getJournalFormOptions, getStakeholders, parseStakeholderSearchParams } from "@/lib/journal/queries";
import { STAKEHOLDER_TYPES, STAKEHOLDER_TYPE_LABEL, VISIBILITY_LABEL } from "@/lib/journal/labels";
import { toEntryFormOptions } from "@/lib/journal/form-options";
import { pluralizePL } from "@/lib/labels";
import { StakeholderForm } from "@/components/journal/StakeholderForm";
import {
  Badge,
  Card,
  DomainChip,
  EmptyState,
  FilterChip,
  List,
  PageHeader,
  Pagination,
  Section,
  Select,
  buttonClasses,
  controlClasses,
  hrefWith,
} from "@/components/ui";
import { createStakeholderAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Ekosystem interesariuszy" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function EcosystemPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const staff = isStaffRole(user.role);
  const filters = parseStakeholderSearchParams(await searchParams);
  const [result, domains, options] = await Promise.all([
    getStakeholders(user, filters),
    getDomains(user),
    getJournalFormOptions(user),
  ]);
  const params = {
    typ: filters.type,
    dziedzina: filters.domainSlug,
    klient: filters.clientId,
    q: filters.q,
    nieaktywni: filters.showInactive ? "1" : undefined,
  };
  const hasFilters = Boolean(filters.q || filters.domainSlug || filters.clientId || filters.showInactive);
  const totalAll = Object.values(result.typeCounts).reduce((a, b) => a + (b ?? 0), 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: "/ludzie", label: "Posłowie, kluby i komisje" }}
        eyebrow="Ludzie"
        title="Ekosystem spoza Sejmu"
        description="Politycy spoza Sejmu, partie, organizacje, firmy, urzędy, ruchy protestujące, eksperci i media — z ich działaniami zapisanymi w dzienniku agencji."
      />

      <div className="relative -mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:overflow-visible sm:px-0 sm:pb-0">
        <nav aria-label="Typ interesariusza" className="flex w-max gap-2 sm:w-auto sm:flex-wrap">
          <FilterChip active={!filters.type} href={hrefWith("/ludzie/ekosystem", { ...params, typ: undefined })} count={totalAll}>
            Wszyscy
          </FilterChip>
          {STAKEHOLDER_TYPES.map((t) => (
            <FilterChip
              key={t}
              active={filters.type === t}
              href={hrefWith("/ludzie/ekosystem", { ...params, typ: t })}
              count={result.typeCounts[t] ?? 0}
            >
              {STAKEHOLDER_TYPE_LABEL[t]}
            </FilterChip>
          ))}
        </nav>
      </div>

      <form method="get" action="/ludzie/ekosystem" role="search" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {filters.type && <input type="hidden" name="typ" value={filters.type} />}
        <label className="relative col-span-2">
          <span className="sr-only">Szukaj</span>
          <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            name="q"
            defaultValue={filters.q ?? ""}
            placeholder="Nazwa, organizacja, funkcja…"
            className={`${controlClasses} h-10 pl-10 pr-3`}
          />
        </label>
        <Select name="dziedzina" defaultValue={filters.domainSlug ?? ""} aria-label="Dziedzina" wrapperClassName="w-full min-w-0">
          <option value="">Wszystkie dziedziny</option>
          {domains.map((d) => (
            <option key={d.slug} value={d.slug}>
              {d.name}
            </option>
          ))}
        </Select>
        {staff && options ? (
          <Select name="klient" defaultValue={filters.clientId ?? ""} aria-label="Klient" wrapperClassName="w-full min-w-0">
            <option value="">Wszyscy klienci</option>
            {options.clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        ) : (
          <span />
        )}
        <div className="col-span-2 flex flex-wrap items-center gap-2 lg:col-span-4">
          <button type="submit" className={buttonClasses({ variant: "primary" })}>
            Filtruj
          </button>
          {staff && (
            <label className="inline-flex items-center gap-2 text-sm text-secondary">
              <input type="checkbox" name="nieaktywni" value="1" defaultChecked={filters.showInactive} />
              Pokaż archiwalnych
            </label>
          )}
          {hasFilters && (
            <Link href={hrefWith("/ludzie/ekosystem", { typ: filters.type })} className={buttonClasses({ variant: "ghost" })}>
              <X size={15} aria-hidden="true" />
              Wyczyść
            </Link>
          )}
        </div>
      </form>

      <Section title={`${result.total} ${pluralizePL(result.total, "interesariusz", "interesariuszy", "interesariuszy")}`}>
        {result.stakeholders.length === 0 ? (
          <EmptyState
            icon={<Network size={18} aria-hidden="true" />}
            title="Brak interesariuszy"
            description={staff ? "Dodaj pierwszego interesariusza poniżej." : "Zespół agencji nie udostępnił jeszcze interesariuszy."}
          />
        ) : (
          <List>
            {result.stakeholders.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/ludzie/ekosystem/${s.id}`}
                  className="group flex flex-col gap-1 px-4 py-3 transition-colors hover:bg-sunken/70 sm:px-5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground group-hover:underline">{s.name}</span>
                    <Badge>{STAKEHOLDER_TYPE_LABEL[s.type]}</Badge>
                    {!s.active && <Badge tone="warning">Archiwalny</Badge>}
                    {staff && s.visibility === "SHARED" && <Badge tone="accent">{VISIBILITY_LABEL.SHARED}</Badge>}
                  </div>
                  {(s.role || s.organization || s.mp) && (
                    <p className="text-[0.8125rem] text-muted">
                      {[s.role, s.organization, s.mp ? `poseł ${s.mp.firstLastName}` : null].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {s.domains.map((d) => (
                      <DomainChip key={d.id} name={d.name} color={d.color} size="xs" />
                    ))}
                    <span className="text-xs text-muted">
                      {s._count.entries} {pluralizePL(s._count.entries, "działanie", "działania", "działań")}
                    </span>
                    {s.clients &&
                      s.clients.map((c) => (
                        <Badge key={c.id} className="h-5 text-[0.6875rem]">
                          {c.name}
                        </Badge>
                      ))}
                  </div>
                </Link>
              </li>
            ))}
          </List>
        )}
        <Pagination base="/ludzie/ekosystem" params={params} page={result.page} pages={result.pages} />
      </Section>

      {staff && options && (
        <Section id="nowy" title="Nowy interesariusz">
          <Card>
            <StakeholderForm action={createStakeholderAction} options={toEntryFormOptions(options)} />
          </Card>
        </Section>
      )}
    </div>
  );
}
