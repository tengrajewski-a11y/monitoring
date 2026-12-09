import type { Metadata } from "next";
import { NotebookPen, Search, X } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDomains } from "@/lib/queries";
import { isStaffRole } from "@/lib/roles";
import {
  getJournalEntries,
  getJournalFormOptions,
  getJournalTags,
  parseJournalSearchParams,
  type JournalFilters,
} from "@/lib/journal/queries";
import { JOURNAL_TYPES, JOURNAL_TYPE_LABEL, JOURNAL_TYPE_SLUG } from "@/lib/journal/labels";
import { toEntryFormOptions } from "@/lib/journal/form-options";
import { pluralizePL } from "@/lib/labels";
import { EntryRow } from "@/components/journal/EntryCard";
import { JournalEntryForm } from "@/components/journal/JournalEntryForm";
import {
  Card,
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
import { createEntryAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Dziennik agencji" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const isoDay = (d: Date | undefined) => (d ? d.toISOString().slice(0, 10) : undefined);

function filterParams(f: JournalFilters) {
  return {
    typ: f.type ? JOURNAL_TYPE_SLUG[f.type] : undefined,
    dziedzina: f.domainSlug,
    klient: f.clientId,
    tag: f.tag,
    q: f.q,
    posel: f.mpId,
    interesariusz: f.stakeholderId,
    proces: f.processId,
    widocznosc: f.visibility,
    od: isoDay(f.from),
    do: isoDay(f.to),
  };
}

export default async function JournalPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const staff = isStaffRole(user.role);
  const sp = await searchParams;
  const filters = parseJournalSearchParams(sp);
  const [result, domains, tags, options] = await Promise.all([
    getJournalEntries(user, filters),
    getDomains(user),
    getJournalTags(user),
    getJournalFormOptions(user),
  ]);
  const params = filterParams(filters);
  const hasFilters = Object.entries(params).some(([k, v]) => k !== "typ" && v);

  // Prefill szybkiego wpisu z linków „Dodaj działanie” (interesariusz / proces / klient).
  const prefill = {
    stakeholderIds: filters.stakeholderId ? [filters.stakeholderId] : undefined,
    processIds: filters.processId ? [filters.processId] : undefined,
    clientIds: filters.clientId ? [filters.clientId] : undefined,
    mpIds: filters.mpId ? [filters.mpId] : undefined,
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Agencja"
        title="Dziennik agencji"
        description={
          staff
            ? "Bieżący strumień zespołu: notatki, spotkania z posłami i interesariuszami, wydarzenia, protesty, zdjęcia. Wklej wiadomość z komunikatora — resztę uzupełnisz później."
            : "Informacje, spotkania i wydarzenia udostępnione przez zespół agencji."
        }
      />

      {staff && options && (
        <Card id="nowy-wpis">
          <h2 className="mb-3 flex items-center gap-2 text-[0.9375rem] font-semibold text-foreground">
            <NotebookPen size={17} aria-hidden="true" />
            Nowy wpis
          </h2>
          <JournalEntryForm action={createEntryAction} options={toEntryFormOptions(options)} defaults={prefill} />
        </Card>
      )}

      <div className="relative -mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:overflow-visible sm:px-0 sm:pb-0">
        <nav aria-label="Rodzaj wpisu" className="flex w-max gap-2 sm:w-auto sm:flex-wrap">
          <FilterChip active={!filters.type} href={hrefWith("/dziennik", { ...params, typ: undefined })}>
            Wszystko
          </FilterChip>
          {JOURNAL_TYPES.map((t) => (
            <FilterChip
              key={t}
              active={filters.type === t}
              href={hrefWith("/dziennik", { ...params, typ: JOURNAL_TYPE_SLUG[t] })}
            >
              {JOURNAL_TYPE_LABEL[t]}
            </FilterChip>
          ))}
        </nav>
      </div>

      <form method="get" action="/dziennik" role="search" className="grid grid-cols-2 gap-2 lg:grid-cols-6">
        {params.typ && <input type="hidden" name="typ" value={params.typ} />}
        {filters.mpId && <input type="hidden" name="posel" value={filters.mpId} />}
        {filters.stakeholderId && <input type="hidden" name="interesariusz" value={filters.stakeholderId} />}
        {filters.processId && <input type="hidden" name="proces" value={filters.processId} />}
        <label className="relative col-span-2 lg:col-span-6">
          <span className="sr-only">Szukaj we wpisach</span>
          <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            name="q"
            defaultValue={filters.q ?? ""}
            placeholder="Szukaj w tytule, treści, miejscu, tagach…"
            className={`${controlClasses} h-11 pl-10 pr-3`}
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
        {staff && options && (
          <Select name="klient" defaultValue={filters.clientId ?? ""} aria-label="Klient" wrapperClassName="w-full min-w-0">
            <option value="">Wszyscy klienci</option>
            {options.clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
        <Select name="tag" defaultValue={filters.tag ?? ""} aria-label="Tag" wrapperClassName="w-full min-w-0">
          <option value="">Wszystkie tagi</option>
          {tags.map((t) => (
            <option key={t.tag} value={t.tag}>
              #{t.tag} ({t.count})
            </option>
          ))}
        </Select>
        {staff && (
          <Select name="widocznosc" defaultValue={filters.visibility ?? ""} aria-label="Widoczność" wrapperClassName="w-full min-w-0">
            <option value="">Każda widoczność</option>
            <option value="AGENCY">Tylko agencja</option>
            <option value="SHARED">Udostępnione</option>
          </Select>
        )}
        <label className="flex min-w-0 flex-col">
          <span className="sr-only">Od dnia</span>
          <input type="date" name="od" defaultValue={params.od ?? ""} aria-label="Od" className={`${controlClasses} h-10 px-3`} />
        </label>
        <label className="flex min-w-0 flex-col">
          <span className="sr-only">Do dnia</span>
          <input type="date" name="do" defaultValue={params.do ?? ""} aria-label="Do" className={`${controlClasses} h-10 px-3`} />
        </label>
        <div className="col-span-2 flex gap-2 lg:col-span-6">
          <button type="submit" className={buttonClasses({ variant: "primary" })}>
            Filtruj
          </button>
          {hasFilters && (
            <Link href={hrefWith("/dziennik", { typ: params.typ })} className={buttonClasses({ variant: "ghost" })}>
              <X size={15} aria-hidden="true" />
              Wyczyść filtry
            </Link>
          )}
        </div>
      </form>

      <Section
        title={`${result.total} ${pluralizePL(result.total, "wpis", "wpisy", "wpisów")}`}
        description={filters.page > 1 ? `Strona ${filters.page} z ${result.pages}` : undefined}
      >
        {result.entries.length === 0 ? (
          <EmptyState
            icon={<NotebookPen size={18} aria-hidden="true" />}
            title={hasFilters || filters.type ? "Brak wpisów dla tych filtrów" : "Dziennik jest pusty"}
            description={
              staff
                ? "Dodaj pierwszy wpis powyżej — np. notatkę ze spotkania albo zdjęcie z wydarzenia."
                : "Zespół agencji nie udostępnił jeszcze wpisów."
            }
          />
        ) : (
          <List>
            {result.entries.map((e) => (
              <EntryRow key={e.id} entry={e} showVisibility={staff} />
            ))}
          </List>
        )}
        <Pagination base="/dziennik" params={params} page={result.page} pages={result.pages} />
      </Section>
    </div>
  );
}
