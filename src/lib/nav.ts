/**
 * Konfiguracja nawigacji — JEDNO miejsce dla paska bocznego (desktop),
 * dolnego paska i arkusza „Więcej” (telefon) oraz palety ⌘K.
 *
 * Nowy moduł: dodaj wpis do odpowiedniej grupy. Jeśli strony jeszcze nie ma
 * w tej gałęzi, dodaj jej ścieżkę do `PENDING_ROUTES` — wpis pokaże się z
 * oznaczeniem „wkrótce” (albo zniknie, gdy `SHOW_PENDING = false`), a wejście
 * na ścieżkę wyświetli przyjazny ekran „moduł w przygotowaniu”.
 * Gdy strona powstanie — usuń ścieżkę z `PENDING_ROUTES`.
 */
import {
  Bell,
  BriefcaseBusiness,
  Milestone,
  Network,
  NotebookPen,
  FileStack,
  LayoutDashboard,
  Landmark,
  MessagesSquare,
  Newspaper,
  Search,
  Settings,
  Shapes,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { UserRole } from "@/generated/prisma/enums";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Role, które widzą wpis (domyślnie wszystkie). */
  roles?: UserRole[];
  /** Pozycja w dolnym pasku na telefonie (maks. 4 + „Więcej”). */
  mobileTab?: boolean;
  /** Słowa kluczowe dla palety ⌘K. */
  keywords?: string;
};

export type NavGroup = { id: string; label: string | null; items: NavItem[] };

/** Strony budowane równolegle przez innych ekspertów (jeszcze nie w tej gałęzi). */
export const PENDING_ROUTES: readonly string[] = [];

/** Flaga: pokazywać wpisy „wkrótce” (true) czy je ukrywać (false). */
export const SHOW_PENDING = true;

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "przeglad",
    label: null,
    items: [
      { href: "/", label: "Przegląd", icon: LayoutDashboard, mobileTab: true, keywords: "pulpit dashboard start" },
      { href: "/dziedziny", label: "Dziedziny", icon: Shapes, keywords: "obszary tematy energetyka zdrowie cyfryzacja handel" },
    ],
  },
  {
    id: "legislacja",
    label: "Legislacja",
    items: [
      { href: "/monitoring", label: "Monitoring", icon: FileStack, mobileTab: true, keywords: "ustawy projekty rcl eur-lex dziennik ustaw" },
      { href: "/komisje", label: "Komisje", icon: Users, keywords: "komisje sejmowe posiedzenia transkrypcje" },
      { href: "/sejm", label: "Sejm", icon: Landmark, keywords: "posiedzenia plenarne stenogramy wypowiedzi kto mówił" },
      { href: "/alerty", label: "Alerty", icon: Bell, mobileTab: true, keywords: "zmiany statusu powiadomienia" },
    ],
  },
  {
    id: "media",
    label: "Media",
    items: [
      { href: "/media", label: "Media", icon: Newspaper, mobileTab: true, keywords: "prasa pap google news rss" },
      { href: "/social", label: "Social", icon: MessagesSquare, keywords: "x twitter facebook linkedin telegram youtube" },
    ],
  },
  {
    id: "agencja",
    label: "Agencja",
    items: [
      { href: "/dziennik", label: "Dziennik", icon: NotebookPen, keywords: "dziennik notatki spotkania zdjęcia wydarzenia protesty wpisy" },
      { href: "/procesy", label: "Procesy", icon: Milestone, keywords: "procesy śledzone kamienie milowe oś czasu ai act usa" },
      { href: "/klienci", label: "Klienci", icon: BriefcaseBusiness, keywords: "klienci karta klienta marka wzmianki brand" },
    ],
  },
  {
    id: "inteligencja",
    label: "Inteligencja",
    items: [
      { href: "/szukaj", label: "Szukaj", icon: Search, keywords: "wyszukiwanie kontekstowe" },
    ],
  },
  {
    id: "ludzie",
    label: "Ludzie",
    items: [
      { href: "/ludzie", label: "Interesariusze", icon: UserRound, keywords: "posłowie interesariusze osoby ludzie" },
      {
        href: "/ludzie/ekosystem",
        label: "Ekosystem",
        icon: Network,
        keywords: "interesariusze spoza sejmu partie organizacje firmy ruchy protest ministerstwa eksperci",
      },
    ],
  },
  {
    id: "admin",
    label: "Administracja",
    items: [
      {
        href: "/panel-admina",
        label: "Panel admina",
        icon: Settings,
        roles: ["ADMIN"],
        keywords: "użytkownicy klienci konfiguracja",
      },
    ],
  },
];

export function isPendingRoute(href: string): boolean {
  return PENDING_ROUTES.some((p) => href === p || href.startsWith(`${p}/`));
}

/** Grupy przefiltrowane wg roli i flagi `SHOW_PENDING` (puste grupy pominięte). */
export function navForRole(role: UserRole | null | undefined): NavGroup[] {
  return NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter(
      (it) => (!it.roles || (role && it.roles.includes(role))) && (SHOW_PENDING || !isPendingRoute(it.href)),
    ),
  })).filter((g) => g.items.length > 0);
}

function matchesPath(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

const ALL_HREFS = NAV_GROUPS.flatMap((g) => g.items.map((it) => it.href));

/** Aktywny wpis nawigacji; przy zagnieżdżonych wpisach (/ludzie i /ludzie/ekosystem) wygrywa dokładniejszy. */
export function isActivePath(pathname: string, href: string): boolean {
  if (!matchesPath(pathname, href)) return false;
  return !ALL_HREFS.some((other) => other.length > href.length && other.startsWith(`${href}/`) && matchesPath(pathname, other));
}

/** Dokąd prowadzi globalne wyszukiwanie (⌘K): /szukaj, a do czasu jego powstania — monitoring. */
export const SEARCH_HREF = isPendingRoute("/szukaj") ? "/monitoring" : "/szukaj";

export const ROLE_LABEL: Record<UserRole, string> = {
  ADMIN: "Administrator",
  AGENCY: "Zespół agencji",
  CLIENT: "Klient",
};
