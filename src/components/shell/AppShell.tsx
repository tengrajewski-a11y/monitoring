"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { ArrowRight, ChevronsUpDown, CornerDownLeft, LogOut, Menu, Search, X } from "lucide-react";
import { logout } from "@/app/login/actions";
import type { UserRole } from "@/generated/prisma/enums";
import {
  ROLE_LABEL,
  SEARCH_HREF,
  isActivePath,
  isPendingRoute,
  navForRole,
  type NavGroup,
  type NavItem,
} from "@/lib/nav";
import { BrandMark, TrinityEndorsement, Wordmark } from "@/components/brand/Brand";
import { ThemeSwitcher } from "./theme";
import {
  DomainFilterButton,
  DomainFilterMobileButton,
  DomainFilterProvider,
  type FilterDomain,
} from "./DomainFilter";

export type ShellUser = { name: string | null; email: string; role: UserRole };

function initials(user: ShellUser) {
  const src = (user.name || user.email).trim();
  const parts = src.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

function useIsMac() {
  const [mac, setMac] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- platforma znana dopiero w przeglądarce
    setMac(/Mac|iPhone|iPad/.test(navigator.platform));
  }, []);
  return mac;
}

export function AppShell({
  user,
  domainFilter,
  children,
}: {
  user: ShellUser;
  domainFilter: { domains: FilterDomain[]; selected: string[] };
  children: ReactNode;
}) {
  const pathname = usePathname();
  const groups = useMemo(() => navForRole(user.role), [user.role]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  // ⌘K / Ctrl+K oraz „/” — globalne wyszukiwanie.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const typing =
        target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Zamknij arkusz po nawigacji.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setSheetOpen(false);
  }

  return (
    <DomainFilterProvider domains={domainFilter.domains} selected={domainFilter.selected}>
    <div className="min-h-dvh">
      <a
        href="#tresc"
        className="sr-only z-[70] rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-contrast focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Przejdź do treści
      </a>

      <Sidebar groups={groups} pathname={pathname} user={user} onSearch={() => setPaletteOpen(true)} />
      <MobileTopBar onSearch={() => setPaletteOpen(true)} onMenu={() => setSheetOpen(true)} user={user} />

      <div className="lg:pl-[260px]">
        <main
          id="tresc"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1200px] px-4 pb-28 pt-5 outline-none sm:px-6 sm:pt-7 lg:px-10 lg:pb-16 lg:pt-9"
        >
          {children}
        </main>
      </div>

      <BottomTabs groups={groups} pathname={pathname} onMore={() => setSheetOpen(true)} sheetOpen={sheetOpen} />
      <MoreSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        groups={groups}
        pathname={pathname}
        user={user}
        onSearch={() => {
          setSheetOpen(false);
          setPaletteOpen(true);
        }}
      />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} groups={groups} />
    </div>
    </DomainFilterProvider>
  );
}

/* ─── Pasek boczny (desktop) ─────────────────────────────────────────────── */

function NavLink({ item, pathname, onNavigate }: { item: NavItem; pathname: string; onNavigate?: () => void }) {
  const active = isActivePath(pathname, item.href);
  const pending = isPendingRoute(item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      // Moduły „wkrótce” nie istnieją jeszcze w tej gałęzi — bez prefetchu (unikamy 404 w tle).
      prefetch={pending ? false : undefined}
      aria-current={active ? "page" : undefined}
      className={clsx(
        "group relative flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium transition-colors duration-150",
        active ? "bg-accent-soft text-accent-text" : "text-secondary hover:bg-sunken hover:text-foreground",
      )}
    >
      <Icon
        size={17}
        strokeWidth={1.85}
        aria-hidden="true"
        className={clsx(active ? "text-accent-text" : "text-muted group-hover:text-foreground")}
      />
      <span className="truncate">{item.label}</span>
      {pending && (
        <span className="ml-auto text-[0.6875rem] font-normal text-subtle">
          wkrótce
        </span>
      )}
    </Link>
  );
}

function SearchTrigger({ onClick, className }: { onClick: () => void; className?: string }) {
  const mac = useIsMac();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-keyshortcuts="Meta+K Control+K"
      className={clsx(
        "flex h-9 w-full items-center gap-2 rounded-md border border-border bg-sunken/70 px-2.5 text-sm text-muted transition-colors hover:border-border-strong hover:text-foreground",
        className,
      )}
    >
      <Search size={16} aria-hidden="true" />
      <span className="flex-1 text-left">Szukaj…</span>
      <kbd className="rounded border border-border bg-surface px-1.5 font-sans text-[0.6875rem] font-medium text-muted">
        {mac ? "⌘" : "Ctrl"} K
      </kbd>
    </button>
  );
}

function Sidebar({
  groups,
  pathname,
  user,
  onSearch,
}: {
  groups: NavGroup[];
  pathname: string;
  user: ShellUser;
  onSearch: () => void;
}) {
  return (
    <aside className="shell-ink fixed inset-y-0 left-0 z-40 hidden w-[260px] flex-col border-r border-border bg-[var(--shell-bg)] text-foreground backdrop-blur-xl lg:flex">
      <div className="flex h-16 items-center px-5">
        <Wordmark size="sm" href="/" />
      </div>
      <div className="flex flex-col gap-2 px-3 pb-2">
        <SearchTrigger onClick={onSearch} />
        <DomainFilterButton />
      </div>
      <nav aria-label="Główna nawigacja" className="flex-1 overflow-y-auto px-3 pb-4">
        {groups.map((g) => (
          <div key={g.id} className="mt-4 first:mt-2">
            {g.label && (
              <p className="px-2.5 pb-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-muted">
                {g.label}
              </p>
            )}
            <ul className="flex flex-col gap-0.5">
              {g.items.map((it) => (
                <li key={it.href}>
                  <NavLink item={it} pathname={pathname} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-border p-3">
        <UserMenu user={user} />
        <div className="mt-3 flex justify-center">
          <TrinityEndorsement />
        </div>
      </div>
    </aside>
  );
}

function Avatar({ user, size = 32 }: { user: ShellUser; size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-text ring-1 ring-accent/15"
    >
      {initials(user)}
    </span>
  );
}

function UserMenu({ user }: { user: ShellUser }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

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

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2.5 rounded-md p-1.5 text-left transition-colors hover:bg-sunken"
      >
        <Avatar user={user} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{user.name || user.email}</span>
          <span className="block truncate text-xs text-muted">{ROLE_LABEL[user.role]}</span>
        </span>
        <ChevronsUpDown size={15} aria-hidden="true" className="text-muted" />
      </button>
      {open && (
        <div className="absolute bottom-full left-0 right-0 mb-2 animate-fade-in rounded-lg border border-border bg-raised p-2 shadow-lg">
          <p className="truncate px-2 pb-2 pt-1 text-xs text-muted">{user.email}</p>
          <p className="px-2 pb-1.5 text-xs font-medium text-secondary">Motyw i kolorystyka</p>
          <ThemeSwitcher />
          <form action={logout} className="mt-2 border-t border-border pt-2">
            <button
              type="submit"
              className="flex h-9 w-full items-center gap-2 rounded-md px-2 text-sm font-medium text-secondary hover:bg-sunken hover:text-foreground"
            >
              <LogOut size={16} aria-hidden="true" />
              Wyloguj
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/* ─── Telefon / tablet ──────────────────────────────────────────────────── */

function MobileTopBar({ onSearch, onMenu, user }: { onSearch: () => void; onMenu: () => void; user: ShellUser }) {
  return (
    <header className="shell-ink shell-top sticky top-0 z-40 border-b border-border text-foreground backdrop-blur-xl lg:hidden">
      <div className="flex h-14 items-center justify-between gap-2 px-4 sm:px-6">
        <Wordmark size="sm" href="/" />
        <div className="flex items-center gap-1">
          <DomainFilterMobileButton />
          <button
            type="button"
            onClick={onSearch}
            aria-label="Szukaj"
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-secondary hover:bg-sunken hover:text-foreground"
          >
            <Search size={19} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onMenu}
            aria-label="Konto i ustawienia"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full hover:bg-sunken"
          >
            <Avatar user={user} size={30} />
          </button>
        </div>
      </div>
    </header>
  );
}

function BottomTabs({
  groups,
  pathname,
  onMore,
  sheetOpen,
}: {
  groups: NavGroup[];
  pathname: string;
  onMore: () => void;
  sheetOpen: boolean;
}) {
  const tabs = groups.flatMap((g) => g.items).filter((it) => it.mobileTab).slice(0, 4);
  const inTabs = tabs.some((t) => isActivePath(pathname, t.href));
  return (
    <nav
      aria-label="Nawigacja dolna"
      className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/90 backdrop-blur-xl lg:hidden"
    >
      <ul className="mx-auto grid h-16 max-w-xl grid-cols-5">
        {tabs.map((it) => {
          const active = isActivePath(pathname, it.href);
          const Icon = it.icon;
          return (
            <li key={it.href}>
              <Link
                href={it.href}
                aria-current={active ? "page" : undefined}
                className={clsx(
                  "flex h-full flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium transition-colors",
                  active ? "text-accent-text" : "text-muted hover:text-foreground",
                )}
              >
                <span
                  className={clsx(
                    "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
                    active && "bg-accent-soft",
                  )}
                >
                  <Icon size={19} strokeWidth={1.85} aria-hidden="true" />
                </span>
                {it.label}
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={onMore}
            aria-expanded={sheetOpen}
            aria-haspopup="dialog"
            className={clsx(
              "flex h-full w-full flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium",
              !inTabs || sheetOpen ? "text-accent-text" : "text-muted hover:text-foreground",
            )}
          >
            <span
              className={clsx(
                "flex h-7 w-12 items-center justify-center rounded-full",
                (!inTabs || sheetOpen) && "bg-accent-soft",
              )}
            >
              <Menu size={19} strokeWidth={1.85} aria-hidden="true" />
            </span>
            Więcej
          </button>
        </li>
      </ul>
    </nav>
  );
}

/** Natywny <dialog> — modalność, Esc i pułapka fokusu z przeglądarki. */
function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const handler = () => onClose();
    d.addEventListener("close", handler);
    return () => d.removeEventListener("close", handler);
  }, [onClose]);
  const onBackdrop = useCallback(
    (e: React.MouseEvent<HTMLDialogElement>) => {
      if (e.target === e.currentTarget) onClose();
    },
    [onClose],
  );
  return { ref, onBackdrop };
}

function MoreSheet({
  open,
  onClose,
  groups,
  pathname,
  user,
  onSearch,
}: {
  open: boolean;
  onClose: () => void;
  groups: NavGroup[];
  pathname: string;
  user: ShellUser;
  onSearch: () => void;
}) {
  const { ref, onBackdrop } = useDialog(open, onClose);
  return (
    <dialog
      ref={ref}
      onClick={onBackdrop}
      aria-label="Więcej"
      className="m-0 mt-auto max-h-[88dvh] w-full max-w-none overflow-y-auto rounded-t-xl border border-border bg-raised p-0 text-foreground shadow-lg backdrop:bg-[#0c111b]/45 backdrop:backdrop-blur-[2px] open:animate-sheet-in sm:mx-auto sm:mb-4 sm:max-w-lg sm:rounded-xl lg:hidden"
    >
      <div className="pb-safe px-4 pt-2">
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-border-strong" aria-hidden="true" />
        <div className="flex items-center justify-between gap-3 py-2">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar user={user} size={40} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{user.name || user.email}</p>
              <p className="truncate text-xs text-muted">{ROLE_LABEL[user.role]}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij"
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-sunken hover:text-foreground"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <SearchTrigger onClick={onSearch} className="mt-2 h-11" />

        <nav aria-label="Wszystkie sekcje" className="mt-3">
          {groups.map((g) => (
            <div key={g.id} className="mt-3 first:mt-0">
              {g.label && (
                <p className="px-1 pb-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-muted">
                  {g.label}
                </p>
              )}
              <ul className="grid grid-cols-2 gap-1.5">
                {g.items.map((it) => {
                  const active = isActivePath(pathname, it.href);
                  const Icon = it.icon;
                  return (
                    <li key={it.href}>
                      <Link
                        href={it.href}
                        onClick={onClose}
                        prefetch={isPendingRoute(it.href) ? false : undefined}
                        aria-current={active ? "page" : undefined}
                        className={clsx(
                          "flex min-h-11 items-center gap-2.5 rounded-md border px-3 py-2 text-sm font-medium",
                          active
                            ? "border-accent/30 bg-accent-soft text-accent-text"
                            : "border-border bg-surface text-secondary hover:text-foreground",
                        )}
                      >
                        <Icon size={17} aria-hidden="true" className="shrink-0" />
                        <span className="min-w-0 flex-1 leading-tight">{it.label}</span>
                        {isPendingRoute(it.href) && <span className="text-[0.625rem] uppercase text-muted">wkrótce</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="mt-5">
          <p className="px-1 pb-1.5 text-xs font-medium text-secondary">Motyw i kolorystyka</p>
          <ThemeSwitcher />
        </div>
        <form action={logout} className="mt-3">
          <button
            type="submit"
            className="flex h-11 w-full items-center justify-center gap-2 rounded-md border border-border bg-surface text-sm font-medium text-secondary hover:text-foreground"
          >
            <LogOut size={16} aria-hidden="true" />
            Wyloguj
          </button>
        </form>
        <div className="flex justify-center py-5">
          <TrinityEndorsement />
        </div>
      </div>
    </dialog>
  );
}

/* ─── Paleta ⌘K ─────────────────────────────────────────────────────────── */

function normalize(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ł/g, "l");
}

function CommandPalette({ open, onClose, groups }: { open: boolean; onClose: () => void; groups: NavGroup[] }) {
  const { ref, onBackdrop } = useDialog(open, onClose);
  const router = useRouter();
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setQ("");
      setIndex(0);
    }
  }

  const items = useMemo(() => {
    const all = groups.flatMap((g) => g.items.map((it) => ({ ...it, group: g.label ?? "Przegląd" })));
    const nq = normalize(q.trim());
    const matches = nq
      ? all.filter((it) => normalize(`${it.label} ${it.group} ${it.keywords ?? ""}`).includes(nq))
      : all;
    return matches.slice(0, 8);
  }, [groups, q]);

  const searchAction = q.trim()
    ? { href: `${SEARCH_HREF}?q=${encodeURIComponent(q.trim())}`, label: `Szukaj „${q.trim()}” we wszystkich kanałach` }
    : null;
  const total = items.length + (searchAction ? 1 : 0);

  function go(href: string) {
    onClose();
    router.push(href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => (total ? (i + 1) % total : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => (total ? (i - 1 + total) % total : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (searchAction && index === 0) go(searchAction.href);
      else {
        const it = items[index - (searchAction ? 1 : 0)];
        if (it) go(it.href);
      }
    }
  }

  return (
    <dialog
      ref={ref}
      onClick={onBackdrop}
      aria-label="Wyszukiwanie i nawigacja"
      className="mx-auto mt-[12vh] w-[calc(100%-2rem)] max-w-xl overflow-hidden rounded-xl border border-border bg-raised p-0 text-foreground shadow-lg backdrop:bg-[#0c111b]/45 backdrop:backdrop-blur-[2px] open:animate-fade-in"
    >
      <div className="flex items-center gap-3 border-b border-border px-4">
        <Search size={18} aria-hidden="true" className="shrink-0 text-muted" />
        <input
          ref={inputRef}
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setIndex(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Szukaj w kanałach lub przejdź do sekcji…"
          aria-label="Szukaj"
          role="combobox"
          aria-expanded="true"
          aria-controls="omni-palette-list"
          aria-activedescendant={total ? `omni-opt-${index}` : undefined}
          className="h-14 w-full bg-transparent text-[0.9375rem] text-foreground outline-none placeholder:text-subtle focus-visible:outline-none"
        />
        <kbd className="hidden rounded border border-border px-1.5 text-[0.6875rem] text-muted sm:inline">Esc</kbd>
      </div>
      <ul id="omni-palette-list" role="listbox" aria-label="Wyniki" className="max-h-[50vh] overflow-y-auto p-2">
        {searchAction && (
          <PaletteOption
            id="omni-opt-0"
            active={index === 0}
            onSelect={() => go(searchAction.href)}
            icon={<Search size={16} aria-hidden="true" />}
            label={searchAction.label}
            meta={<CornerDownLeft size={14} aria-hidden="true" />}
          />
        )}
        {items.map((it, i) => {
          const idx = i + (searchAction ? 1 : 0);
          const Icon = it.icon;
          return (
            <PaletteOption
              key={it.href}
              id={`omni-opt-${idx}`}
              active={index === idx}
              onSelect={() => go(it.href)}
              icon={<Icon size={16} aria-hidden="true" />}
              label={it.label}
              meta={
                <span className="text-xs text-muted">
                  {isPendingRoute(it.href) ? "wkrótce" : it.group}
                </span>
              }
            />
          );
        })}
        {total === 0 && <li className="px-3 py-6 text-center text-sm text-muted">Brak wyników.</li>}
      </ul>
      <div className="flex items-center justify-between gap-3 border-t border-border bg-sunken/60 px-4 py-2.5 text-xs text-muted">
        <span className="inline-flex items-center gap-2">
          <BrandMark size={14} />
          <span lang="en">All Channels. One Intelligence.</span>
        </span>
        <span className="hidden items-center gap-1 sm:inline-flex">
          ↑↓ wybór · <ArrowRight size={12} aria-hidden="true" /> Enter
        </span>
      </div>
    </dialog>
  );
}

function PaletteOption({
  id,
  active,
  onSelect,
  icon,
  label,
  meta,
}: {
  id: string;
  active: boolean;
  onSelect: () => void;
  icon: ReactNode;
  label: string;
  meta?: ReactNode;
}) {
  return (
    <li
      id={id}
      role="option"
      aria-selected={active}
      onClick={onSelect}
      className={clsx(
        "flex h-11 cursor-pointer items-center gap-3 rounded-md px-3 text-sm",
        active ? "bg-accent-soft text-accent-text" : "text-secondary hover:bg-sunken",
      )}
    >
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
      {meta}
    </li>
  );
}
