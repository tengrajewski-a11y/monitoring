// Wbudowany serwer Next.js (output: "standalone") uruchamiany jako proces potomny Electrona
// w trybie Node (ELECTRON_RUN_AS_NODE=1) — bez osobnej instalacji Node.js.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { log, openLogStream, tailLog } from "./log.mjs";
import { httpRequest, sleep, StartupError } from "./util.mjs";

const SERVER_LOG = "server.log";
const START_TIMEOUT_MS = 180_000;

export class NextServer {
  constructor({ serverDir }) {
    this.serverDir = serverDir;
    this.child = null;
    this.port = null;
    this.exitInfo = null;
  }

  get url() {
    return `http://127.0.0.1:${this.port}`;
  }

  checkFiles() {
    for (const f of ["server-runner.cjs", "server.js", path.join(".next", "BUILD_ID")]) {
      const p = path.join(this.serverDir, f);
      if (!fs.existsSync(p)) {
        throw new StartupError(`Brak pliku serwera aplikacji w instalacji: ${p}. Zainstaluj aplikację ponownie.`, {
          step: "server",
        });
      }
    }
  }

  async start(port, extraEnv) {
    this.checkFiles();
    this.port = port;
    this.exitInfo = null;
    const out = openLogStream(SERVER_LOG);
    out.write(`\n=== start serwera ${new Date().toISOString()} (port ${port}) ===\n`);
    const env = {
      ...process.env,
      ...extraEnv,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      NEXT_TELEMETRY_DISABLED: "1",
      OMNITORING_PARENT_PID: String(process.pid),
    };
    // Nie przekazujemy serwerowi opcji Node/Electrona z otoczenia (np. --inspect z testów).
    delete env.NODE_OPTIONS;
    delete env.ELECTRON_ENABLE_LOGGING;
    const runner = path.join(this.serverDir, "server-runner.cjs");
    log(`Uruchamiam serwer aplikacji: ${runner} (port ${port})`);
    const child = spawn(process.execPath, [runner], {
      cwd: this.serverDir,
      env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    this.child = child;
    child.stdout.on("data", (d) => out.write(d));
    child.stderr.on("data", (d) => out.write(d));
    child.on("error", (err) => {
      log("Błąd procesu serwera:", err);
      out.write(`[błąd procesu] ${err.stack || err}\n`);
    });
    child.on("exit", (code, signal) => {
      this.exitInfo = { code, signal };
      out.write(`=== serwer zakończony (kod ${code}, sygnał ${signal}) ===\n`);
      out.end();
      if (this.child === child) this.child = null;
      log(`Serwer aplikacji zakończył działanie (kod ${code}, sygnał ${signal}).`);
      this.onExit?.({ code, signal });
    });

    // 1) /api/health musi zwrócić {ok: true} (serwer działa i widzi bazę),
    // 2) strona logowania musi się wyrenderować (wyłapuje błędy 500 zanim zobaczy je użytkownik).
    const deadline = Date.now() + START_TIMEOUT_MS;
    let lastError = null;
    while (Date.now() < deadline) {
      if (this.exitInfo) {
        throw new StartupError("Serwer aplikacji zakończył działanie zaraz po uruchomieniu.", {
          cause: new Error(
            `kod wyjścia ${this.exitInfo.code}, sygnał ${this.exitInfo.signal}\n\n${tailLog(SERVER_LOG, 30)}`,
          ),
          step: "server",
          logName: SERVER_LOG,
        });
      }
      try {
        const health = await httpRequest(`${this.url}/api/health`, { timeoutMs: 10_000 });
        let body = null;
        try {
          body = JSON.parse(health.body);
        } catch {
          body = null;
        }
        if (health.status === 200 && body?.ok === true) {
          const login = await httpRequest(`${this.url}/login`, { timeoutMs: 30_000 });
          if (login.status !== 200) {
            throw new StartupError(`Serwer aplikacji odpowiada błędem na stronie logowania (HTTP ${login.status}).`, {
              cause: new Error(`GET /login → HTTP ${login.status}\n${login.body.slice(0, 2000)}`),
              step: "server",
              logName: SERVER_LOG,
            });
          }
          log(`Serwer aplikacji gotowy: ${this.url} (wersja ${body.version ?? "?"})`);
          return;
        }
        lastError = new Error(`GET /api/health → HTTP ${health.status} ${health.body.slice(0, 300)}`);
      } catch (err) {
        if (err instanceof StartupError) throw err;
        lastError = err;
      }
      await sleep(500);
    }
    throw new StartupError(`Serwer aplikacji nie odpowiedział w ciągu ${START_TIMEOUT_MS / 60_000} minut.`, {
      cause: lastError,
      step: "server",
      logName: SERVER_LOG,
    });
  }

  async stop() {
    const child = this.child;
    if (!child) return;
    this.onExit = null;
    log("Zatrzymuję serwer aplikacji...");
    const exited = new Promise((resolve) => child.once("exit", resolve));
    try {
      child.kill();
    } catch {
      // ignorujemy
    }
    const ok = await Promise.race([exited.then(() => true), sleep(5000).then(() => false)]);
    if (!ok) {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignorujemy
      }
      await Promise.race([exited, sleep(2000)]);
    }
    this.child = null;
  }
}
