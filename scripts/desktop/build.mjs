#!/usr/bin/env node
// Przygotowuje wszystko, co trafia do aplikacji desktopowej, w dist/desktop/:
//   app/         — proces główny Electrona (esbuild → main.cjs), preload, okna UI, package.json
//   server/      — serwer Next.js (output: "standalone") + public/ + .next/static + server-runner.cjs
//   migrations/  — prisma/migrations (stosowane przez electron/lib/migrate.mjs)
//   pg/<plat>/   — binaria PostgreSQL (scripts/desktop/fetch-postgres.mjs)
//   build-res/   — ikony (icon.ico / icon.icns / icon.png)
//
//   node scripts/desktop/build.mjs [--skip-next] [--pg=linux-x64,win32-x64,...]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { preparePostgres } from "./fetch-postgres.mjs";
import { makeIcons } from "./icons.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, "dist", "desktop");
const args = process.argv.slice(2);
const skipNext = args.includes("--skip-next");
const pgArg = args.find((a) => a.startsWith("--pg="));
const pgTargets = pgArg ? pgArg.slice(5).split(",").filter(Boolean) : [`${process.platform}-${process.arch}`];

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

function step(msg) {
  console.log(`\n▶ ${msg}`);
}

function rm(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    out.push(p);
    if (e.isDirectory()) walk(p, out);
  }
  return out;
}

function dirSize(dir) {
  return walk(dir).reduce((s, f) => s + (fs.lstatSync(f).isFile() ? fs.lstatSync(f).size : 0), 0);
}

// 1) Next.js standalone -------------------------------------------------------------------------
if (!skipNext) {
  step("next build (NEXT_OUTPUT=standalone)");
  execFileSync(process.execPath, [path.join(ROOT, "node_modules", "next", "dist", "bin", "next"), "build"], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, NEXT_OUTPUT: "standalone", NEXT_TELEMETRY_DISABLED: "1" },
  });
}
const standalone = path.join(ROOT, ".next", "standalone");
if (!fs.existsSync(path.join(standalone, "server.js"))) {
  throw new Error("Brak .next/standalone/server.js — uruchom bez --skip-next (next build z NEXT_OUTPUT=standalone).");
}

step("serwer aplikacji → dist/desktop/server");
const serverDir = path.join(OUT, "server");
rm(serverDir);
fs.mkdirSync(OUT, { recursive: true });
// dereference: Turbopack tworzy w .next/node_modules dowiązania (np. pg-<hash> → ../../node_modules/pg),
// których nie lubią instalatory (7z/NSIS) i Windows — kopiujemy je jako zwykłe katalogi.
fs.cpSync(standalone, serverDir, { recursive: true });
for (const link of walk(serverDir).filter((p) => fs.lstatSync(p).isSymbolicLink())) {
  let target;
  try {
    target = fs.realpathSync(link);
  } catch {
    rm(link); // wiszące dowiązanie (np. do usuniętego pakietu)
    continue;
  }
  rm(link);
  fs.cpSync(target, link, { recursive: true });
}
fs.cpSync(path.join(ROOT, "public"), path.join(serverDir, "public"), { recursive: true });
fs.cpSync(path.join(ROOT, ".next", "static"), path.join(serverDir, ".next", "static"), { recursive: true });
for (const f of fs.readdirSync(serverDir)) if (f.startsWith(".env")) rm(path.join(serverDir, f));
// Lokalny model osadzeń (~130 MB) — desktop używa wyszukiwania pełnotekstowego (EMBEDDINGS_PROVIDER=none).
rm(path.join(serverDir, ".cache"));

// Pakiety niepotrzebne w trybie lokalnym (EMBEDDINGS_PROVIDER=none, obrazy bez optymalizacji)
// i do tego natywne dla Linuksa — nie mogą trafić do wersji Windows/macOS.
const PRUNE = ["sharp", "@img", "onnxruntime-node", "onnxruntime-web", "onnxruntime-common", "@huggingface"];
for (const p of PRUNE) rm(path.join(serverDir, "node_modules", p));
const hashed = path.join(serverDir, ".next", "node_modules");
if (fs.existsSync(hashed)) {
  for (const p of walk(hashed)) {
    if (/[\\/](@huggingface[\\/]transformers|onnxruntime|sharp)[^\\/]*$/.test(p)) rm(p);
  }
}
const leftovers = walk(serverDir).filter((p) => fs.lstatSync(p).isSymbolicLink());
if (leftovers.length) throw new Error(`Pozostały dowiązania symboliczne w serwerze: ${leftovers.slice(0, 5).join(", ")}`);
const natives = walk(serverDir).filter((p) => p.endsWith(".node"));
if (natives.length) throw new Error(`Natywne moduły Node w serwerze (nie zadziałają na innych systemach): ${natives.join(", ")}`);
fs.copyFileSync(path.join(ROOT, "electron", "server-runner.cjs"), path.join(serverDir, "server-runner.cjs"));
console.log(`  server: ${(dirSize(serverDir) / 1e6).toFixed(1)} MB`);

// 2) Migracje ----------------------------------------------------------------------------------
step("migracje → dist/desktop/migrations");
const migDir = path.join(OUT, "migrations");
rm(migDir);
fs.cpSync(path.join(ROOT, "prisma", "migrations"), migDir, { recursive: true });

// 3) Proces główny Electrona -------------------------------------------------------------------
step("proces główny (esbuild) → dist/desktop/app");
const appDir = path.join(OUT, "app");
rm(appDir);
fs.mkdirSync(appDir, { recursive: true });
await esbuild.build({
  entryPoints: [path.join(ROOT, "electron", "main.mjs")],
  outfile: path.join(appDir, "main.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  external: ["electron", "pg-native"],
  legalComments: "none",
  logLevel: "warning",
});
fs.copyFileSync(path.join(ROOT, "electron", "preload.cjs"), path.join(appDir, "preload.cjs"));
fs.cpSync(path.join(ROOT, "electron", "ui"), path.join(appDir, "ui"), { recursive: true });
fs.mkdirSync(path.join(appDir, "ui", "brand"), { recursive: true });
for (const f of ["omnitoring-wordmark.svg", "omnitoring-wordmark-dark.svg", "trinity-trust-logo.webp"]) {
  fs.copyFileSync(path.join(ROOT, "public", "brand", f), path.join(appDir, "ui", "brand", f));
}
fs.writeFileSync(
  path.join(appDir, "package.json"),
  JSON.stringify(
    {
      name: "omnitoring",
      productName: "Omnitoring",
      version: pkg.version,
      description: "Omnitoring — All Channels. One Intelligence. Monitoring legislacyjny i medialny.",
      author: { name: "Trinity Trust Corporate Counsel", email: "kontakt@trinity-trust.pl" },
      homepage: "https://trinity-trust.pl",
      license: "UNLICENSED",
      main: "main.cjs",
    },
    null,
    2,
  ) + "\n",
);

// 4) Ikony ---------------------------------------------------------------------------------------
step("ikony → dist/desktop/build-res");
await makeIcons(ROOT, path.join(OUT, "build-res"));

// 5) PostgreSQL ----------------------------------------------------------------------------------
step(`PostgreSQL: ${pgTargets.join(", ")}`);
for (const t of pgTargets) preparePostgres(t);

console.log("\n✔ dist/desktop gotowe.");
