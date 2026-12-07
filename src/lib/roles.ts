/**
 * Czyste (bez I/O) reguły uprawnień — wspólne dla stron, Server Actions,
 * Route Handlerów i testów jednostkowych.
 */
import type { UserRole } from "../generated/prisma/client";

export type RoleHolder = { role: UserRole };

/** Zespół agencji (AGENCY/ADMIN) — pełny wgląd w dane i operacje edycyjne. */
export function isStaffRole(role: UserRole | null | undefined): boolean {
  return role === "ADMIN" || role === "AGENCY";
}

export function isAdminRole(role: UserRole | null | undefined): boolean {
  return role === "ADMIN";
}

/** Błąd autoryzacji (brak uprawnień) — komunikat bezpieczny do pokazania użytkownikowi. */
export class ForbiddenError extends Error {
  constructor(message = "Brak uprawnień do wykonania tej operacji.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

/** Rzuca ForbiddenError, jeśli rola użytkownika nie należy do dozwolonych. */
export function assertRole<T extends RoleHolder>(user: T, allowed: readonly UserRole[]): T {
  if (!allowed.includes(user.role)) throw new ForbiddenError();
  return user;
}

export const STAFF_ROLES: readonly UserRole[] = ["ADMIN", "AGENCY"];
export const ADMIN_ROLES: readonly UserRole[] = ["ADMIN"];
