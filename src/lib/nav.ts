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
  BookMarked,
  FileStack,
  LayoutDashboard,
  Landmark,
  MessagesSquare,
  Newspaper,
  Search,
  Settings,
  Shapes,
  Sparkles,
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
export const PENDING_ROUTES: readonly string[] = ["/sejm", "/social", "/szukaj", "/zapytaj", "/briefy", "/ludzie"];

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
      { href: "/sejm", label: "Sejm", icon: Landmark, keywords: "posiedzenia plenarne stenogramy głosowania" },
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
    id: "inteligencja",
    label: "Inteligencja",
    items: [
      { href: "/szukaj", label: "Szukaj", icon: Search, keywords: "wyszukiwanie kontekstowe" },
      { href: "/zapytaj", label: "Zapytaj AI", icon: Sparkles, keywords: "asystent ai pytanie" },
      { href: "/briefy", label: "Briefy", icon: BookMarked, keywords: "raporty podsumowania ai" },
    ],
  },
  {
    id: "ludzie",
    label: "Ludzie",
    items: [{ href: "/ludzie", label: "Posłowie i interesariusze", icon: UserRound, keywords: "posłowie interesariusze osoby" }],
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

export function isActivePath(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Dokąd prowadzi globalne wyszukiwanie (⌘K): /szukaj, a do czasu jego powstania — monitoring. */
export const SEARCH_HREF = isPendingRoute("/szukaj") ? "/monitoring" : "/szukaj";

export const ROLE_LABEL: Record<UserRole, string> = {
  ADMIN: "Administrator",
  AGENCY: "Zespół agencji",
  CLIENT: "Klient",
};
