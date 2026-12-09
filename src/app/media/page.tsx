import Link from "next/link";
import type { Metadata } from "next";
import { ArrowUpRight, Newspaper, Search, X } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getDomainFilter } from "@/lib/domain-filter.server";
import { DomainScopeNote } from "@/components/shell/DomainScopeNote";
import {
  getMediaIngestionStatus,
  getMediaItems,
  getMediaPhraseOptions,
  getMediaPlatforms,
  MEDIA_REGION_PARAM,
  parseMediaSearchParams,
  type MediaFilters,
  type MediaRegion,
} from "@/lib/media/queries";
import { SOURCE_LABEL, formatMetrics, platformGroup, platformLabel, pluralizePL } from "@/lib/labels";
import { channelForSource } from "@/lib/channels";
import { isStaffRole } from "@/lib/roles";
import {
  Badge,
  ChannelIcon,
  DomainChip,
  EmptyState,
  FilterChip,
  PageHeader,
  Pagination,
  Section,
  Select,
  Table,
  Td,
  Th,
  Tr,
  buttonClasses,
  controlClasses,
  type Tone,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Media" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function isoDay(d: Date | undefined): string {
  return d ? d.toISOString().slice(0, 10) : "";
}

/** Parametry URL odpowiadające filtrom (do linków stronicowania i chipów typu). */
function filterParams(filters: MediaFilters, override: Partial<Record<string, string | undefined>> = {}) {
  return {
    typ: filters.source,
    region: MEDIA_REGION_PARAM[filters.region ?? "pl"],
    platforma: filters.platform,
    dziedzina: filters.domainSlug,
    q: filters.q,
    fraza: filters.phrase,
    od: filters.from ? isoDay(filters.from) : undefined,
    do: filters.to ? isoDay(filters.to) : undefined,
    ...override,
  };
}

function typeHref(filters: MediaFilters, typ: string | undefined) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(filterParams(filters, { typ, platforma: undefined }))) if (v) sp.set(k, v);
  const qs = sp.toString();
  return qs ? `/media?${qs}` : "/media";
}

function regionHref(filters: MediaFilters, region: MediaRegion) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(filterParams(filters, { region: MEDIA_REGION_PARAM[region] }))) if (v) sp.set(k, v);
  const qs = sp.toString();
  return qs ? `/media?${qs}` : "/media";
}

const REGION_CHIPS: { region: MediaRegion; label: string }[] = [
  { region: "pl", label: "Polska" },
  { region: "eu", label: "UE" },
  { region: "all", label: "Wszystkie" },
];

const dateTimeFmt = new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw" });

function formatDate(d: Date | null): string {
  return d ? dateTimeFmt.format(d) : "brak daty";
}

const STATUS_TONE: Record<string, Tone> = { success: "success", fallback: "warning", error: "danger", skipped: "neutral" };

/** Kanał (ikona) dla platformy: x / facebook / youtube… → social; reszta → Media. */
function platformChannel(source: string, platform: string | null) {
  const ch = channelForSource(platformGroup(platform));
  return ch ? ch.id : source === "SOCIAL" ? "SOCIAL" : "MEDIA";
}

export default async function MediaPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  // Parametry z URL są niezaufane — niepoprawne wartości są pomijane.
  const filters = parseMediaSearchParams(await searchParams);
  // Dziedzina z URL ma pierwszeństwo przed globalnym filtrem branż (ciasteczko).
  const df = await getDomainFilter(user, filters.domainSlug);
  const domains = df.domains;
  const [platforms, phrases, result, status] = await Promise.all([
    getMediaPlatforms(user),
    getMediaPhraseOptions(user),
    getMediaItems(user, { ...filters, ...df.query }),
    getMediaIngestionStatus(user),
  ]);
  const clearDomainHref = (() => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filterParams(filters, { dziedzina: undefined }))) if (v) q.set(k, v);
    return q.size ? `/media?${q}` : "/media";
  })();
  const hasFilters = Boolean(filters.q || filters.platform || filters.domainSlug || filters.phrase || filters.from || filters.to);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Media"
        title={filters.source === "SOCIAL" ? "Social media" : "Media i social media"}
        description="Artykuły z polskich mediów (RSS, mapy news-sitemap, Google News, gov.pl) — domyślnie region Polska; media unijne w regionie UE — oraz wpisy z nasłuchu social media, przypisane do dziedzin i obserwowanych fraz."
      />

      <div className="relative -mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:overflow-visible sm:px-0 sm:pb-0">
        <nav aria-label="Typ" className="flex w-max gap-2">
          <FilterChip active={!filters.source} href={typeHref(filters, undefined)}>
            Wszystko
          </FilterChip>
          <FilterChip active={filters.source === "MEDIA"} href={typeHref(filters, "MEDIA")}>
            {SOURCE_LABEL.MEDIA}
          </FilterChip>
          <FilterChip active={filters.source === "SOCIAL"} href={typeHref(filters, "SOCIAL")}>
            {SOURCE_LABEL.SOCIAL}
          </FilterChip>
        </nav>
        <nav aria-label="Region" className="mt-2 flex w-max items-center gap-2">
          <span className="text-xs font-medium text-muted">Region:</span>
          {REGION_CHIPS.map((c) => (
            <FilterChip key={c.region} active={(filters.region ?? "pl") === c.region} href={regionHref(filters, c.region)}>
              {c.label}
            </FilterChip>
          ))}
        </nav>
      </div>

      <DomainScopeNote urlDomain={df.urlDomain} clearUrlHref={clearDomainHref} />

      <form method="get" action="/media" role="search" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {filters.source && <input type="hidden" name="typ" value={filters.source} />}
        {MEDIA_REGION_PARAM[filters.region ?? "pl"] && (
          <input type="hidden" name="region" value={MEDIA_REGION_PARAM[filters.region ?? "pl"]} />
        )}
        <label className="relative col-span-2 lg:col-span-4">
          <span className="sr-only">Szukaj w tytule, treści, autorze</span>
          <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            name="q"
            defaultValue={filters.q ?? ""}
            placeholder="Szukaj w tytule, treści, autorze…"
            className={`${controlClasses} h-11 pl-10 pr-3`}
          />
        </label>
        <Select name="platforma" defaultValue={filters.platform ?? ""} aria-label="Platforma" wrapperClassName="w-full min-w-0">
          <option value="">Wszystkie platformy</option>
          {platforms.map((p) => (
            <option key={p.platform} value={p.platform}>
              {platformLabel(p.platform)} ({p.count})
            </option>
          ))}
        </Select>
        <Select name="dziedzina" defaultValue={filters.domainSlug ?? ""} aria-label="Dziedzina" wrapperClassName="w-full min-w-0">
          <option value="">
            {df.selected.length ? `Wg filtra branż (${df.selected.length})` : "Wszystkie dziedziny"}
          </option>
          {domains.map((d) => (
            <option key={d.slug} value={d.slug}>
              {d.name}
            </option>
          ))}
        </Select>
        <Select name="fraza" defaultValue={filters.phrase ?? ""} aria-label="Fraza obserwowana" wrapperClassName="w-full min-w-0">
          <option value="">Wszystkie frazy</option>
          {phrases.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </Select>
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <label className="min-w-0">
            <span className="sr-only">Od</span>
            <input type="date" name="od" aria-label="Od" defaultValue={isoDay(filters.from)} className={`${controlClasses} h-10 min-w-0 px-2`} />
          </label>
          <label className="min-w-0">
            <span className="sr-only">Do</span>
            <input type="date" name="do" aria-label="Do" defaultValue={isoDay(filters.to)} className={`${controlClasses} h-10 min-w-0 px-2`} />
          </label>
        </div>
        <div className="col-span-2 flex gap-2 lg:col-span-4">
          <button type="submit" className={buttonClasses({ variant: "primary" })}>
            Filtruj
          </button>
          {hasFilters && (
            <Link href={typeHref({ source: filters.source, region: filters.region } as MediaFilters, filters.source)} className={buttonClasses({ variant: "ghost" })}>
              <X size={15} aria-hidden="true" />
              Wyczyść
            </Link>
          )}
        </div>
      </form>

      <p className="text-[0.8125rem] text-muted" aria-live="polite">
        <span className="tnum font-medium text-secondary">{result.total.toLocaleString("pl-PL")}</span>{" "}
        {pluralizePL(result.total, "wzmianka", "wzmianki", "wzmianek")}
        {result.pages > 1 && ` · strona ${result.page} z ${result.pages}`}
      </p>

      {result.items.length === 0 ? (
        <EmptyState
          icon={<Newspaper size={18} aria-hidden="true" />}
          title="Brak wzmianek spełniających kryteria"
          description="Zmień filtry lub dodaj obserwowane frazy w panelu admina."
        />
      ) : (
        <ul className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
          {result.items.map((item) => {
            const metrics = formatMetrics(item.metrics);
            return (
              <li key={item.id} className="flex gap-3 border-b border-border px-4 py-4 last:border-0 sm:px-5">
                <ChannelIcon channel={platformChannel(item.source, item.platform)} size="md" className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                    <span className="font-medium text-secondary">{platformLabel(item.platform)}</span>
                    {item.institution && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="min-w-0 truncate">{item.institution}</span>
                      </>
                    )}
                    {item.author && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="min-w-0 truncate">{item.author}</span>
                      </>
                    )}
                    <time className="tnum ml-auto whitespace-nowrap">{formatDate(item.publishedAt)}</time>
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="mt-1 block break-words rounded-sm text-[0.9375rem] font-medium leading-snug text-foreground hover:underline hover:decoration-border-strong hover:underline-offset-2"
                  >
                    {item.title}
                    <ArrowUpRight size={13} aria-hidden="true" className="ml-1 inline align-baseline text-muted" />
                    <span className="sr-only">(otwiera się w nowej karcie)</span>
                  </a>
                  {item.summary && item.summary !== item.title && (
                    <p className="mt-1 line-clamp-3 whitespace-pre-line break-words text-sm leading-relaxed text-secondary">
                      {item.summary}
                    </p>
                  )}
                  {(item.domains.length > 0 || item.matchedPhrases.length > 0 || metrics) && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {item.domains.map((d) => (
                        <DomainChip key={d.domain.slug} name={d.domain.name} color={d.domain.color} size="xs" />
                      ))}
                      {item.matchedPhrases.map((p) => (
                        <Badge key={p} tone="accent" className="h-5 max-w-full truncate px-2 text-[0.6875rem]">
                          „{p}”
                        </Badge>
                      ))}
                      {metrics && <span className="text-xs text-muted">{metrics}</span>}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Pagination base="/media" params={filterParams(filters)} page={result.page} pages={result.pages} />

      {isStaffRole(user.role) && status.length > 0 && (
        <Section title="Stan źródeł" description="Ostatni import każdego konektora">
          <Table>
            <thead>
              <tr>
                <Th>Konektor</Th>
                <Th>Status</Th>
                <Th className="text-right">Wzmianki</Th>
                <Th className="text-right">Nowe</Th>
                <Th>Kiedy</Th>
                <Th>Uwagi</Th>
              </tr>
            </thead>
            <tbody>
              {status.map((log) => (
                <Tr key={log.id} className="align-top">
                  <Td className="whitespace-nowrap font-medium text-foreground">
                    <span className="inline-flex items-center gap-2">
                      <ChannelIcon channel={platformChannel("MEDIA", log.platform)} size="xs" />
                      {platformLabel(log.platform)}
                    </span>
                  </Td>
                  <Td>
                    <Badge tone={STATUS_TONE[log.status] ?? "neutral"} dot>
                      {log.status}
                    </Badge>
                  </Td>
                  <Td className="tnum text-right">{log.itemsFound}</Td>
                  <Td className="tnum text-right">{log.itemsNew}</Td>
                  <Td className="tnum whitespace-nowrap text-xs text-muted">{formatDate(log.startedAt)}</Td>
                  <Td className="min-w-[220px] max-w-md break-words text-xs text-muted">{log.errorMessage ?? ""}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Section>
      )}
    </div>
  );
}
