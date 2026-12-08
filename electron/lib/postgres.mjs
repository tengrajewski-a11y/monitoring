// Wbudowany PostgreSQL (binaria z pakietów @embedded-postgres/<platforma>), uruchamiany przez pg_ctl.
//
// Dlaczego pg_ctl, a nie bezpośrednio `postgres`: na Windows pg_ctl/initdb same zrzucają uprawnienia
// administratora (postgres.exe odmawia startu z tokenem administratora) i potrafią czysto zatrzymać
// serwer (sygnał przez named pipe zamiast TerminateProcess).
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { log, logPath, rotate } from "./log.mjs";
import { runProcess, sleep, StartupError } from "./util.mjs";

const IS_WIN = process.platform === "win32";
const PG_LOG = "postgres.log";
const INITDB_LOG = "initdb.log";

/** Na Windows binaria PostgreSQL nie radzą sobie ze ścieżkami spoza strony kodowej ANSI — używamy nazw 8.3. */
export async function toSafePath(p) {
  if (!IS_WIN || /^[\x20-\x7E]*$/.test(p)) return p;
  fs.mkdirSync(p, { recursive: true });
  try {
    const r = await runProcess(process.env.ComSpec || "cmd.exe", ["/d", "/c", `for %I in ("${p}") do @echo %~sI`], {
      timeoutMs: 15_000,
      windowsVerbatimArguments: true,
    });
    const short = r.output.trim().split(/\r?\n/).pop()?.trim();
    if (short && /^[\x20-\x7E]+$/.test(short) && fs.existsSync(short)) {
      log(`Ścieżka z polskimi znakami zamieniona na krótką: ${short}`);
      return short;
    }
  } catch (err) {
    log("Nie udało się ustalić krótkiej ścieżki:", err);
  }
  return p;
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

async function isPostgresProcess(pid) {
  try {
    if (process.platform === "linux") {
      return fs.readFileSync(`/proc/${pid}/comm`, "utf8").includes("postgres");
    }
    if (IS_WIN) {
      const r = await runProcess("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { timeoutMs: 15_000 });
      return /postgres\.exe/i.test(r.output);
    }
    const r = await runProcess("ps", ["-p", String(pid), "-o", "comm="], { timeoutMs: 15_000 });
    return r.output.includes("postgres");
  } catch {
    return false;
  }
}

export class EmbeddedPostgres {
  /**
   * @param {object} o
   * @param {string} o.pgDir   katalog z bin/, lib/, share/
   * @param {string} o.dataDir katalog danych klastra (userData/pgdata)
   * @param {string} o.superPassword hasło użytkownika "postgres"
   * @param {string} [o.logFile] plik logu serwera
   */
  constructor({ pgDir, dataDir, superPassword, logFile }) {
    this.pgDir = pgDir;
    /** Plik logu serwera (pg_ctl -l) — na Windows ścieżka bez polskich znaków (toSafePath). */
    this.logFile = logFile || logPath(PG_LOG);
    this.dataDir = dataDir;
    this.superPassword = superPassword;
    this.port = null;
  }

  bin(name) {
    return path.join(this.pgDir, "bin", IS_WIN ? `${name}.exe` : name);
  }

  env() {
    const env = { ...process.env, LC_ALL: "C", LANG: "C", LC_MESSAGES: "C" };
    for (const k of ["PGDATA", "PGPORT", "PGHOST", "PGUSER", "PGPASSWORD", "PGDATABASE", "PGOPTIONS", "PGSERVICE", "PGSSLMODE"]) {
      delete env[k];
    }
    return env;
  }

  checkBinaries() {
    if (!IS_WIN && typeof process.getuid === "function" && process.getuid() === 0) {
      throw new StartupError(
        "Tryb lokalny nie może działać z konta administratora systemu (root) — PostgreSQL odmawia uruchomienia. " +
          "Uruchom aplikację jako zwykły użytkownik albo wybierz tryb „Serwer agencji”.",
        { step: "postgres" },
      );
    }
    for (const name of ["initdb", "pg_ctl", "postgres"]) {
      const p = this.bin(name);
      if (!fs.existsSync(p)) {
        throw new StartupError(`Brak pliku PostgreSQL w instalacji aplikacji: ${p}. Zainstaluj aplikację ponownie.`, { step: "postgres" });
      }
      if (!IS_WIN) {
        const mode = fs.statSync(p).mode;
        if ((mode & 0o111) !== 0o111) {
          try {
            fs.chmodSync(p, mode | 0o755);
          } catch {
            // np. system plików tylko do odczytu — spróbujemy mimo to
          }
        }
      }
    }
  }

  get pidFile() {
    return path.join(this.dataDir, "postmaster.pid");
  }

  isInitialized() {
    return fs.existsSync(path.join(this.dataDir, "PG_VERSION"));
  }

  async init() {
    this.checkBinaries();
    if (fs.existsSync(this.dataDir) && !this.isInitialized()) {
      // Pozostałość po przerwanym initdb — katalog nie zawiera jeszcze klastra.
      log(`Usuwam niekompletny katalog danych: ${this.dataDir}`);
      fs.rmSync(this.dataDir, { recursive: true, force: true });
    }
    fs.mkdirSync(path.dirname(this.dataDir), { recursive: true });
    const pwFile = path.join(path.dirname(this.dataDir), ".pg-init-pw");
    fs.writeFileSync(pwFile, `${this.superPassword}\n`, { mode: 0o600 });
    rotate(INITDB_LOG);
    const initLog = fs.createWriteStream(logPath(INITDB_LOG), { flags: "a" });
    initLog.write(`\n=== initdb ${new Date().toISOString()} ===\n`);
    try {
      const args = [
        "-D", this.dataDir,
        "-U", "postgres",
        `--pwfile=${pwFile}`,
        "-A", "scram-sha-256",
        "-E", "UTF8",
        // Wbudowany dostawca locale (PG17): niezależny od ustawień systemu, poprawnie obsługuje
        // wielkość liter w polskich znakach (ILIKE / mode: "insensitive" w Prismie).
        "--locale-provider=builtin",
        "--builtin-locale=C.UTF-8",
        "--locale=C",
        "--no-instructions",
      ];
      log("initdb:", this.bin("initdb"), args.filter((a) => !a.startsWith("--pwfile")).join(" "));
      const r = await runProcess(this.bin("initdb"), args, {
        env: this.env(),
        timeoutMs: 300_000,
        onOutput: (s) => initLog.write(s),
      });
      if (r.code !== 0 || !this.isInitialized()) {
        throw new StartupError("Nie udało się utworzyć bazy danych (initdb).", {
          cause: new Error(r.output.trim().slice(-4000) || `kod wyjścia ${r.code}`),
          step: "initdb",
          logName: INITDB_LOG,
        });
      }
    } finally {
      initLog.end();
      fs.rmSync(pwFile, { force: true });
    }
  }

  /** Nasze ustawienia serwera trzymamy w osobnym pliku dołączanym do postgresql.conf. */
  writeConfig() {
    const conf = path.join(this.dataDir, "postgresql.conf");
    const include = "include_if_exists = 'desktop.conf'";
    const content = fs.readFileSync(conf, "utf8");
    if (!content.includes(include)) {
      fs.appendFileSync(conf, `\n# Ustawienia aplikacji Omnitoring (nadpisywane przy każdym starcie)\n${include}\n`);
    }
    fs.writeFileSync(
      path.join(this.dataDir, "desktop.conf"),
      [
        "# Plik generowany automatycznie przez aplikację Omnitoring — nie edytuj.",
        "listen_addresses = '127.0.0.1'",
        "unix_socket_directories = ''",
        "max_connections = 40",
        "shared_buffers = 64MB",
        "timezone = 'UTC'",
        "lc_messages = 'C'",
        "password_encryption = 'scram-sha-256'",
        "logging_collector = off",
        "log_destination = 'stderr'",
        "update_process_title = off",
        "",
      ].join("\n"),
    );
  }

  /** Sprawdza, kto odpowiada na porcie: nasz serwer, serwer w trakcie startu, obcy serwer czy nikt. */
  async probe(port) {
    if (!port) return "none";
    const client = new pg.Client({
      host: "127.0.0.1",
      port,
      user: "postgres",
      password: this.superPassword,
      database: "postgres",
      connectionTimeoutMillis: 3000,
    });
    client.on("error", () => {});
    try {
      await client.connect();
      await client.end();
      return "ours";
    } catch (err) {
      if (err.code === "57P03") return "starting";
      if (err.code === "28P01" || err.code === "28000") return "foreign";
      return "none";
    }
  }

  /**
   * Obsługa pliku postmaster.pid pozostałego po poprzednim uruchomieniu:
   * - proces nie istnieje → usuwamy plik,
   * - działa nasz "osierocony" serwer (np. po awarii aplikacji) → zatrzymujemy go,
   * - PID zajęty przez inny proces → usuwamy plik.
   */
  async handleExistingPidFile() {
    if (!fs.existsSync(this.pidFile)) return;
    const lines = fs.readFileSync(this.pidFile, "utf8").split(/\r?\n/);
    const pid = parseInt(lines[0], 10);
    const port = parseInt(lines[3], 10);
    log(`Znaleziono postmaster.pid (PID ${pid}, port ${port}) — sprawdzam poprzednią instancję bazy.`);
    if (!pid || !isProcessAlive(pid)) {
      log("Proces z postmaster.pid nie działa — usuwam nieaktualny plik.");
      fs.rmSync(this.pidFile, { force: true });
      return;
    }
    let state = await this.probe(port);
    for (let i = 0; i < 10 && state === "starting"; i++) {
      await sleep(1000);
      state = await this.probe(port);
    }
    if (state === "ours" || state === "starting") {
      log("Działa poprzednia instancja wbudowanej bazy (np. po nieoczekiwanym zamknięciu aplikacji) — zatrzymuję ją.");
      await this.stop();
    } else if (await isPostgresProcess(pid)) {
      log(`Proces PostgreSQL ${pid} nie odpowiada na porcie ${port} — próbuję go zatrzymać przez pg_ctl.`);
      await this.stop();
    } else {
      log(`PID ${pid} należy do innego programu — usuwam nieaktualny postmaster.pid.`);
      fs.rmSync(this.pidFile, { force: true });
      return;
    }
    if (fs.existsSync(this.pidFile) && isProcessAlive(pid)) {
      throw new StartupError(
        `Poprzednia instancja bazy danych (PID ${pid}) nadal działa i nie daje się zatrzymać. Uruchom ponownie komputer i spróbuj jeszcze raz.`,
        { step: "postgres", logName: PG_LOG },
      );
    }
  }

  async start(port) {
    this.checkBinaries();
    await this.handleExistingPidFile();
    this.writeConfig();
    rotate(PG_LOG);
    const args = ["start", "-D", this.dataDir, "-l", this.logFile, "-w", "-t", "120", "-o", `-p ${port}`];
    log("pg_ctl", args.join(" "));
    const r = await runProcess(this.bin("pg_ctl"), args, { env: this.env(), timeoutMs: 150_000 });
    log(`pg_ctl start zakończony (kod ${r.code}): ${r.output.trim()}`);
    if (r.code !== 0) {
      throw new StartupError("Nie udało się uruchomić wbudowanej bazy danych PostgreSQL.", {
        cause: new Error(r.output.trim() || `pg_ctl zakończył się kodem ${r.code}`),
        step: "postgres",
        logName: PG_LOG,
      });
    }
    this.port = port;
    for (let i = 0; i < 30; i++) {
      if ((await this.probe(port)) === "ours") return;
      await sleep(1000);
    }
    throw new StartupError("Baza danych uruchomiła się, ale nie przyjmuje połączeń.", { step: "postgres", logName: PG_LOG });
  }

  async stop() {
    if (!fs.existsSync(this.pidFile)) {
      this.port = null;
      return;
    }
    const ctl = this.bin("pg_ctl");
    let r = await runProcess(ctl, ["stop", "-D", this.dataDir, "-m", "fast", "-w", "-t", "60"], {
      env: this.env(),
      timeoutMs: 90_000,
    }).catch((err) => ({ code: -1, output: String(err) }));
    log(`pg_ctl stop (fast) — kod ${r.code}: ${r.output.trim()}`);
    if (r.code !== 0 && fs.existsSync(this.pidFile)) {
      r = await runProcess(ctl, ["stop", "-D", this.dataDir, "-m", "immediate", "-w", "-t", "30"], {
        env: this.env(),
        timeoutMs: 45_000,
      }).catch((err) => ({ code: -1, output: String(err) }));
      log(`pg_ctl stop (immediate) — kod ${r.code}: ${r.output.trim()}`);
    }
    this.port = null;
  }

  async connect(database = "postgres", user = "postgres", password = this.superPassword) {
    const client = new pg.Client({ host: "127.0.0.1", port: this.port, user, password, database, connectionTimeoutMillis: 10_000 });
    client.on("error", (err) => log("Błąd połączenia z bazą:", err.message));
    await client.connect();
    return client;
  }

  /** Tworzy (lub aktualizuje hasło) roli aplikacji i bazę aplikacji. */
  async ensureAppDatabase({ dbName, dbUser, dbPassword }) {
    const c = await this.connect("postgres");
    try {
      const role = await c.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [dbUser]);
      const verb = role.rowCount ? "ALTER" : "CREATE";
      await c.query(`${verb} ROLE ${c.escapeIdentifier(dbUser)} LOGIN PASSWORD ${c.escapeLiteral(dbPassword)}`);
      const db = await c.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
      if (!db.rowCount) {
        log(`Tworzę bazę danych "${dbName}".`);
        await c.query(`CREATE DATABASE ${c.escapeIdentifier(dbName)} OWNER ${c.escapeIdentifier(dbUser)} ENCODING 'UTF8' TEMPLATE template0`);
      }
    } finally {
      await c.end();
    }
    // unaccent: wyszukiwarka normalizuje polskie znaki (search_unaccent). Tworzymy je jako
    // superużytkownik — aplikacja (właściciel bazy) tylko z niego korzysta.
    const a = await this.connect(dbName);
    try {
      await a.query("CREATE EXTENSION IF NOT EXISTS unaccent");
    } catch (err) {
      log("Nie udało się utworzyć rozszerzenia unaccent (wyszukiwanie zadziała bez niego):", err.message);
    } finally {
      await a.end();
    }
  }
}
