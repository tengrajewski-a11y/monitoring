// Minimalny odpowiednik `prisma migrate deploy`: stosuje prisma/migrations/*/migration.sql
// i zapisuje je w tabeli _prisma_migrations w formacie Prismy — dzięki temu na tej samej bazie
// można później bez problemu użyć `prisma migrate deploy` / `prisma migrate status`.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { log } from "./log.mjs";

// Ten sam numer blokady doradczej, którego używa silnik migracji Prismy dla PostgreSQL.
const PRISMA_ADVISORY_LOCK = 72707369;

const CREATE_MIGRATIONS_TABLE = `
CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id"                    VARCHAR(36) PRIMARY KEY NOT NULL,
    "checksum"              VARCHAR(64) NOT NULL,
    "finished_at"           TIMESTAMPTZ,
    "migration_name"        VARCHAR(255) NOT NULL,
    "logs"                  TEXT,
    "rolled_back_at"        TIMESTAMPTZ,
    "started_at"            TIMESTAMPTZ NOT NULL DEFAULT now(),
    "applied_steps_count"   INTEGER NOT NULL DEFAULT 0
)`;

export function listMigrations(migrationsDir) {
  if (!fs.existsSync(migrationsDir)) return [];
  return fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(migrationsDir, d.name, "migration.sql")))
    .map((d) => d.name)
    .sort();
}

/**
 * @param {import("pg").Client} client połączenie z bazą aplikacji
 * @returns {Promise<{applied: string[], total: number}>}
 */
export async function applyMigrations(client, migrationsDir) {
  const names = listMigrations(migrationsDir);
  if (names.length === 0) {
    throw new Error(`Brak migracji bazy danych w ${migrationsDir}`);
  }
  await client.query("SELECT pg_advisory_lock($1)", [PRISMA_ADVISORY_LOCK]);
  try {
    await client.query(CREATE_MIGRATIONS_TABLE);
    const { rows } = await client.query(
      'SELECT id, migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY started_at',
    );
    const applied = new Map();
    for (const r of rows) {
      if (r.finished_at && !r.rolled_back_at) applied.set(r.migration_name, r);
    }
    // Nieudane próby (finished_at = NULL): nasz runner wykonuje skrypt w jednej niejawnej transakcji,
    // więc nieudana migracja niczego nie zmieniła — oznaczamy ją jako wycofaną i próbujemy ponownie
    // (odpowiednik `prisma migrate resolve --rolled-back`).
    for (const r of rows) {
      if (!r.finished_at && !r.rolled_back_at && !applied.has(r.migration_name)) {
        log(`Migracja ${r.migration_name} nie powiodła się wcześniej — oznaczam jako wycofaną i ponawiam.`);
        await client.query('UPDATE "_prisma_migrations" SET rolled_back_at = now() WHERE id = $1', [r.id]);
      }
    }
    for (const name of applied.keys()) {
      if (!names.includes(name)) {
        log(`Uwaga: baza zawiera migrację ${name}, której nie ma w tej wersji aplikacji (baza z nowszej wersji?).`);
      }
    }

    const done = [];
    for (const name of names) {
      const file = path.join(migrationsDir, name, "migration.sql");
      const sql = fs.readFileSync(file);
      const checksum = crypto.createHash("sha256").update(sql).digest("hex");
      const existing = applied.get(name);
      if (existing) {
        if (existing.checksum !== checksum) {
          log(`Uwaga: migracja ${name} została zmieniona po zastosowaniu (inna suma kontrolna) — pomijam.`);
        }
        continue;
      }
      const id = crypto.randomUUID();
      log(`Stosuję migrację ${name}...`);
      await client.query(
        'INSERT INTO "_prisma_migrations" (id, checksum, migration_name, started_at, applied_steps_count) VALUES ($1, $2, $3, now(), 0)',
        [id, checksum, name],
      );
      try {
        // Zapytanie bez parametrów = protokół "simple query": cały skrypt w jednej niejawnej transakcji.
        await client.query(sql.toString("utf8"));
      } catch (err) {
        await client
          .query('UPDATE "_prisma_migrations" SET logs = $2 WHERE id = $1', [id, String(err.stack || err.message)])
          .catch(() => {});
        throw new Error(`Migracja bazy danych ${name} nie powiodła się: ${err.message}`, { cause: err });
      }
      await client.query(
        'UPDATE "_prisma_migrations" SET finished_at = now(), applied_steps_count = 1 WHERE id = $1',
        [id],
      );
      done.push(name);
    }
    return { applied: done, total: names.length };
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [PRISMA_ADVISORY_LOCK]).catch(() => {});
  }
}
