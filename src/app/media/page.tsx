import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDomains } from "@/lib/queries";
import {
  getMediaIngestionStatus,
  getMediaItems,
  getMediaPhraseOptions,
  getMediaPlatforms,
  parseMediaSearchParams,
  type MediaFilters,
} from "@/lib/media/queries";
import { SOURCE_LABEL, formatMetrics, platformLabel, pluralizePL } from "@/lib/labels";
import { SourceBadge } from "@/components/badges";
import { isStaffRole } from "@/lib/roles";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const inputClass =
  "rounded-md border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-foreground";

function isoDay(d: Date | undefined): string {
  return d ? d.toISOString().slice(0, 10) : "";
}

/** Link do strony wyników z zachowaniem filtrów. */
function pageHref(filters: MediaFilters, page: number): string {
  const p = new URLSearchParams();
  if (filters.source) p.set("typ", filters.source);
  if (filters.platform) p.set("platforma", filters.platform);
  if (filters.domainSlug) p.set("dziedzina", filters.domainSlug);
  if (filters.q) p.set("q", filters.q);
  if (filters.phrase) p.set("fraza", filters.phrase);
  if (filters.from) p.set("od", isoDay(filters.from));
  if (filters.to) p.set("do", isoDay(filters.to));
  if (page > 1) p.set("strona", String(page));
  const qs = p.toString();
  return qs ? `/media?${qs}` : "/media";
}

function formatDate(d: Date | null): string {
  return d
    ? d.toLocaleString("pl-PL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw" })
    : "brak daty";
}

export default async function MediaPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  // Parametry z URL są niezaufane — niepoprawne wartości są pomijane.
  const filters = parseMediaSearchParams(await searchParams);
  const [domains, platforms, phrases, result, status] = await Promise.all([
    getDomains(user),
    getMediaPlatforms(user),
    getMediaPhraseOptions(user),
    getMediaItems(user, filters),
    getMediaIngestionStatus(user),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted">Monitoring mediów</p>
        <h1 className="mt-2 font-brand text-2xl text-foreground sm:text-3xl">Media i social media</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Artykuły z polskich i europejskich mediów (RSS, Google News, gov.pl) oraz wpisy w mediach
          społecznościowych, przypisane do dziedzin i obserwowanych fraz.
        </p>
      </div>

      <form method="get" action="/media" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <input
          name="q"
          defaultValue={filters.q ?? ""}
          placeholder="Szukaj w tytule, treści, autorze…"
          className={`${inputClass} sm:col-span-2`}
        />
        <select name="typ" defaultValue={filters.source ?? ""} className={inputClass} aria-label="Typ">
          <option value="">Media i social media</option>
          <option value="MEDIA">{SOURCE_LABEL.MEDIA}</option>
          <option value="SOCIAL">{SOURCE_LABEL.SOCIAL}</option>
        </select>
        <select name="platforma" defaultValue={filters.platform ?? ""} className={inputClass} aria-label="Platforma">
          <option value="">Wszystkie platformy</option>
          {platforms.map((p) => (
            <option key={p.platform} value={p.platform}>
              {platformLabel(p.platform)} ({p.count})
            </option>
          ))}
        </select>
        <select name="dziedzina" defaultValue={filters.domainSlug ?? ""} className={inputClass} aria-label="Dziedzina">
          <option value="">Wszystkie dziedziny</option>
          {domains.map((d) => (
            <option key={d.slug} value={d.slug}>
              {d.name}
            </option>
          ))}
        </select>
        <select name="fraza" defaultValue={filters.phrase ?? ""} className={inputClass} aria-label="Fraza obserwowana">
          <option value="">Wszystkie frazy</option>
          {phrases.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-xs text-muted">
          Od
          <input type="date" name="od" defaultValue={isoDay(filters.from)} className={`${inputClass} flex-1`} />
        </label>
        <label className="flex items-center gap-2 text-xs text-muted">
          Do
          <input type="date" name="do" defaultValue={isoDay(filters.to)} className={`${inputClass} flex-1`} />
        </label>
        <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
          <button type="submit" className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background">
            Filtruj
          </button>
          <Link href="/media" className="rounded-md border border-border px-4 py-2 text-sm text-muted hover:text-foreground">
            Wyczyść
          </Link>
        </div>
      </form>

      <p className="text-sm text-muted">
        {result.total.toLocaleString("pl-PL")} {pluralizePL(result.total, "wzmianka", "wzmianki", "wzmianek")}
        {result.pages > 1 && ` · strona ${result.page} z ${result.pages}`}
      </p>

      <ul className="flex flex-col gap-3">
        {result.items.map((item) => {
          const metrics = formatMetrics(item.metrics);
          return (
            <li key={item.id} className="rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <SourceBadge source={item.source} />
                <span className="font-medium text-foreground">{platformLabel(item.platform)}</span>
                {item.institution && <span>· {item.institution}</span>}
                {item.author && <span>· {item.author}</span>}
                <span>· {formatDate(item.publishedAt)}</span>
              </div>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="mt-2 block text-base font-medium text-foreground hover:underline"
              >
                {item.title}
              </a>
              {item.summary && item.summary !== item.title && (
                <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-muted">{item.summary}</p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                {item.domains.map((d) => (
                  <span
                    key={d.domain.slug}
                    className="rounded-full border px-2 py-0.5"
                    style={{ borderColor: d.domain.color, color: d.domain.color }}
                  >
                    {d.domain.name}
                  </span>
                ))}
                {item.matchedPhrases.map((p) => (
                  <span key={p} className="rounded-full bg-foreground/10 px-2 py-0.5 text-foreground">
                    „{p}”
                  </span>
                ))}
                {metrics && <span className="text-muted">{metrics}</span>}
              </div>
            </li>
          );
        })}
        {result.items.length === 0 && (
          <li className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted">
            Brak wzmianek spełniających wybrane kryteria.
          </li>
        )}
      </ul>

      {result.pages > 1 && (
        <nav className="flex items-center justify-between text-sm" aria-label="Paginacja">
          {result.page > 1 ? (
            <Link href={pageHref(filters, result.page - 1)} className="text-muted hover:text-foreground">
              ← Nowsze
            </Link>
          ) : (
            <span />
          )}
          {result.page < result.pages && (
            <Link href={pageHref(filters, result.page + 1)} className="text-muted hover:text-foreground">
              Starsze →
            </Link>
          )}
        </nav>
      )}

      {isStaffRole(user.role) && status.length > 0 && (
        <details className="rounded-lg border border-border bg-surface p-4 text-sm">
          <summary className="cursor-pointer font-medium text-foreground">Stan źródeł (ostatni import)</summary>
          <table className="mt-3 w-full text-left text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-1 pr-3">Konektor</th>
                <th className="py-1 pr-3">Status</th>
                <th className="py-1 pr-3">Wzmianki</th>
                <th className="py-1 pr-3">Nowe</th>
                <th className="py-1 pr-3">Kiedy</th>
                <th className="py-1">Uwagi</th>
              </tr>
            </thead>
            <tbody>
              {status.map((log) => (
                <tr key={log.id} className="border-t border-border align-top">
                  <td className="py-1 pr-3">{platformLabel(log.platform)}</td>
                  <td className="py-1 pr-3">{log.status}</td>
                  <td className="py-1 pr-3">{log.itemsFound}</td>
                  <td className="py-1 pr-3">{log.itemsNew}</td>
                  <td className="py-1 pr-3">{formatDate(log.startedAt)}</td>
                  <td className="py-1 text-muted">{log.errorMessage ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}
