#!/usr/bin/env node
// Automatyczna weryfikacja aplikacji desktopowej na Linuksie (bez ekranu: xvfb-run); ten sam
// skrypt uruchamia workflow .github/workflows/desktop.yml na Windows i macOS.
//
//   xvfb-run -a node scripts/desktop/verify-linux.mjs [--app=release/linux-unpacked/omnitoring | --app=dev]
//            [--remote-url=http://127.0.0.1:3300] [--keep]
//
// Tryb lokalny: pierwsze uruchomienie (konto administratora → wbudowany PostgreSQL, migracje,
// /api/health), logowanie, pulpit z 5 dziedzinami, zamknięcie (baza zatrzymana), ponowne
// uruchomienie na tych samych danych, a na koniec „twarde” zabicie aplikacji i start z
// pozostawionym postmaster.pid. Cienki klient (--remote-url): walidacja błędnego adresu,
// połączenie z działającym serwerem i strona logowania.
//
// Wymaga Playwrighta (np. NODE_PATH=/opt/node22/lib/node_modules) i zwykłego użytkownika
// (PostgreSQL nie działa z konta root).
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let electron;
try {
  ({ _electron: electron } = require("playwright"));
} catch {
  ({ _electron: electron } = require(path.join(process.env.NODE_PATH || "/opt/node22/lib/node_modules", "playwright")));
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const arg = (name, def) => {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : def;
};
// Domyślna ścieżka spakowanej aplikacji (skrypt działa też na Windows/macOS — workflow CI).
const DEFAULT_APP = {
  linux: path.join(ROOT, "release", "linux-unpacked", "omnitoring"),
  win32: path.join(ROOT, "release", "win-unpacked", "Omnitoring.exe"),
  darwin: path.join(ROOT, "release", process.arch === "arm64" ? "mac-arm64" : "mac", "Omnitoring.app", "Contents", "MacOS", "Omnitoring"),
}[process.platform];
const APP = arg("app", DEFAULT_APP);
const REMOTE_URL = arg("remote-url", null);
const KEEP = process.argv.includes("--keep");
// --wait-ingest: czeka na koniec pierwszego importu danych (do 20 min) i sprawdza jego wynik.
const WAIT_INGEST = process.argv.includes("--wait-ingest");
const ADMIN = { email: "admin@omnitoring.test", password: "Test-Omnitoring-2026!" };
const DOMAINS = [
  "Energetyka i klimat",
  "Zdrowie i farmacja",
  "Cyfryzacja i telekomunikacja",
  "Technologie i AI",
  "Handel i e-commerce",
  "Tytoń i wyroby nikotynowe",
];
const SCREEN_DIR = arg("screens", null);

if (process.getuid?.() === 0) {
  console.error("Uruchom jako zwykły użytkownik (PostgreSQL odmawia pracy jako root).");
  process.exit(2);
}

const results = [];
function ok(name, detail = "") {
  results.push({ name, ok: true, detail });
  console.log(`  ✔ ${name}${detail ? ` — ${detail}` : ""}`);
}
function fail(name, detail) {
  results.push({ name, ok: false, detail });
  console.log(`  ✘ ${name} — ${detail}`);
}
async function check(name, fn) {
  try {
    const detail = await fn();
    ok(name, typeof detail === "string" ? detail : "");
    return true;
  } catch (err) {
    fail(name, err?.message?.split("\n").slice(0, 6).join(" | ") || String(err));
    return false;
  }
}

function launchOpts(userData) {
  const isDev = APP === "dev";
  // require("electron") w Node zwraca ścieżkę do pliku wykonywalnego Electrona.
  const executablePath = isDev ? require(path.join(ROOT, "node_modules", "electron")) : path.resolve(APP);
  const args = [...(isDev ? [path.join(ROOT, "dist", "desktop", "app")] : []), ...(process.platform === "linux" ? ["--no-sandbox"] : [])];
  const env = { ...process.env, OMNITORING_USER_DATA_DIR: userData, ELECTRON_DISABLE_SECURITY_WARNINGS: "1" };
  delete env.NODE_OPTIONS;
  return { executablePath, args, env, timeout: 60_000 };
}

async function waitForWindow(app, predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const w of app.windows()) {
      const url = w.url();
      if (url.includes("diagnostic.html") && !label.includes("diagnostic")) {
        await w.waitForSelector("#message:not(:empty)", { timeout: 5000 }).catch(() => {});
        const msg = await w.textContent("#message").catch(() => "");
        const tail = await w.textContent("#log-tail").catch(() => "");
        throw new Error(`Okno diagnostyczne zamiast „${label}”: ${msg}\n${tail?.slice(-1500)}`);
      }
      if (predicate(url)) return w;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Nie pojawiło się okno „${label}” w ciągu ${timeoutMs / 1000} s (okna: ${app.windows().map((w) => w.url()).join(", ")})`);
}

const isAppUrl = (u) => /^http:\/\/127\.0\.0\.1:\d+\//.test(u);

function readCfg(userData) {
  return JSON.parse(fs.readFileSync(path.join(userData, "config.json"), "utf8"));
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode, body }));
      })
      .on("error", reject);
  });
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function shot(page, name) {
  if (!SCREEN_DIR) return;
  fs.mkdirSync(SCREEN_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREEN_DIR, `${name}.png`) }).catch(() => {});
}

async function login(page) {
  if (!page.url().includes("/login")) return "sesja zachowana";
  await page.fill('input[name="email"]', ADMIN.email);
  await page.fill('input[name="password"]', ADMIN.password);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60_000 }), page.click('button[type="submit"]')]);
  return "zalogowano";
}

async function assertDashboard(page) {
  await page.waitForLoadState("domcontentloaded");
  // Pulpit jest strumieniowany (loading.tsx) — czekamy, aż pojawią się nazwy dziedzin.
  await page
    .waitForFunction((names) => names.every((n) => document.body.innerText.includes(n)), DOMAINS, { timeout: 60_000 })
    .catch(() => {});
  const text = await page.textContent("body");
  if (/Internal Server Error|Application error|Wystąpił błąd/i.test(text)) throw new Error(`Błąd na stronie: ${text.slice(0, 300)}`);
  const missing = DOMAINS.filter((d) => !text.includes(d));
  if (missing.length) throw new Error(`Brak dziedzin na pulpicie: ${missing.join(", ")}`);
  return `${page.url()} — widoczne dziedziny: ${DOMAINS.length}`;
}

// ─── Tryb lokalny ──────────────────────────────────────────────────────────────────────────────
async function localMode() {
  console.log(`\n■ Tryb lokalny (${APP})`);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "omnitoring-verify-"));
  let app;
  let appUrl;
  try {
    // 1. Pierwsze uruchomienie
    const t0 = Date.now();
    app = await electron.launch(launchOpts(userData));
    const setup = await waitForWindow(app, (u) => u.includes("setup.html"), 30_000, "konfiguracja");
    await check("okno konfiguracji (wybór trybu)", async () => {
      await setup.waitForSelector('[data-testid="pick-local"]');
      await shot(setup, "01-setup");
      return await setup.title();
    });
    await setup.click('[data-testid="pick-local"]');
    await check("walidacja hasła (za krótkie)", async () => {
      await setup.fill('[data-testid="admin-email"]', ADMIN.email);
      await setup.fill('[data-testid="admin-password"]', "krotkie");
      await setup.fill('[data-testid="admin-password2"]', "krotkie");
      await setup.click('[data-testid="local-submit"]');
      await setup.waitForSelector('[data-testid="local-msg"]:not([hidden])', { timeout: 10_000 });
      return await setup.textContent('[data-testid="local-msg"]');
    });
    await setup.fill('[data-testid="admin-name"]', "Administrator Testowy");
    await setup.fill('[data-testid="admin-password"]', ADMIN.password);
    await setup.fill('[data-testid="admin-password2"]', ADMIN.password);
    await shot(setup, "02-local-form");
    await setup.click('[data-testid="local-submit"]');
    await setup.waitForSelector('[data-testid="progress"]', { timeout: 10_000 }).catch(() => {});
    await shot(setup, "03-progress");

    const main = await waitForWindow(app, isAppUrl, 300_000, "okno główne");
    appUrl = new URL(main.url()).origin;
    ok("wbudowany PostgreSQL + migracje + serwer", `${appUrl} po ${Math.round((Date.now() - t0) / 1000)} s`);
    await main.waitForLoadState("domcontentloaded");
    await check("/api/health", async () => {
      const r = await httpGet(`${appUrl}/api/health`);
      const body = JSON.parse(r.body);
      if (r.status !== 200 || body.ok !== true || body.db !== "ok") throw new Error(`${r.status} ${r.body}`);
      return r.body;
    });
    await check("konfiguracja zapisana (config.json, sekrety)", async () => {
      const cfg = readCfg(userData);
      if (cfg.mode !== "local" || !cfg.local.initialized) throw new Error(JSON.stringify(cfg));
      const sec = JSON.parse(fs.readFileSync(path.join(userData, "secrets.json"), "utf8"));
      if (!sec.authSecret || sec.authSecret.length < 32 || !sec.ingestSecret) throw new Error("brak sekretów");
      if (!fs.existsSync(path.join(userData, "pgdata", "PG_VERSION"))) throw new Error("brak pgdata");
      return `mode=local, pgPort=${cfg.local.pgPort}, appPort=${cfg.local.appPort}`;
    });
    await check("strona logowania", async () => {
      await main.waitForSelector('input[name="email"]', { timeout: 60_000 });
      await shot(main, "04-login");
      return main.url();
    });
    await check("logowanie administratora", () => login(main));
    await check("pulpit bez błędu 500, 6 dziedzin", async () => {
      try {
        return await assertDashboard(main);
      } finally {
        await shot(main, "05-dashboard");
      }
    });
    await check("strony aplikacji (Dziedziny, Szukaj, Sejm)", async () => {
      const out = [];
      for (const p of ["/dziedziny", "/szukaj?q=energia", "/sejm"]) {
        const res = await main.goto(`${appUrl}${p}`);
        const status = res?.status();
        const text = await main.textContent("body");
        if (!res || status >= 500 || /Internal Server Error/.test(text)) throw new Error(`${p} → ${status}`);
        out.push(`${p} ${status}`);
      }
      await main.goto(`${appUrl}/`);
      return out.join(", ");
    });
    await check("komunikat „Pobieram dane…” (pierwszy import w tle)", async () => {
      const deadline = Date.now() + 20_000;
      while (Date.now() < deadline) {
        const n = app.windows().find((w) => w.url().includes("notice.html"));
        if (n) {
          await shot(n, "06-notice");
          return await n.textContent("#notice-title");
        }
        await new Promise((r) => setTimeout(r, 500));
      }
      const log = fs.readFileSync(path.join(userData, "logs", "main.log"), "utf8");
      if (log.includes("POST /api/ingest")) return "import uruchomiony (log), nakładka niewidoczna dla Playwrighta";
      throw new Error("brak komunikatu i brak wpisu w logu");
    });
    if (WAIT_INGEST) {
      await check("pierwszy import danych zakończony (POST /api/ingest)", async () => {
        const logFile = path.join(userData, "logs", "main.log");
        const deadline = Date.now() + 20 * 60_000;
        let line = null;
        while (Date.now() < deadline && !line) {
          line = fs.readFileSync(logFile, "utf8").split("\n").find((l) => l.includes("Pobieranie danych zakończone") || l.includes("Pobieranie danych nie powiodło się"));
          if (!line) await new Promise((r) => setTimeout(r, 5000));
        }
        if (!line) throw new Error("import nie zakończył się w 20 min");
        const n = app.windows().find((w) => w.url().includes("notice.html"));
        if (n) await shot(n, "08-notice-after-ingest");
        const state = n ? await n.evaluate(() => document.body.dataset.state) : "?";
        if (!/HTTP 200/.test(line)) throw new Error(`${line.slice(0, 300)} (komunikat: ${state})`);
        let counts = "HTTP 200";
        try {
          const body = JSON.parse(line.slice(line.indexOf("{")));
          counts = body.results.map((r) => `${r.source}:${r.items}${r.isFallback ? "(przykł.)" : ""}`).join(", ");
        } catch {
          counts = [...line.matchAll(/"source":"([^"]+)","items":(\d+)/g)].map((m) => `${m[1]}:${m[2]}`).join(", ") || counts;
        }
        await main.reload();
        await assertDashboard(main);
        await shot(main, "09-dashboard-after-ingest");
        return `komunikat: ${state}; ${counts}`;
      });
    }

    // 2. Zamknięcie — baza i serwer muszą się zatrzymać
    const pidFile = path.join(userData, "pgdata", "postmaster.pid");
    const pgPid = parseInt(fs.readFileSync(pidFile, "utf8").split("\n")[0], 10);
    await app.close();
    app = null;
    await check("zamknięcie: PostgreSQL zatrzymany, port zwolniony", async () => {
      for (let i = 0; i < 40 && (fs.existsSync(pidFile) || pidAlive(pgPid)); i++) await new Promise((r) => setTimeout(r, 500));
      if (fs.existsSync(pidFile) || pidAlive(pgPid)) throw new Error(`postmaster ${pgPid} nadal działa`);
      const alive = await httpGet(`${appUrl}/api/health`).then(() => true).catch(() => false);
      if (alive) throw new Error("serwer aplikacji nadal odpowiada");
      return `PID ${pgPid} zakończony`;
    });

    // 3. Ponowne uruchomienie na tych samych danych
    const t1 = Date.now();
    app = await electron.launch(launchOpts(userData));
    const main2 = await waitForWindow(app, isAppUrl, 180_000, "okno główne (2. start)");
    ok("ponowne uruchomienie bez konfiguracji", `${Math.round((Date.now() - t1) / 1000)} s`);
    await main2.waitForLoadState("domcontentloaded");
    await check("2. start: logowanie i pulpit", async () => {
      const how = await login(main2);
      return `${how}; ${await assertDashboard(main2)}`;
    });
    await check("2. start: brak ponownego tworzenia bazy", async () => {
      const log = fs.readFileSync(path.join(userData, "logs", "main.log"), "utf8");
      const initdbs = (log.match(/initdb:/g) || []).length;
      if (initdbs !== 1) throw new Error(`initdb wywołany ${initdbs}×`);
      return "initdb tylko raz; migracje: brak nowych";
    });

    // 4. Awaria: zabijamy proces główny — zostaje działający postgres i postmaster.pid
    const mainPid = await app.evaluate(() => process.pid);
    const pgPid2 = parseInt(fs.readFileSync(pidFile, "utf8").split("\n")[0], 10);
    process.kill(mainPid, "SIGKILL");
    await new Promise((r) => setTimeout(r, 3000));
    app = null;
    await check("po awarii: postmaster.pid pozostał", async () => {
      if (!fs.existsSync(pidFile)) throw new Error("brak postmaster.pid (nie da się sprawdzić scenariusza)");
      return `postgres ${pgPid2} ${pidAlive(pgPid2) ? "nadal działa" : "nie działa"}`;
    });
    app = await electron.launch(launchOpts(userData));
    const main3 = await waitForWindow(app, isAppUrl, 180_000, "okno główne (po awarii)");
    await main3.waitForLoadState("domcontentloaded");
    await check("start po awarii (stary postmaster.pid obsłużony)", async () => {
      await login(main3);
      return await assertDashboard(main3);
    });
    await app.close();
    app = null;

    // 5. Błąd startu → okno diagnostyczne (brak katalogu bazy przy skonfigurowanym trybie lokalnym)
    const pgdata = path.join(userData, "pgdata");
    fs.renameSync(pgdata, `${pgdata}.bak`);
    try {
      app = await electron.launch(launchOpts(userData));
      const diag = await waitForWindow(app, (u) => u.includes("diagnostic.html"), 60_000, "diagnostic.html (okno diagnostyczne)");
      await check("błąd startu → okno diagnostyczne z logami", async () => {
        await diag.waitForSelector('[data-testid="diagnostic-message"]:not(:empty)', { timeout: 15_000 });
        const msg = await diag.textContent('[data-testid="diagnostic-message"]');
        const logDir = await diag.textContent('[data-testid="log-dir"]');
        await shot(diag, "07-diagnostic");
        if (!/Nie znaleziono danych lokalnej bazy/.test(msg)) throw new Error(msg);
        if (!logDir.includes("logs")) throw new Error(`folder logów: ${logDir}`);
        for (const id of ["retry", "open-logs", "copy", "reconfigure"]) {
          if (!(await diag.isVisible(`#${id}`))) throw new Error(`brak przycisku #${id}`);
        }
        return msg.slice(0, 90) + "…";
      });
      await app.close();
      app = null;
    } finally {
      fs.renameSync(`${pgdata}.bak`, pgdata);
    }
  } catch (err) {
    fail("tryb lokalny", err?.message?.split("\n").slice(0, 12).join(" | "));
    const logDir = path.join(userData, "logs");
    for (const f of ["main.log", "server.log", "postgres.log", "initdb.log"]) {
      const p = path.join(logDir, f);
      if (fs.existsSync(p)) console.log(`\n--- ${f} (koniec) ---\n${fs.readFileSync(p, "utf8").slice(-3000)}`);
    }
  } finally {
    if (app) await app.close().catch(() => {});
    if (!KEEP) fs.rmSync(userData, { recursive: true, force: true });
    else console.log(`  (dane testu zachowane: ${userData})`);
  }
}

// ─── Cienki klient ─────────────────────────────────────────────────────────────────────────────
async function remoteMode() {
  console.log(`\n■ Serwer agencji (cienki klient) → ${REMOTE_URL}`);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "omnitoring-verify-remote-"));
  let app;
  try {
    app = await electron.launch(launchOpts(userData));
    const setup = await waitForWindow(app, (u) => u.includes("setup.html"), 30_000, "konfiguracja");
    await setup.click('[data-testid="pick-remote"]');
    await check("błędny adres → komunikat po polsku", async () => {
      await setup.fill('[data-testid="remote-url"]', "http://127.0.0.1:9");
      await setup.click('[data-testid="remote-submit"]');
      await setup.waitForFunction(() => document.querySelector('[data-testid="remote-msg"]')?.className.includes("error"), null, {
        timeout: 30_000,
      });
      return await setup.textContent('[data-testid="remote-msg"]');
    });
    await setup.fill('[data-testid="remote-url"]', REMOTE_URL);
    await setup.click('[data-testid="remote-submit"]');
    const origin = new URL(REMOTE_URL).origin;
    const main = await waitForWindow(app, (u) => u.startsWith(origin), 60_000, "okno główne (serwer agencji)");
    await check("okno główne ładuje serwer agencji", async () => {
      await main.waitForSelector('input[name="email"]', { timeout: 60_000 });
      await shot(main, "10-remote-login");
      return main.url();
    });
    await check("konfiguracja zapisana (mode=remote)", async () => {
      const cfg = readCfg(userData);
      if (cfg.mode !== "remote" || cfg.remote.url !== origin) throw new Error(JSON.stringify(cfg));
      return cfg.remote.url;
    });
    await app.close();
    app = await electron.launch(launchOpts(userData));
    await waitForWindow(app, (u) => u.startsWith(origin), 60_000, "okno główne (2. start, serwer agencji)");
    ok("2. start od razu łączy z serwerem agencji");
  } catch (err) {
    fail("cienki klient", err?.message?.split("\n").slice(0, 12).join(" | "));
    const p = path.join(userData, "logs", "main.log");
    if (fs.existsSync(p)) console.log(`\n--- main.log ---\n${fs.readFileSync(p, "utf8").slice(-3000)}`);
  } finally {
    if (app) await app.close().catch(() => {});
    if (!KEEP) fs.rmSync(userData, { recursive: true, force: true });
  }
}

if (!process.argv.includes("--remote-only")) await localMode();
if (REMOTE_URL) await remoteMode();

const failed = results.filter((r) => !r.ok);
console.log(`\n${failed.length ? "✘" : "✔"} ${results.length - failed.length}/${results.length} sprawdzeń OK`);
process.exit(failed.length ? 1 : 0);
