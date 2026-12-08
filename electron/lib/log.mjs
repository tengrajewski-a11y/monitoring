// Proste logowanie do plików w userData/logs (main.log, server.log, postgres.log, ...).
import fs from "node:fs";
import path from "node:path";

const MAX_LOG_BYTES = 5 * 1024 * 1024;

let logDir = null;
let mainStream = null;

export function initLogs(dir) {
  logDir = dir;
  fs.mkdirSync(dir, { recursive: true });
  rotate("main.log");
  mainStream = fs.createWriteStream(path.join(dir, "main.log"), { flags: "a" });
}

export function getLogDir() {
  return logDir;
}

export function logPath(name) {
  return path.join(logDir, name);
}

/** Jeśli plik logu przekroczył limit, przenosi go do <nazwa>.1 (jedna kopia wstecz). */
export function rotate(name) {
  const p = path.join(logDir, name);
  try {
    if (fs.statSync(p).size > MAX_LOG_BYTES) fs.renameSync(p, `${p}.1`);
  } catch {
    // brak pliku — nic do zrobienia
  }
}

function fmt(a) {
  if (a instanceof Error) return a.stack || a.message;
  if (a && typeof a === "object") {
    try {
      return JSON.stringify(a);
    } catch {
      return String(a);
    }
  }
  return String(a);
}

export function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.map(fmt).join(" ")}\n`;
  mainStream?.write(line);
  try {
    process.stdout.write(line);
  } catch {
    // w spakowanej aplikacji na Windows stdout może nie istnieć
  }
}

/** Strumień do dopisywania do wskazanego pliku logu (z rotacją przy otwarciu). */
export function openLogStream(name) {
  rotate(name);
  return fs.createWriteStream(path.join(logDir, name), { flags: "a" });
}

/** Ostatnie linie pliku logu (do okna diagnostycznego). */
export function tailLog(name, lines = 40) {
  try {
    const p = path.join(logDir, name);
    const stat = fs.statSync(p);
    const start = Math.max(0, stat.size - 64 * 1024);
    const fd = fs.openSync(p, "r");
    const buf = Buffer.alloc(stat.size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    fs.closeSync(fd);
    return buf.toString("utf8").split(/\r?\n/).slice(-lines).join("\n").trim();
  } catch {
    return "";
  }
}

/** Ukrywa hasło w connection stringu, np. do logów. */
export function maskUrl(url) {
  return String(url).replace(/(\/\/[^:/@]+:)[^@]*@/, "$1***@");
}
