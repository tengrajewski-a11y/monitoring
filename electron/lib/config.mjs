// Konfiguracja aplikacji (userData/config.json) i sekrety trybu lokalnego (userData/local/secrets.json).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const CONFIG_VERSION = 1;

export function defaultConfig() {
  return {
    version: CONFIG_VERSION,
    /** null (pierwsze uruchomienie) | "remote" | "local" */
    mode: null,
    remote: { url: null },
    local: { initialized: false, initializedAt: null, adminEmail: null, appPort: null, pgPort: null },
  };
}

function writeJsonAtomic(file, data, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode });
  fs.renameSync(tmp, file);
}

export function loadConfig(userData) {
  const file = path.join(userData, "config.json");
  const base = defaultConfig();
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    return {
      ...base,
      ...raw,
      remote: { ...base.remote, ...(raw.remote || {}) },
      local: { ...base.local, ...(raw.local || {}) },
    };
  } catch (err) {
    if (err && err.code !== "ENOENT") {
      // Uszkodzony plik — zachowujemy kopię i startujemy od konfiguracji domyślnej.
      try {
        fs.renameSync(file, `${file}.broken-${Date.now()}`);
      } catch {
        // ignorujemy
      }
    }
    return base;
  }
}

export function saveConfig(userData, cfg) {
  writeJsonAtomic(path.join(userData, "config.json"), { ...cfg, version: CONFIG_VERSION }, 0o644);
}

function randomSecret(bytes) {
  return crypto.randomBytes(bytes).toString("hex");
}

/**
 * Sekrety trybu lokalnego: hasła do wbudowanej bazy, AUTH_SECRET (podpis sesji),
 * INGEST_SECRET (autoryzacja POST /api/ingest). Generowane raz, zapisywane z prawami 0600.
 */
export function ensureSecrets(localDir) {
  const file = path.join(localDir, "secrets.json");
  let secrets = {};
  try {
    secrets = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    secrets = {};
  }
  let changed = false;
  const need = {
    pgSuperPassword: () => randomSecret(24),
    dbPassword: () => randomSecret(24),
    authSecret: () => crypto.randomBytes(48).toString("base64url"),
    ingestSecret: () => randomSecret(24),
  };
  for (const [key, make] of Object.entries(need)) {
    if (typeof secrets[key] !== "string" || secrets[key].length < 16) {
      secrets[key] = make();
      changed = true;
    }
  }
  if (changed) writeJsonAtomic(file, secrets, 0o600);
  return secrets;
}
