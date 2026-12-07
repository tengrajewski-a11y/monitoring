import "dotenv/config";
import { execFileSync } from "node:child_process";
import path from "node:path";

/**
 * Przygotowanie bazy testowej: `prisma db push` na TEST_DATABASE_URL.
 *
 * Bezpiecznik: nazwa bazy MUSI kończyć się na `_test` — testy czyszczą wszystkie
 * tabele (TRUNCATE w tests/integration/helpers.ts).
 *
 * Domyślnie push jest niedestrukcyjny (dosynchronizowuje schemat). Pełny reset
 * (`--force-reset`, np. po zmianie wymagającej utraty danych) włącza się
 * świadomie: `TEST_DB_FORCE_RESET=1 npm run test:integration`.
 */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    console.warn(
      "\n[integration] Pomijam testy integracyjne — ustaw TEST_DATABASE_URL " +
        '(np. "postgresql://postgres:postgres@127.0.0.1:5432/monitoring_qa_test").\n',
    );
    return;
  }

  const dbName = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  if (!dbName.endsWith("_test")) {
    throw new Error(
      `TEST_DATABASE_URL wskazuje bazę „${dbName}” — testy integracyjne czyszczą bazę, ` +
        "więc jej nazwa musi kończyć się na _test.",
    );
  }

  const args = ["db", "push", "--url", url];
  if (process.env.TEST_DB_FORCE_RESET === "1") args.push("--force-reset");

  const prismaBin = path.resolve(__dirname, "../../node_modules/.bin/prisma");
  execFileSync(prismaBin, args, {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url },
  });
}
