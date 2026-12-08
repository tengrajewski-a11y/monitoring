// Narzędzia pomocnicze: wolne porty, uruchamianie procesów, proste żądania HTTP.
import { spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";

/** Zwraca preferowany port (jeśli wolny na 127.0.0.1) albo dowolny wolny port. */
export async function getFreePort(preferred) {
  const tryPort = (port) =>
    new Promise((resolve) => {
      const srv = net.createServer();
      srv.unref();
      srv.once("error", () => resolve(null));
      srv.listen({ port, host: "127.0.0.1", exclusive: true }, () => {
        const { port: p } = srv.address();
        srv.close(() => resolve(p));
      });
    });
  if (preferred && Number.isInteger(preferred) && preferred > 1024 && preferred < 65536) {
    const p = await tryPort(preferred);
    if (p) return p;
  }
  const p = await tryPort(0);
  if (!p) throw new Error("Nie udało się znaleźć wolnego portu na 127.0.0.1.");
  return p;
}

/**
 * Uruchamia program i czeka na jego zakończenie. Rozstrzyga po zdarzeniu "exit"
 * (a nie "close") — pg_ctl na Windows zostawia potomków trzymających odziedziczone potoki.
 */
export function runProcess(cmd, args, { env, cwd, timeoutMs = 120_000, onOutput, windowsVerbatimArguments } = {}) {
  return new Promise((resolve, reject) => {
    let out = "";
    let settled = false;
    let child;
    try {
      child = spawn(cmd, args, {
        env: env ?? process.env,
        cwd,
        windowsHide: true,
        windowsVerbatimArguments,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      reject(err);
      return;
    }
    const onData = (chunk) => {
      const s = chunk.toString("utf8");
      out += s;
      if (out.length > 200_000) out = out.slice(-100_000);
      onOutput?.(s);
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill();
      } catch {
        // ignorujemy
      }
      reject(new Error(`Przekroczono czas oczekiwania (${Math.round(timeoutMs / 1000)} s): ${cmd} ${args.join(" ")}\n${out}`));
    }, timeoutMs);
    child.once("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.once("exit", (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // Krótka chwila na dobranie resztek wyjścia z potoków.
      setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        resolve({ code, signal, output: out });
      }, 100);
    });
  });
}

/** Minimalny klient HTTP (bez proxy systemowego) do komunikacji z lokalnym serwerem. */
export function httpRequest(url, { method = "GET", headers = {}, body, timeoutMs = 10_000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error(`Timeout żądania ${method} ${url}`)));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Błąd z polskim opisem dla użytkownika i oryginalną przyczyną dla logów. */
export class StartupError extends Error {
  constructor(message, { cause, step, logName, hint } = {}) {
    super(message);
    this.name = "StartupError";
    this.cause = cause;
    this.step = step;
    this.logName = logName;
    this.hint = hint;
  }
}
