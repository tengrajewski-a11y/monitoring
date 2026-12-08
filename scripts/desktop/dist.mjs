#!/usr/bin/env node
// Uruchamia electron-builder dla wskazanej platformy (wejście: dist/desktop z build.mjs).
//
//   node scripts/desktop/dist.mjs win|win-arm64|linux|mac [dodatkowe argumenty electron-builder]
//
// Windows z Linuksa/macOS: instalator NSIS wymaga Wine (electron-builder uruchamia nim
// instalator, by wyodrębnić deinstalator). Wine 9 z Ubuntu 24.04 wywraca się („free(): invalid
// pointer”), gdy ustawiona jest zmienna TMPDIR — dlatego ją usuwamy z otoczenia.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const [platform, ...rest] = process.argv.slice(2);
const flags = { win: ["--win", "--x64"], "win-arm64": ["--win", "--arm64"], linux: ["--linux", "--x64"], mac: ["--mac"] }[platform];
if (!flags) {
  console.error("Użycie: node scripts/desktop/dist.mjs win|win-arm64|linux|mac");
  process.exit(2);
}
const env = { ...process.env };
if (process.platform !== "win32") {
  delete env.TMPDIR;
  env.WINEDEBUG = env.WINEDEBUG || "-all";
}
const cli = path.join(ROOT, "node_modules", "electron-builder", "cli.js");
const r = spawnSync(process.execPath, [cli, ...flags, "--config", "electron-builder.yml", ...rest], {
  cwd: ROOT,
  env,
  stdio: "inherit",
});
process.exit(r.status ?? 1);
