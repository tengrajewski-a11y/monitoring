/**
 * Rozwiązywanie tokenu sesji na użytkownika z bazy danych.
 *
 * Sam podpis JWT nie wystarcza: konto mogło zostać wyłączone/usunięte, mogła
 * się zmienić rola albo administrator mógł unieważnić sesje (sessionVersion).
 * Dlatego każde żądanie (raz na żądanie — patrz `cache()` w auth.ts) sprawdza
 * stan konta w bazie. Moduł nie importuje `next/headers`, więc jest testowalny.
 */
import { prisma } from "./db";
import { verifySessionToken, type SessionPayload } from "./session";

export type SessionUser = SessionPayload & {
  /** Klient przypisany do konta (tylko rola CLIENT). */
  clientId: string | null;
};

export async function loadSessionUser(token: string | undefined | null): Promise<SessionUser | null> {
  if (!token) return null;
  const claims = await verifySessionToken(token);
  if (!claims) return null;

  const user = await prisma.user.findUnique({
    where: { id: claims.sub },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      active: true,
      clientId: true,
      sessionVersion: true,
      client: { select: { active: true } },
    },
  });

  if (!user || !user.active) return null;
  if (user.sessionVersion !== claims.sv) return null;
  // Zmiana roli podbija sessionVersion, ale sprawdzamy też wprost — rola z bazy jest źródłem prawdy.
  if (user.role !== claims.role) return null;
  if (user.role === "CLIENT" && (!user.clientId || !user.client?.active)) return null;

  return {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    clientId: user.role === "CLIENT" ? user.clientId : null,
  };
}
