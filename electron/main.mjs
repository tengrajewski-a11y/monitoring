// Omnitoring — proces główny aplikacji desktopowej (Electron).
//
// Dwa tryby pracy (wybierane przy pierwszym uruchomieniu, zmiana: menu Aplikacja → Zmień tryb pracy):
//  - "remote": cienki klient — okno ładuje aplikację z serwera agencji (VPS),
//  - "local":  wbudowany PostgreSQL + wbudowany serwer Next.js na 127.0.0.1.
// Konfiguracja: userData/config.json, sekrety: userData/secrets.json, logi: userData/logs/.
//
// Plik jest pakowany przez esbuild (scripts/desktop/build.mjs) do dist/desktop/app/main.cjs —
// dlatego może importować moduły TypeScript z src/lib (dziedziny, polityka haseł).
import os from "node:os";
import path from "node:path";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, session, shell, WebContentsView } from "electron";
import { loadConfig, saveConfig } from "./lib/config.mjs";
import { runIngest, startLocalServices } from "./lib/local-mode.mjs";
import { getLogDir, initLogs, log, tailLog } from "./lib/log.mjs";
import { probeServer } from "./lib/remote.mjs";
import { checkPasswordPolicy, DOMAIN_COUNT } from "./lib/seed.mjs";
import { sleep, StartupError } from "./lib/util.mjs";

const APP_NAME = "Omnitoring";
const APP_ID = "pl.trinitytrust.omnitoring";
const isMac = process.platform === "darwin";
const APP_DIR = __dirname; // dist/desktop/app (dev) albo resources/app.asar (spakowana aplikacja)
const UI_DIR = path.join(APP_DIR, "ui");

// --- Ścieżki --------------------------------------------------------------------------------
app.setName(APP_NAME);
if (process.platform === "win32") app.setAppUserModelId(APP_ID);
if (process.env.OMNITORING_USER_DATA_DIR) {
  app.setPath("userData", path.resolve(process.env.OMNITORING_USER_DATA_DIR));
} else if (!app.isPackaged) {
  app.setPath("userData", path.join(app.getPath("appData"), `${APP_NAME} (dev)`));
}
const userData = app.getPath("userData");
initLogs(path.join(userData, "logs"));

function resourcePaths() {
  // Spakowana aplikacja: <resources>/{server,migrations,pg}; tryb deweloperski: dist/desktop/...
  const root = app.isPackaged ? process.resourcesPath : path.resolve(APP_DIR, "..");
  return {
    serverDir: path.join(root, "server"),
    migrationsDir: path.join(root, "migrations"),
    pgDir: app.isPackaged ? path.join(root, "pg") : path.join(root, "pg", `${process.platform}-${process.arch}`),
  };
}

/** Wbudowany PostgreSQL wymaga macOS 12+ (binaria zbudowane z minimalną wersją 12.0). */
function localModeWarning() {
  if (isMac && parseInt(os.release(), 10) < 21) {
    return "Ten Mac ma system starszy niż macOS 12 — wbudowana baza danych może się nie uruchomić. Zalecamy tryb „Serwer agencji”.";
  }
  return null;
}

// --- Stan -----------------------------------------------------------------------------------
let cfg = loadConfig(userData);
let mainWindow = null;
let setupWindow = null;
let loadingWindow = null;
let diagWindow = null;
let noticeView = null;
let localServices = null;
let lastFailure = null;
let busy = false;
let shutdownDone = false;
let shuttingDown = false;

log(`=== ${APP_NAME} ${app.getVersion()} (Electron ${process.versions.electron}, ${process.platform} ${process.arch}, ${os.release()}) ===`);
log(`userData: ${userData}`);

if (!app.requestSingleInstanceLock()) {
  log("Aplikacja jest już uruchomiona — przełączam na istniejące okno.");
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = [diagWindow, setupWindow, mainWindow, loadingWindow].find((w) => w && !w.isDestroyed());
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    buildMenu();
    boot();
  });
}

function saveCfg() {
  try {
    saveConfig(userData, cfg);
  } catch (err) {
    log("Nie udało się zapisać konfiguracji:", err);
  }
}

function boot() {
  cfg = loadConfig(userData);
  if (cfg.mode === "remote" && cfg.remote.url) return startRemote(cfg.remote.url);
  if (cfg.mode === "local" && cfg.local.initialized) return startLocal({ admin: null });
  return openSetup();
}

// --- Okna pomocnicze (wybór trybu, postęp, diagnostyka) -------------------------------------
function uiWindow({ file, width, height, title, query, resizable = true }) {
  const win = new BrowserWindow({
    width,
    height,
    minWidth: Math.min(width, 520),
    minHeight: Math.min(height, 360),
    title,
    show: false,
    resizable,
    maximizable: false,
    autoHideMenuBar: true,
    backgroundColor: "#f7f8fb",
    webPreferences: {
      preload: path.join(APP_DIR, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.once("ready-to-show", () => win.show());
  win.loadFile(path.join(UI_DIR, file), query ? { query } : undefined);
  return win;
}

function openSetup() {
  if (setupWindow && !setupWindow.isDestroyed()) {
    setupWindow.show();
    setupWindow.focus();
    return setupWindow;
  }
  setupWindow = uiWindow({ file: "setup.html", width: 880, height: 760, title: `${APP_NAME} — konfiguracja` });
  setupWindow.on("closed", () => {
    setupWindow = null;
  });
  return setupWindow;
}

function openLoading() {
  if (loadingWindow && !loadingWindow.isDestroyed()) return loadingWindow;
  loadingWindow = uiWindow({ file: "loading.html", width: 560, height: 380, title: APP_NAME, resizable: false });
  loadingWindow.on("closed", () => {
    loadingWindow = null;
  });
  return loadingWindow;
}

function closeWindow(win) {
  if (win && !win.isDestroyed()) win.destroy();
}

function showDiagnostic(failure) {
  lastFailure = failure;
  log(`Okno diagnostyczne: ${failure.title} — ${failure.message}`);
  const prev = diagWindow;
  diagWindow = uiWindow({ file: "diagnostic.html", width: 860, height: 720, title: `${APP_NAME} — problem z uruchomieniem` });
  const win = diagWindow;
  win.on("closed", () => {
    if (diagWindow === win) diagWindow = null;
  });
  closeWindow(prev);
  closeWindow(setupWindow);
  closeWindow(loadingWindow);
}

function failureFromError(err, context) {
  const isStartup = err instanceof StartupError;
  const message = isStartup ? err.message : `Wystąpił nieoczekiwany błąd: ${err?.message || err}`;
  const technical = [
    isStartup && err.cause ? err.cause.stack || err.cause.message || String(err.cause) : null,
    !isStartup ? err?.stack : null,
  ]
    .filter(Boolean)
    .join("\n\n");
  const logName = (isStartup && err.logName) || "main.log";
  return {
    context,
    title: "Nie udało się uruchomić aplikacji",
    message,
    technical,
    step: isStartup ? err.step : undefined,
    logDir: getLogDir(),
    logName,
    logTail: tailLog(logName, 40),
    mainTail: logName === "main.log" ? "" : tailLog("main.log", 25),
    version: app.getVersion(),
    platform: `${process.platform} ${process.arch} (${os.release()}), Electron ${process.versions.electron}`,
    userData,
  };
}

// --- Okno główne ------------------------------------------------------------------------------
function openExternalSafe(url) {
  try {
    const u = new URL(url);
    if (["http:", "https:", "mailto:"].includes(u.protocol)) shell.openExternal(u.toString());
  } catch {
    // niepoprawny adres — ignorujemy
  }
}

function hardenSession(partition) {
  const ses = session.fromPartition(partition);
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(["clipboard-sanitized-write", "fullscreen"].includes(permission));
  });
  return ses;
}

function openMainWindow({ url, partition, label }) {
  hardenSession(partition);
  const origin = new URL(url).origin;
  const win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: APP_NAME,
    backgroundColor: "#f7f8fb",
    webPreferences: {
      partition,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  const sameOrigin = (target) => {
    try {
      return new URL(target).origin === origin;
    } catch {
      return false;
    }
  };
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (sameOrigin(target)) return { action: "allow" };
    openExternalSafe(target);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, target) => {
    if (!sameOrigin(target)) {
      e.preventDefault();
      openExternalSafe(target);
    }
  });
  win.webContents.on("render-process-gone", (_e, details) => log("Proces okna zakończył się:", details));
  win.on("page-title-updated", (e, title) => {
    e.preventDefault();
    win.setTitle(`${title} — ${label}`);
  });
  win.once("ready-to-show", () => win.show());
  win.on("resize", () => positionNotice());
  win.on("closed", () => {
    if (mainWindow === win) {
      mainWindow = null;
      noticeView = null;
    }
  });
  const prev = mainWindow;
  mainWindow = win;
  noticeView = null;
  closeWindow(prev);
  win.loadURL(url);
  return win;
}

// --- Komunikat „Pobieram dane…” (nakładka w prawym dolnym rogu okna głównego) ----------------
const NOTICE_W = 380;
const NOTICE_H = 118;

function positionNotice() {
  if (!noticeView || !mainWindow || mainWindow.isDestroyed()) return;
  const [w, h] = mainWindow.getContentSize();
  noticeView.setBounds({ x: Math.max(0, w - NOTICE_W - 16), y: Math.max(0, h - NOTICE_H - 16), width: NOTICE_W, height: NOTICE_H });
}

function showNotice(state) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!noticeView) {
    noticeView = new WebContentsView({
      webPreferences: {
        preload: path.join(APP_DIR, "preload.cjs"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    noticeView.setBackgroundColor("#00000000");
    noticeView.webContents.on("will-navigate", (e) => e.preventDefault());
    mainWindow.contentView.addChildView(noticeView);
    positionNotice();
    noticeView.webContents.loadFile(path.join(UI_DIR, "notice.html"), { query: { state } });
  } else {
    noticeView.webContents.send("omni:notice", state);
  }
}

function hideNotice() {
  if (noticeView && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.contentView.removeChildView(noticeView);
    noticeView.webContents.close();
  }
  noticeView = null;
}

// --- Tryb "Serwer agencji" ------------------------------------------------------------------
function startRemote(url) {
  log(`Tryb: serwer agencji (${url})`);
  const win = openMainWindow({ url, partition: "persist:remote", label: new URL(url).host });
  win.webContents.on("did-fail-load", (_e, code, desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = przerwane (np. przekierowanie)
    log(`Nie udało się wczytać ${validatedURL}: ${desc} (${code})`);
    win.hide();
    showDiagnostic({
      ...failureFromError(new StartupError(`Nie udało się połączyć z serwerem agencji ${url}.`), "remote"),
      title: "Brak połączenia z serwerem agencji",
      technical: `${desc} (kod ${code})\n${validatedURL}`,
      url,
    });
  });
  closeWindow(setupWindow);
  closeWindow(loadingWindow);
}

// --- Tryb lokalny ---------------------------------------------------------------------------
async function stopLocal() {
  if (!localServices) return;
  const svc = localServices;
  localServices = null;
  log("Zatrzymuję usługi trybu lokalnego...");
  await svc.stop();
  log("Usługi trybu lokalnego zatrzymane.");
}

async function startLocal({ admin, progressWindow }) {
  if (busy) return;
  busy = true;
  const progressWin = progressWindow || openLoading();
  const progress = (text) => {
    log(`[postęp] ${text}`);
    if (progressWin && !progressWin.isDestroyed()) progressWin.webContents.send("omni:progress", text);
  };
  try {
    const svc = await startLocalServices({ userData, paths: resourcePaths(), cfg, admin, progress });
    localServices = svc;
    cfg.mode = "local";
    saveCfg();
    svc.server.onExit = ({ code, signal }) => {
      if (shuttingDown || localServices !== svc) return;
      // Serwer padł w trakcie pracy — zatrzymujemy bazę i pokazujemy diagnostykę.
      localServices = null;
      svc.stop().catch(() => {});
      closeWindow(mainWindow);
      showDiagnostic(
        failureFromError(
          new StartupError("Serwer aplikacji nieoczekiwanie zakończył działanie.", {
            cause: new Error(`kod wyjścia ${code}, sygnał ${signal}`),
            step: "server",
            logName: "server.log",
          }),
          "local",
        ),
      );
    };
    openMainWindow({ url: `${svc.url}/`, partition: "persist:local", label: "ten komputer" });
    closeWindow(setupWindow);
    closeWindow(loadingWindow);
    if (svc.firstRun || process.env.OMNITORING_INGEST_ON_START === "1") initialIngest(svc);
  } catch (err) {
    log("Błąd uruchamiania trybu lokalnego:", err);
    saveCfg();
    showDiagnostic(failureFromError(err, "local"));
  } finally {
    busy = false;
  }
}

function initialIngest(svc) {
  mainWindow?.webContents.once("did-finish-load", () => showNotice("running"));
  if (mainWindow && !mainWindow.webContents.isLoading()) showNotice("running");
  runIngest(svc).then((res) => {
    if (localServices !== svc) return;
    showNotice(res.ok ? "done" : "error");
  });
}

// --- IPC (tylko dla naszych lokalnych okien UI) ----------------------------------------------
function fromUi(event) {
  const url = event.senderFrame?.url || "";
  if (!url.startsWith("file:")) throw new Error("Niedozwolone wywołanie.");
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

ipcMain.handle("omni:get-state", (e) => {
  fromUi(e);
  return {
    mode: cfg.mode,
    remoteUrl: cfg.remote.url,
    localInitialized: cfg.local.initialized,
    localRunning: Boolean(localServices),
    adminEmail: cfg.local.adminEmail,
    hasMainWindow: Boolean(mainWindow && !mainWindow.isDestroyed()),
    localWarning: localModeWarning(),
    domainCount: DOMAIN_COUNT,
    userData,
    logDir: getLogDir(),
    version: app.getVersion(),
    platform: process.platform,
  };
});

ipcMain.handle("omni:probe-remote", async (e, url) => {
  fromUi(e);
  return probeServer(url);
});

ipcMain.handle("omni:use-remote", async (e, rawUrl) => {
  fromUi(e);
  if (busy) return { ok: false, error: "Trwa uruchamianie — poczekaj chwilę." };
  const res = await probeServer(rawUrl);
  if (!res.ok) return res;
  await stopLocal();
  cfg.mode = "remote";
  cfg.remote.url = res.url;
  saveCfg();
  startRemote(res.url);
  return res;
});

ipcMain.handle("omni:use-local", async (e, form) => {
  fromUi(e);
  if (busy) return { ok: false, error: "Trwa uruchamianie — poczekaj chwilę." };
  if (localServices) {
    closeWindow(setupWindow);
    return { ok: true };
  }
  let admin = null;
  if (!cfg.local.initialized) {
    const email = String(form?.email || "").trim().toLowerCase();
    const password = String(form?.password || "");
    if (!EMAIL_RE.test(email) || email.length > 200) return { ok: false, error: "Podaj poprawny adres e-mail administratora." };
    const problem = checkPasswordPolicy(password);
    if (problem) return { ok: false, error: problem };
    if (password !== String(form?.password2 ?? password)) return { ok: false, error: "Hasła nie są identyczne." };
    admin = { email, password, name: String(form?.name || "").trim().slice(0, 100) || null };
  }
  const win = BrowserWindow.fromWebContents(e.sender);
  // Nie czekamy na zakończenie — postęp idzie zdarzeniami "omni:progress".
  startLocal({ admin, progressWindow: win });
  return { ok: true, started: true };
});

ipcMain.handle("omni:get-diagnostic", (e) => {
  fromUi(e);
  return lastFailure;
});

ipcMain.handle("omni:open-logs", async (e) => {
  fromUi(e);
  return shell.openPath(getLogDir());
});

ipcMain.handle("omni:copy", (e, text) => {
  fromUi(e);
  clipboard.writeText(String(text ?? ""));
  return true;
});

ipcMain.handle("omni:retry", async (e) => {
  fromUi(e);
  const failed = diagWindow;
  if (lastFailure?.context === "remote" && cfg.mode === "remote" && cfg.remote.url) {
    closeWindow(failed);
    startRemote(cfg.remote.url);
    return true;
  }
  if (cfg.mode === "local" && cfg.local.initialized) {
    openLoading();
    closeWindow(failed);
    await stopLocal();
    startLocal({ admin: null });
    return true;
  }
  openSetup();
  closeWindow(failed);
  return true;
});

ipcMain.handle("omni:reconfigure", (e) => {
  fromUi(e);
  const sender = BrowserWindow.fromWebContents(e.sender);
  openSetup();
  if (sender !== setupWindow) closeWindow(sender);
  return true;
});

ipcMain.handle("omni:notice-action", (e, action) => {
  fromUi(e);
  if (action === "reload" && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload();
  hideNotice();
  return true;
});

ipcMain.handle("omni:quit", (e) => {
  fromUi(e);
  app.quit();
  return true;
});

// --- Menu -----------------------------------------------------------------------------------
function showAbout() {
  const modeText =
    cfg.mode === "remote" ? `Serwer agencji: ${cfg.remote.url}` : cfg.mode === "local" ? "Ten komputer (tryb lokalny)" : "nie wybrano";
  dialog.showMessageBox({
    type: "info",
    title: "O aplikacji",
    message: `${APP_NAME} ${app.getVersion()}`,
    detail:
      `All Channels. One Intelligence.\nTrinity Trust Corporate Counsel\n\n` +
      `Tryb pracy: ${modeText}\nDane aplikacji: ${userData}\nLogi: ${getLogDir()}\n` +
      `Electron ${process.versions.electron}, ${process.platform} ${process.arch}`,
    buttons: ["OK"],
  });
}

function buildMenu() {
  const changeMode = { label: "Zmień tryb pracy / serwer…", click: () => openSetup() };
  const openLogs = { label: "Otwórz folder logów", click: () => shell.openPath(getLogDir()) };
  const openData = { label: "Otwórz folder danych", click: () => shell.openPath(userData) };
  const template = [
    ...(isMac
      ? [
          {
            label: APP_NAME,
            submenu: [
              { label: "O aplikacji", click: showAbout },
              { type: "separator" },
              changeMode,
              { type: "separator" },
              { role: "services", label: "Usługi" },
              { type: "separator" },
              { role: "hide", label: `Ukryj ${APP_NAME}` },
              { role: "hideOthers", label: "Ukryj pozostałe" },
              { role: "unhide", label: "Pokaż wszystkie" },
              { type: "separator" },
              { role: "quit", label: `Zakończ ${APP_NAME}` },
            ],
          },
        ]
      : []),
    {
      label: "Aplikacja",
      submenu: [
        changeMode,
        { type: "separator" },
        openLogs,
        openData,
        ...(isMac ? [] : [{ type: "separator" }, { role: "quit", label: "Zakończ" }]),
      ],
    },
    {
      label: "Edycja",
      submenu: [
        { role: "undo", label: "Cofnij" },
        { role: "redo", label: "Ponów" },
        { type: "separator" },
        { role: "cut", label: "Wytnij" },
        { role: "copy", label: "Kopiuj" },
        { role: "paste", label: "Wklej" },
        { role: "selectAll", label: "Zaznacz wszystko" },
      ],
    },
    {
      label: "Widok",
      submenu: [
        { role: "reload", label: "Odśwież" },
        { role: "forceReload", label: "Wymuś odświeżenie" },
        { role: "toggleDevTools", label: "Narzędzia deweloperskie" },
        { type: "separator" },
        { role: "resetZoom", label: "Rzeczywisty rozmiar" },
        { role: "zoomIn", label: "Powiększ" },
        { role: "zoomOut", label: "Pomniejsz" },
        { type: "separator" },
        { role: "togglefullscreen", label: "Pełny ekran" },
      ],
    },
    {
      label: "Okno",
      submenu: [
        { role: "minimize", label: "Minimalizuj" },
        ...(isMac ? [{ role: "zoom", label: "Powiększ okno" }] : []),
        { role: "close", label: "Zamknij okno" },
      ],
    },
    { label: "Pomoc", submenu: [{ label: "O aplikacji", click: showAbout }, openLogs] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --- Zamykanie ------------------------------------------------------------------------------
app.on("window-all-closed", () => {
  if (!busy) app.quit();
});

app.on("before-quit", (e) => {
  if (shutdownDone) return;
  e.preventDefault();
  if (shuttingDown) return;
  shuttingDown = true;
  log("Zamykanie aplikacji...");
  Promise.race([stopLocal(), sleep(90_000)])
    .catch((err) => log("Błąd przy zamykaniu:", err))
    .finally(() => {
      shutdownDone = true;
      log("Do widzenia.");
      app.quit();
    });
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => app.quit());
}

process.on("uncaughtException", (err) => log("Nieobsłużony wyjątek:", err));
process.on("unhandledRejection", (err) => log("Nieobsłużone odrzucenie obietnicy:", err));
