import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { APP_VERSION } from "@/lib/version";

export const dynamic = "force-dynamic";

const DB_TIMEOUT_MS = 3_000;

async function checkDatabase(): Promise<"ok" | "error"> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), DB_TIMEOUT_MS);
      }),
    ]);
    return "ok";
  } catch (err) {
    console.error("[api/health] Baza danych niedostępna:", err instanceof Error ? err.message : err);
    return "error";
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Publiczny, minimalny health-check (aplikacja desktopowa, monitoring uptime).
 * Nie zwraca żadnych szczegółów konfiguracji ani błędów.
 */
export async function GET() {
  const db = await checkDatabase();
  const ok = db === "ok";
  return NextResponse.json(
    { ok, db, version: APP_VERSION },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
