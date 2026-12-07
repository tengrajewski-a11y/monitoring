import "dotenv/config";

/**
 * Uruchamiane w każdym wątku testowym PRZED importem modułów aplikacji —
 * podmienia DATABASE_URL na bazę testową, żeby `src/lib/db.ts` nigdy nie
 * połączył się z bazą deweloperską/produkcyjną.
 */
export const integrationDbUrl = process.env.TEST_DATABASE_URL;

process.env.DATABASE_URL = integrationDbUrl ?? "postgresql://invalid:invalid@127.0.0.1:1/brak_bazy_testowej";
delete process.env.DATABASE_URL_UNPOOLED;
process.env.AUTH_SECRET ??= "integration-test-secret-0123456789abcdefgh";
