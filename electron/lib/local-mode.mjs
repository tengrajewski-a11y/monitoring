// Tryb lokalny: wbudowany PostgreSQL + migracje + dane startowe + serwer Next.js na 127.0.0.1.
import fs from "node:fs";
import path from "node:path";
import { ensureSecrets } from "./config.mjs";
import { getLogDir, log, maskUrl } from "./log.mjs";
import { applyMigrations } from "./migrate.mjs";
import { NextServer } from "./next-server.mjs";
import { EmbeddedPostgres, toSafePath } from "./postgres.mjs";
import { countActiveAdmins, seedDemoClient, seedDomains, upsertAdmin } from "./seed.mjs";
import { getFreePort, httpRequest, StartupError } from "./util.mjs";

const DB_NAME = "omnitoring";
const DB_USER = "omnitoring";
const DEFAULT_APP_PORT = 4317;
const DEFAULT_PG_PORT = 54329;

/** Domyślna konfiguracja serwera w trybie lokalnym (można nadpisać w userData/server.env). */
const LOCAL_SERVER_DEFAULTS = {
  // Lokalnie serwujemy zwykłe http na 127.0.0.1 — ciasteczko sesji nie może mieć flagi Secure.
  COOKIE_SECURE: "false",
  // Wbudowany PostgreSQL nie ma pgvectora — wyszukiwanie pełnotekstowe (FTS) działa bez osadzeń.
  EMBEDDINGS_PROVIDER: "none",
  // Automatyczny import danych co 3 godziny, dopóki aplikacja jest otwarta.
  INGEST_INTERVAL_MINUTES: "180",
};

/** Zmienne, których nie wolno nadpisać plikiem server.env (zarządza nimi aplikacja). */
const MANAGED_KEYS = new Set(["DATABASE_URL", "AUTH_SECRET", "INGEST_SECRET", "PORT", "HOSTNAME", "NODE_ENV"]);

/**
 * Opcjonalny plik userData/server.env (KLUCZ=wartość, # komentarze) — np. OPENAI_API_KEY,
 * klucze konektorów mediów (docs/media-sources.md). Czytany przy każdym starcie.
 */
export function readServerEnvFile(userData) {
  const file = path.join(userData, "server.env");
  const out = {};
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return out;
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (MANAGED_KEYS.has(m[1])) {
      log(`server.env: pomijam ${m[1]} (ustawiane przez aplikację).`);
      continue;
    }
    out[m[1]] = value;
  }
  log(`server.env: wczytano ${Object.keys(out).length} zmiennych (${Object.keys(out).join(", ") || "—"}).`);
  return out;
}

/**
 * @param {object} o
 * @param {string} o.userData
 * @param {{pgDir: string, serverDir: string, migrationsDir: string}} o.paths
 * @param {object} o.cfg konfiguracja (mutowana: porty, flagi inicjalizacji)
 * @param {{email: string, password: string, name?: string} | null} o.admin dane administratora (pierwsze uruchomienie)
 * @param {(text: string) => void} o.progress
 */
export async function startLocalServices({ userData, paths, cfg, admin, progress }) {
  const secrets = ensureSecrets(userData);
  const baseDir = await toSafePath(userData);
  const logDir = await toSafePath(getLogDir());
  const pgDb = new EmbeddedPostgres({
    pgDir: paths.pgDir,
    dataDir: path.join(baseDir, "pgdata"),
    superPassword: secrets.pgSuperPassword,
    logFile: path.join(logDir, "postgres.log"),
  });
  const server = new NextServer({ serverDir: paths.serverDir });
  const services = {
    pg: pgDb,
    server,
    url: null,
    firstRun: false,
    ingestSecret: secrets.ingestSecret,
    async stop() {
      await server.stop().catch((err) => log("Błąd zatrzymywania serwera:", err));
      await pgDb.stop().catch((err) => log("Błąd zatrzymywania bazy:", err));
    },
  };

  try {
    if (!pgDb.isInitialized()) {
      if (cfg.local.initialized) {
        throw new StartupError(
          `Nie znaleziono danych lokalnej bazy w ${pgDb.dataDir}, choć aplikacja była już skonfigurowana. ` +
            "Jeśli dane zostały przeniesione lub usunięte, przywróć je z kopii zapasowej albo skonfiguruj tryb lokalny od nowa (menu Aplikacja → Zmień tryb pracy).",
          { step: "postgres" },
        );
      }
      progress("Tworzenie lokalnej bazy danych (pierwsze uruchomienie — może potrwać do minuty)…");
      await pgDb.init();
    }

    progress("Uruchamianie bazy danych…");
    const pgPort = await getFreePort(cfg.local.pgPort || DEFAULT_PG_PORT);
    await pgDb.start(pgPort);
    cfg.local.pgPort = pgPort;

    progress("Przygotowanie bazy aplikacji…");
    await pgDb.ensureAppDatabase({ dbName: DB_NAME, dbUser: DB_USER, dbPassword: secrets.dbPassword });
    const db = await pgDb.connect(DB_NAME, DB_USER, secrets.dbPassword);
    try {
      progress("Aktualizacja struktury bazy (migracje)…");
      const mig = await applyMigrations(db, paths.migrationsDir);
      log(`Migracje: zastosowano ${mig.applied.length} (${mig.applied.join(", ") || "brak nowych"}), łącznie ${mig.total}.`);

      const firstSeed = !cfg.local.initialized;
      progress("Zapisywanie dziedzin monitoringu…");
      const seeded = await seedDomains(db, { updateExisting: firstSeed });
      log(`Dziedziny: dodano ${seeded.inserted} z ${seeded.total}.`);
      if (firstSeed) await seedDemoClient(db);

      if (admin) {
        progress("Tworzenie konta administratora…");
        const email = await upsertAdmin(db, admin);
        cfg.local.adminEmail = email;
        log(`Konto administratora gotowe: ${email}`);
      }
      if ((await countActiveAdmins(db)) === 0) {
        throw new StartupError("W lokalnej bazie nie ma aktywnego konta administratora.", { step: "seed" });
      }
    } finally {
      await db.end().catch(() => {});
    }

    progress("Uruchamianie serwera aplikacji…");
    const appPort = await getFreePort(cfg.local.appPort || DEFAULT_APP_PORT);
    const databaseUrl = `postgresql://${DB_USER}:${secrets.dbPassword}@127.0.0.1:${pgPort}/${DB_NAME}`;
    log(`DATABASE_URL=${maskUrl(databaseUrl)}`);
    await server.start(appPort, {
      ...LOCAL_SERVER_DEFAULTS,
      // Zdjęcia z dziennika agencji — w folderze danych aplikacji (przetrwają aktualizacje;
      // można nadpisać w server.env).
      UPLOADS_DIR: path.join(userData, "uploads"),
      ...readServerEnvFile(userData),
      DATABASE_URL: databaseUrl,
      AUTH_SECRET: secrets.authSecret,
      INGEST_SECRET: secrets.ingestSecret,
      EMBEDDINGS_CACHE_DIR: path.join(userData, "cache", "transformers"),
    });
    cfg.local.appPort = appPort;
    services.url = server.url;
    services.firstRun = !cfg.local.initialized;
    if (!cfg.local.initialized) {
      cfg.local.initialized = true;
      cfg.local.initializedAt = new Date().toISOString();
    }
    return services;
  } catch (err) {
    await services.stop();
    throw err;
  }
}

/**
 * Pierwsze pobranie danych ze źródeł (Sejm, RCL, EUR-Lex, media) — w tle, nie blokuje interfejsu.
 * @returns {Promise<{ok: boolean, status?: number, error?: string}>}
 */
export async function runIngest(services) {
  const url = `${services.url}/api/ingest`;
  log("Uruchamiam pobieranie danych (POST /api/ingest) w tle…");
  try {
    const res = await httpRequest(url, {
      method: "POST",
      headers: { "x-ingest-secret": services.ingestSecret, "content-type": "application/json" },
      body: "{}",
      timeoutMs: 30 * 60_000,
    });
    log(`Pobieranie danych zakończone: HTTP ${res.status} ${res.body.slice(0, 1500)}`);
    if (res.status === 409) return { ok: true, status: res.status, busy: true };
    return { ok: res.status >= 200 && res.status < 300, status: res.status };
  } catch (err) {
    log("Pobieranie danych nie powiodło się (można je ponowić przyciskiem „Odśwież dane” w aplikacji):", err);
    return { ok: false, error: err.message };
  }
}
