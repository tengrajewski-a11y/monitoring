// Hook afterPack electron-builder: kopiuje do zasobów spakowanej aplikacji
//   resources/server      ← dist/desktop/server (Next.js standalone)
//   resources/migrations  ← dist/desktop/migrations
//   resources/pg          ← dist/desktop/pg/<platforma>-<arch> (tylko pasująca platforma)
// Używany też przez scripts/desktop/build-mac.mjs (copyResources).
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "../..");
const DIST = path.join(ROOT, "dist", "desktop");
// electron-builder: Arch.ia32=0, x64=1, armv7l=2, arm64=3, universal=4
const ARCH = { 0: "ia32", 1: "x64", 2: "armv7l", 3: "arm64", 4: "universal" };

async function copyResources(resourcesDir, platform, arch) {
  const target = `${platform}-${arch}`;
  const { preparePostgres } = await import("./fetch-postgres.mjs");
  const pgSrc = preparePostgres(target);
  for (const [src, dst] of [
    [path.join(DIST, "server"), path.join(resourcesDir, "server")],
    [path.join(DIST, "migrations"), path.join(resourcesDir, "migrations")],
    [pgSrc, path.join(resourcesDir, "pg")],
  ]) {
    if (!fs.existsSync(src)) throw new Error(`afterPack: brak ${src} — uruchom najpierw npm run desktop:build`);
    fs.rmSync(dst, { recursive: true, force: true });
    // verbatimSymlinks: dowiązania w bibliotekach PostgreSQL (macOS/Linux) zostają względne.
    fs.cpSync(src, dst, { recursive: true, verbatimSymlinks: true });
  }
  fs.rmSync(path.join(resourcesDir, "pg", ".omnitoring-pg"), { force: true });
  console.log(`  • afterPack: server + migrations + pg (${target}) → ${resourcesDir}`);
}

async function afterPack(context) {
  const platform = context.electronPlatformName;
  const arch = ARCH[context.arch] || String(context.arch);
  const resourcesDir =
    platform === "darwin"
      ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, "Contents", "Resources")
      : path.join(context.appOutDir, "resources");
  await copyResources(resourcesDir, platform, arch);
}

module.exports = afterPack;
module.exports.default = afterPack;
module.exports.copyResources = copyResources;
