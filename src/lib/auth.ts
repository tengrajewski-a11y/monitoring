import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE } from "./session";
import { loadSessionUser, type SessionUser } from "./session-user";
import { ADMIN_ROLES, STAFF_ROLES, assertRole } from "./roles";

export type { SessionUser } from "./session-user";

/**
 * Zwraca zalogowanego użytkownika albo null. Weryfikuje podpis tokenu ORAZ stan
 * konta w bazie (aktywne, ta sama rola i wersja sesji) — wyłączenie konta lub
 * zmiana roli natychmiast kończą istniejące sesje. Wynik jest memoizowany na
 * czas jednego żądania (React `cache`).
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const store = await cookies();
  return loadSessionUser(store.get(SESSION_COOKIE)?.value);
});

/** Wymaga zalogowania — w przeciwnym razie przekierowuje na /login (strony i Server Actions). */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** Zespół agencji (AGENCY/ADMIN) — wyklucza rolę CLIENT, np. dla operacji edycyjnych. */
export async function requireStaff(): Promise<SessionUser> {
  return assertRole(await requireUser(), STAFF_ROLES);
}

/** Tylko administrator. */
export async function requireAdmin(): Promise<SessionUser> {
  return assertRole(await requireUser(), ADMIN_ROLES);
}
