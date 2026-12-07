import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Porównanie sekretów w stałym czasie (niezależnym od miejsca pierwszej
 * różnicy i od długości — porównujemy skróty SHA-256).
 */
export function safeEqualSecret(provided: string | null | undefined, expected: string | null | undefined): boolean {
  if (!provided || !expected) return false;
  const a = createHash("sha256").update(provided, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
}

/** Odczytuje token z nagłówka `Authorization: Bearer <token>`. */
export function bearerToken(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}
