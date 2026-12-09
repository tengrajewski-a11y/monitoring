"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type CSSProperties,
  type ReactNode,
} from "react";
import clsx from "clsx";
import { Check, ChevronDown, ListFilter, X } from "lucide-react";
import { setDomainFilter } from "@/app/actions/domain-filter";
import { DomainIcon } from "@/components/ui/DomainIcon";

/**
 * Globalny filtr branż — stan wspólny dla powłoki (pasek boczny, górny pasek
 * na telefonie) i chipów na stronach. Zapis: Server Action → ciasteczko →
 * odświeżenie widoku (dane filtrowane po stronie serwera). Optymistyczny stan
 * od razu pokazuje wybór.
 */

export type FilterDomain = { slug: string; name: string; color: string; icon: string | null };

type Ctx = {
  domains: FilterDomain[];
  selected: string[];
  pending: boolean;
  openSheet: () => void;
  toggle: (slug: string) => void;
  only: (slug: string) => void;
  clear: () => void;
};

const DomainFilterContext = createContext<Ctx | null>(null);

export function useDomainFilter() {
  return useContext(DomainFilterContext);
}

export function DomainFilterProvider({
  domains,
  selected,
  children,
}: {
  domains: FilterDomain[];
  selected: string[];
  children: ReactNode;
}) {
  const [optimistic, setOptimistic] = useOptimistic(selected);
  const [pending, startTransition] = useTransition();
  const sheetRef = useRef<HTMLDialogElement>(null);

  const commit = useCallback(
    (next: string[]) => {
      // Kolejność jak na liście dziedzin; wszystkie zaznaczone = brak filtra.
      const ordered = domains.map((d) => d.slug).filter((s) => next.includes(s));
      const normalized = ordered.length === domains.length ? [] : ordered;
      startTransition(async () => {
        setOptimistic(normalized);
        await setDomainFilter(normalized);
      });
    },
    [domains, setOptimistic],
  );

  const value: Ctx = {
    domains,
    selected: optimistic,
    pending,
    openSheet: () => sheetRef.current?.showModal(),
    toggle: (slug) => commit(optimistic.includes(slug) ? optimistic.filter((s) => s !== slug) : [...optimistic, slug]),
    only: (slug) => commit([slug]),
    clear: () => commit([]),
  };

  return (
    <DomainFilterContext.Provider value={value}>
      {children}
      {domains.length > 0 && <DomainFilterSheet dialogRef={sheetRef} />}
    </DomainFilterContext.Provider>
  );
}

function Dots({ domains, max = 4 }: { domains: FilterDomain[]; max?: number }) {
  return (
    <span className="flex -space-x-1" aria-hidden="true">
      {domains.slice(0, max).map((d) => (
        <span
          key={d.slug}
          className="dm-dot h-2.5 w-2.5 rounded-full ring-2 ring-[var(--shell-ring,var(--surface))]"
          style={{ "--d": d.color } as CSSProperties}
        />
      ))}
    </span>
  );
}

export function filterSummary(domains: FilterDomain[], selected: string[]) {
  if (selected.length === 0) return "Wszystkie branże";
  if (selected.length === 1) return domains.find((d) => d.slug === selected[0])?.name ?? "1 branża";
  const n = selected.length;
  return `${n} ${n < 5 ? "branże" : "branż"}`;
}

/** Lista wyboru (pola wyboru) — w menu na desktopie i w arkuszu na telefonie. */
export function DomainFilterList({ onDone }: { onDone?: () => void }) {
  const ctx = useDomainFilter();
  if (!ctx) return null;
  const { domains, selected, toggle, only, clear, pending } = ctx;
  return (
    <div aria-busy={pending}>
      <button
        type="button"
        onClick={clear}
        aria-pressed={selected.length === 0}
        className={clsx(
          "flex min-h-10 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm font-medium transition-colors",
          selected.length === 0 ? "bg-accent-soft text-accent-text" : "text-secondary hover:bg-sunken hover:text-foreground",
        )}
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-[6px] border border-border bg-surface text-muted">
          <ListFilter size={14} aria-hidden="true" />
        </span>
        <span className="flex-1">Wszystkie branże</span>
        {selected.length === 0 && <Check size={16} aria-hidden="true" />}
      </button>
      <ul className="mt-1 flex flex-col gap-0.5" aria-label="Branże">
        {domains.map((d) => {
          const on = selected.includes(d.slug);
          return (
            <li key={d.slug} className="group/row flex items-center gap-1">
              <label
                className={clsx(
                  "flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-text",
                  on ? "bg-sunken font-medium text-foreground" : "text-secondary hover:bg-sunken hover:text-foreground",
                )}
              >
                <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(d.slug)} />
                <DomainIcon icon={d.icon} slug={d.slug} color={d.color} size="sm" />
                <span className="min-w-0 flex-1 leading-tight">{d.name}</span>
                <span
                  aria-hidden="true"
                  className={clsx(
                    "flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors",
                    on ? "border-accent bg-accent text-accent-contrast" : "border-border-strong bg-surface",
                  )}
                >
                  {on && <Check size={12} strokeWidth={3} />}
                </span>
              </label>
              <button
                type="button"
                onClick={() => {
                  only(d.slug);
                  onDone?.();
                }}
                className="hidden h-8 shrink-0 rounded-md px-2 text-xs font-medium text-muted hover:bg-sunken hover:text-foreground sm:inline-flex sm:items-center sm:opacity-0 sm:group-hover/row:opacity-100 sm:focus-visible:opacity-100"
                aria-label={`Tylko ${d.name}`}
              >
                tylko
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 border-t border-border px-2.5 pt-2 text-xs leading-relaxed text-muted">
        Filtr działa w całej aplikacji: przegląd, monitoring, alerty, media, komisje i wyszukiwarka.
      </p>
    </div>
  );
}

/** Przycisk filtra w pasku bocznym (desktop) z menu rozwijanym. */
export function DomainFilterButton({ className }: { className?: string }) {
  const ctx = useDomainFilter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!ctx || ctx.domains.length === 0) return null;
  const active = ctx.selected.length > 0;
  const selectedDomains = ctx.domains.filter((d) => ctx.selected.includes(d.slug));

  return (
    <div ref={ref} className={clsx("relative", className)}>
      <div
        className={clsx(
          "flex h-10 items-stretch overflow-hidden rounded-md border transition-colors",
          active ? "border-accent/40 bg-accent-soft" : "border-border bg-surface hover:border-border-strong",
        )}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2 px-2.5 text-left text-sm focus-visible:outline-offset-[-2px]"
        >
          <ListFilter size={16} aria-hidden="true" className={active ? "text-accent-text" : "text-muted"} />
          <span className="min-w-0 flex-1">
            <span className="block text-[0.625rem] font-semibold uppercase leading-none tracking-[0.08em] text-muted">
              Branże
            </span>
            <span
              className={clsx(
                "mt-0.5 block truncate text-[0.8125rem] font-medium leading-tight",
                active ? "text-accent-text" : "text-foreground",
              )}
            >
              {filterSummary(ctx.domains, ctx.selected)}
            </span>
          </span>
          {active && <Dots domains={selectedDomains} />}
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-muted" />
        </button>
        {active && (
          <button
            type="button"
            onClick={ctx.clear}
            aria-label="Wyczyść filtr branż"
            title="Wyczyść filtr branż"
            className="flex w-8 shrink-0 items-center justify-center border-l border-accent/25 text-accent-text hover:bg-accent/10 focus-visible:outline-offset-[-2px]"
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>
      {open && (
        <div
          id={menuId}
          role="group"
          aria-label="Filtr branż"
          className="absolute left-0 top-full z-50 mt-1.5 w-[300px] animate-fade-in rounded-lg border border-border bg-raised p-2 shadow-lg"
        >
          <DomainFilterList onDone={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

/** Przycisk filtra w górnym pasku (telefon/tablet) — otwiera arkusz z listą. */
export function DomainFilterMobileButton() {
  const ctx = useDomainFilter();
  if (!ctx || ctx.domains.length === 0) return null;
  const n = ctx.selected.length;
  return (
    <button
      type="button"
      onClick={ctx.openSheet}
      aria-haspopup="dialog"
      aria-label={n ? `Filtr branż: ${filterSummary(ctx.domains, ctx.selected)}` : "Filtr branż"}
      className={clsx(
        "relative inline-flex h-10 items-center gap-1.5 rounded-md px-2.5 text-[0.8125rem] font-medium",
        n ? "bg-accent-soft text-accent-text" : "text-secondary hover:bg-sunken hover:text-foreground",
      )}
    >
      <ListFilter size={18} aria-hidden="true" />
      <span className="hidden min-[400px]:inline">Branże</span>
      {n > 0 && (
        <span className="tnum inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[0.6875rem] font-semibold text-accent-contrast">
          {n}
        </span>
      )}
    </button>
  );
}

/** Arkusz z listą branż (telefon) — renderowany przy dostawcy, poza powłoką. */
function DomainFilterSheet({ dialogRef }: { dialogRef: React.RefObject<HTMLDialogElement | null> }) {
  const close = () => dialogRef.current?.close();
  return (
    <dialog
      ref={dialogRef}
      aria-label="Filtr branż"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="m-0 mt-auto max-h-[88dvh] w-full max-w-none overflow-y-auto rounded-t-xl border border-border bg-raised p-0 text-foreground shadow-lg backdrop:bg-[#0c111b]/45 backdrop:backdrop-blur-[2px] open:animate-sheet-in sm:mx-auto sm:mb-4 sm:max-w-lg sm:rounded-xl"
    >
      <div className="pb-safe px-4 pt-2">
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-border-strong" aria-hidden="true" />
        <div className="flex items-center justify-between gap-3 py-2">
          <div>
            <p className="text-base font-semibold">Branże</p>
            <p className="text-xs text-muted">Zawęża wszystkie widoki do wybranych branż.</p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Zamknij"
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-sunken hover:text-foreground"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <DomainFilterList onDone={close} />
        <button
          type="button"
          onClick={close}
          className="mb-4 mt-3 flex h-11 w-full items-center justify-center rounded-md bg-accent text-sm font-medium text-accent-contrast"
        >
          Gotowe
        </button>
      </div>
    </dialog>
  );
}

/**
 * Chipy filtra branż na stronie (pulpit, monitoring, alerty) — wielokrotny
 * wybór, „Wszystkie” czyści. Opcjonalne liczniki pozycji.
 */
export function DomainFilterChips({
  counts,
  label = "Branże",
  className,
}: {
  counts?: Record<string, number>;
  label?: string;
  className?: string;
}) {
  const ctx = useDomainFilter();
  if (!ctx || ctx.domains.length === 0) return null;
  const { domains, selected, toggle, clear, pending } = ctx;
  const nf = new Intl.NumberFormat("pl-PL");
  return (
    <div className={clsx("relative -mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:overflow-visible sm:px-0 sm:pb-0", className)}>
      <div role="group" aria-label={label} aria-busy={pending} className="flex w-max items-center gap-2 sm:w-auto sm:flex-wrap">
        <button
          type="button"
          onClick={clear}
          aria-pressed={selected.length === 0}
          className={clsx(
            "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[0.8125rem] font-medium transition-colors",
            selected.length === 0
              ? "border-accent bg-accent text-accent-contrast"
              : "border-border bg-surface text-secondary hover:border-border-strong hover:text-foreground",
          )}
        >
          <ListFilter size={14} aria-hidden="true" />
          Wszystkie branże
        </button>
        {domains.map((d) => {
          const on = selected.includes(d.slug);
          return (
            <button
              key={d.slug}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(d.slug)}
              style={{ "--d": d.color } as CSSProperties}
              className={clsx(
                "inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border pl-1.5 pr-3 text-[0.8125rem] font-medium transition-colors",
                on
                  ? "dm-chip border-[var(--d)] text-foreground ring-1 ring-[var(--d)]"
                  : "border-border bg-surface text-secondary hover:border-border-strong hover:text-foreground",
              )}
            >
              <DomainIcon icon={d.icon} slug={d.slug} color={d.color} size="sm" className="rounded-full" />
              {d.name}
              {counts && typeof counts[d.slug] === "number" && (
                <span className="tnum text-xs font-normal text-muted">{nf.format(counts[d.slug])}</span>
              )}
              {on && <Check size={14} aria-hidden="true" className="-mr-0.5" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
