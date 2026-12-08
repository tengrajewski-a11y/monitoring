import Link from "next/link";
import clsx from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";

type Params = Record<string, string | number | boolean | null | undefined>;

/** Buduje adres z parametrami (puste wartości pomijane). */
export function hrefWith(base: string, params: Params, hash?: string) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "" || v === false) continue;
    sp.set(k, v === true ? "1" : String(v));
  }
  const qs = sp.toString();
  return `${base}${qs ? `?${qs}` : ""}${hash ? `#${hash}` : ""}`;
}

/**
 * Stronicowanie (linki, bez JS): „Poprzednia · strona X z Y · Następna”.
 * `pageParam` — nazwa parametru strony (domyślnie `strona`).
 */
export function Pagination({
  base,
  params,
  page,
  pages,
  pageParam = "strona",
  hash,
  className,
}: {
  base: string;
  params: Params;
  page: number;
  pages: number;
  pageParam?: string;
  hash?: string;
  className?: string;
}) {
  if (pages <= 1) return null;
  const link = (p: number) => hrefWith(base, { ...params, [pageParam]: p > 1 ? p : undefined }, hash);
  const btn =
    "inline-flex h-9 items-center gap-1 rounded-md border border-border bg-surface px-3 text-sm font-medium text-secondary shadow-xs transition-colors hover:border-border-strong hover:text-foreground";
  const disabled = "pointer-events-none opacity-40";
  return (
    <nav aria-label="Stronicowanie" className={clsx("flex items-center justify-between gap-3", className)}>
      {page > 1 ? (
        <Link href={link(page - 1)} className={btn} rel="prev">
          <ChevronLeft size={16} aria-hidden="true" />
          Poprzednia
        </Link>
      ) : (
        <span className={clsx(btn, disabled)} aria-hidden="true">
          <ChevronLeft size={16} aria-hidden="true" />
          Poprzednia
        </span>
      )}
      <span className="tnum text-[0.8125rem] text-muted">
        Strona <span className="font-medium text-secondary">{page}</span> z {pages}
      </span>
      {page < pages ? (
        <Link href={link(page + 1)} className={btn} rel="next">
          Następna
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      ) : (
        <span className={clsx(btn, disabled)} aria-hidden="true">
          Następna
          <ChevronRight size={16} aria-hidden="true" />
        </span>
      )}
    </nav>
  );
}

/** Zakładki-linki sterowane parametrem URL (np. `?widok=kluby`) — dla stron serwerowych. */
export function ParamTabs({
  tabs,
  label,
  className,
}: {
  tabs: { href: string; label: string; active: boolean; count?: number }[];
  label: string;
  className?: string;
}) {
  return (
    <nav aria-label={label} className={clsx("relative -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0", className)}>
      <ul className="flex w-max min-w-full gap-1 border-b border-border">
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              aria-current={tab.active ? "page" : undefined}
              scroll={false}
              className={clsx(
                "relative inline-flex h-10 items-center gap-2 rounded-t-md px-3 text-sm font-medium transition-colors",
                tab.active ? "text-foreground" : "text-muted hover:text-foreground",
              )}
            >
              {tab.label}
              {typeof tab.count === "number" && (
                <span className="tnum rounded-full bg-sunken px-1.5 text-xs text-muted">{tab.count}</span>
              )}
              {tab.active && (
                <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent" aria-hidden="true" />
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
