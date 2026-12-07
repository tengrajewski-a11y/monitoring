/**
 * Logika zarządzania kontami (bez zależności od Next.js — testowalna).
 * Server Actions w `src/app/panel-admina/uzytkownicy/actions.ts` sprawdzają
 * uprawnienia administratora i walidują dane, a potem wołają te funkcje.
 *
 * Każda zmiana wpływająca na uprawnienia (wyłączenie konta, zmiana roli lub
 * klienta) podbija `sessionVersion`, co natychmiast unieważnia wydane tokeny.
 */
import { prisma } from "./db";
import type { UserRole } from "../generated/prisma/client";
import { checkPasswordPolicy, generatePassword, hashPassword } from "./password";

export class UserAdminError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserAdminError";
  }
}

async function assertClientUsable(clientId: string | null | undefined): Promise<string> {
  if (!clientId) throw new UserAdminError("Dla roli „Klient” wybierz klienta.");
  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } });
  if (!client) throw new UserAdminError("Wybrany klient nie istnieje.");
  return client.id;
}

async function countOtherActiveAdmins(excludeUserId: string): Promise<number> {
  return prisma.user.count({ where: { role: "ADMIN", active: true, id: { not: excludeUserId } } });
}

export async function createUserAccount(input: {
  email: string;
  name: string | null;
  role: UserRole;
  clientId: string | null;
  password?: string;
}): Promise<{ id: string; email: string; password: string }> {
  const existing = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (existing) throw new UserAdminError("Użytkownik z tym adresem e-mail już istnieje.");

  const clientId = input.role === "CLIENT" ? await assertClientUsable(input.clientId) : null;
  const password = input.password ?? generatePassword();
  const policyError = checkPasswordPolicy(password);
  if (policyError) throw new UserAdminError(policyError);

  const user = await prisma.user.create({
    data: {
      email: input.email,
      name: input.name,
      role: input.role,
      clientId,
      passwordHash: await hashPassword(password),
    },
    select: { id: true, email: true },
  });
  return { ...user, password };
}

/** Przełącza aktywność konta (z ochroną przed zablokowaniem samego siebie / ostatniego admina). */
export async function toggleUserActiveById(actorId: string, userId: string): Promise<{ active: boolean }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, active: true, role: true } });
  if (!user) throw new UserAdminError("Nie znaleziono użytkownika.");

  if (user.active) {
    if (user.id === actorId) throw new UserAdminError("Nie możesz wyłączyć własnego konta.");
    if (user.role === "ADMIN" && (await countOtherActiveAdmins(user.id)) === 0) {
      throw new UserAdminError("Nie można wyłączyć ostatniego aktywnego administratora.");
    }
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { active: !user.active, sessionVersion: { increment: 1 } },
    select: { active: true },
  });
  return updated;
}

export async function changeUserRole(
  actorId: string,
  userId: string,
  role: UserRole,
  clientIdInput: string | null,
): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, clientId: true, active: true },
  });
  if (!user) throw new UserAdminError("Nie znaleziono użytkownika.");

  if (user.role === "ADMIN" && role !== "ADMIN") {
    if (user.id === actorId) throw new UserAdminError("Nie możesz odebrać sobie roli administratora.");
    if (user.active && (await countOtherActiveAdmins(user.id)) === 0) {
      throw new UserAdminError("Nie można odebrać roli ostatniemu aktywnemu administratorowi.");
    }
  }

  const clientId = role === "CLIENT" ? await assertClientUsable(clientIdInput) : null;
  if (user.role === role && user.clientId === clientId) return;

  await prisma.user.update({
    where: { id: userId },
    data: { role, clientId, sessionVersion: { increment: 1 } },
  });
}

/** Unieważnia wszystkie sesje użytkownika (np. po utracie urządzenia). */
export async function revokeUserSessions(userId: string): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
}
