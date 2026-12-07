import { SignJWT, jwtVerify } from "jose";
import type { UserRole } from "../generated/prisma/client";
import { checkAuthSecret } from "./env";

export const SESSION_COOKIE = "session";
const SESSION_DURATION_SECONDS = 60 * 60 * 24 * 30; // 30 dni
const ROLES: readonly UserRole[] = ["ADMIN", "AGENCY", "CLIENT"];

/** Dane użytkownika przenoszone w tokenie sesji (i przekazywane do UI). */
export type SessionPayload = {
  sub: string; // id użytkownika
  email: string;
  name: string | null;
  role: UserRole;
};

/** Pełne roszczenia tokenu — `sv` to wersja sesji użytkownika (User.sessionVersion). */
export type SessionClaims = SessionPayload & { sv: number };

let cachedKey: { secret: string; key: Uint8Array } | null = null;

function getSecretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (cachedKey && cachedKey.secret === secret) return cachedKey.key;
  const problem = checkAuthSecret(secret);
  if (problem) throw new Error(problem);
  const key = new TextEncoder().encode(secret);
  cachedKey = { secret: secret!, key };
  return key;
}

export async function createSessionToken(
  claims: SessionClaims,
  options: { expiresInSeconds?: number } = {},
): Promise<string> {
  return new SignJWT({ email: claims.email, name: claims.name, role: claims.role, sv: claims.sv })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + (options.expiresInSeconds ?? SESSION_DURATION_SECONDS))
    .sign(getSecretKey());
}

/**
 * Weryfikuje podpis i ważność tokenu. To tylko sprawdzenie „optymistyczne”
 * (używane w `proxy.ts`) — o tym, czy sesja jest nadal ważna (konto aktywne,
 * ta sama rola, wersja sesji), decyduje `getCurrentUser()`, który pyta bazę.
 */
export async function verifySessionToken(token: string): Promise<SessionClaims | null> {
  if (!token || token.length > 4096) return null;
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), { algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || payload.sub === "") return null;
    if (typeof payload.email !== "string") return null;
    if (typeof payload.role !== "string" || !ROLES.includes(payload.role as UserRole)) return null;
    const sv = typeof payload.sv === "number" && Number.isInteger(payload.sv) ? payload.sv : 0;
    return {
      sub: payload.sub,
      email: payload.email,
      name: typeof payload.name === "string" ? payload.name : null,
      role: payload.role as UserRole,
      sv,
    };
  } catch {
    return null;
  }
}

export const SESSION_COOKIE_MAX_AGE = SESSION_DURATION_SECONDS;
