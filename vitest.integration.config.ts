import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * Testy integracyjne na prawdziwej bazie PostgreSQL (`npm run test:integration`).
 * Wymagają TEST_DATABASE_URL wskazującego bazę o nazwie kończącej się na `_test`
 * (globalSetup wykonuje `prisma db push --force-reset`). Bez tej zmiennej testy
 * są pomijane.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // Moduły tylko-serwerowe (np. src/lib/people.ts) importowane w testach na prawdziwej bazie.
      "server-only": path.resolve(__dirname, "tests/integration/server-only-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    globalSetup: ["tests/integration/global-setup.ts"],
    setupFiles: ["tests/integration/setup-env.ts"],
    // Wspólna baza — pliki testów uruchamiane po kolei.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
