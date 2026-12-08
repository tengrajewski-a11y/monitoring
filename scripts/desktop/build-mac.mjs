#!/usr/bin/env node
// Aplikacja macOS (.app + .dmg) dla Apple Silicon (arm64) i Intela (x64).
//
//   node scripts/desktop/build-mac.mjs [--arch=arm64,x64]    (najpierw: node scripts/desktop/build.mjs)
//
// - na macOS: electron-builder (target dmg, podpis ad-hoc „-”, hdiutil) — najpewniejsza ścieżka,
// - na Linuksie: @electron/packager składa Omnitoring.app z oficjalnych paczek Electrona,
//   rcodesign (apple-codesign) podpisuje ją ad-hoc (bez certyfikatu Apple), a obraz .dmg
//   (HFS+, kompresja UDZO) tworzą mkfs.hfsplus + narzędzia libdmg-hfsplus (te same, których
//   Mozilla używa do budowania Firefoksa na Linuksie).
// Wynik: release/Omnitoring-<wersja>-<arch>.dmg
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { verifyBundleSignatures } from "./macho.mjs";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = path.join(ROOT, "dist", "desktop");
const RELEASE = path.join(ROOT, "release");
const CACHE = path.join(ROOT, ".desktop-cache");
const TOOLS = path.join(CACHE, "tools");
const APP_ID = "pl.trinitytrust.omnitoring";
const PRODUCT = "Omnitoring";

const RCODESIGN_VERSION = "0.29.0";
const RCODESIGN_URL = `https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign%2F${RCODESIGN_VERSION}/apple-codesign-${RCODESIGN_VERSION}-x86_64-unknown-linux-musl.tar.gz`;
const LIBDMG_REPO = "https://github.com/mozilla/libdmg-hfsplus";
const LIBDMG_COMMIT = "38476dd4986910a4ad62ad3f7a605ff9d9274c4d";

const archArg = process.argv.find((a) => a.startsWith("--arch="));
const ARCHS = archArg ? archArg.slice(7).split(",") : ["arm64", "x64"];

function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024, ...opts }).toString();
}
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} → kod ${r.status}`);
}
function which(name) {
  const r = spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}
function duBytes(dir) {
  let total = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      const st = fs.lstatSync(p);
      total += Math.ceil(st.size / 4096) * 4096 + 4096;
      if (e.isDirectory()) walk(p);
    }
  };
  walk(dir);
  return total;
}

if (!fs.existsSync(path.join(DIST, "app", "main.cjs"))) {
  throw new Error("Brak dist/desktop — uruchom najpierw: node scripts/desktop/build.mjs --pg=darwin-arm64,darwin-x64");
}

// ─── macOS: electron-builder natywnie ─────────────────────────────────────────────────────────
if (process.platform === "darwin") {
  const cli = path.join(ROOT, "node_modules", "electron-builder", "cli.js");
  run(process.execPath, [cli, "--mac", ...ARCHS.map((a) => `--${a}`), "--config", "electron-builder.yml", "-c.mac.identity=-"], {
    cwd: ROOT,
  });
  process.exit(0);
}

// ─── Linux: narzędzia ─────────────────────────────────────────────────────────────────────────
function ensureRcodesign() {
  const found = which("rcodesign");
  if (found) return found;
  const bin = path.join(TOOLS, `rcodesign-${RCODESIGN_VERSION}`, "rcodesign");
  if (fs.existsSync(bin)) return bin;
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  const tgz = path.join(TOOLS, `rcodesign-${RCODESIGN_VERSION}.tar.gz`);
  console.log(`[mac] pobieram rcodesign ${RCODESIGN_VERSION}…`);
  run("curl", ["-fsSL", "-o", tgz, RCODESIGN_URL]);
  const tmp = fs.mkdtempSync(path.join(TOOLS, "rcodesign-"));
  run("tar", ["xzf", tgz, "-C", tmp]);
  const src = sh("find", [tmp, "-type", "f", "-name", "rcodesign"]).trim().split("\n")[0];
  fs.copyFileSync(src, bin);
  fs.chmodSync(bin, 0o755);
  fs.rmSync(tmp, { recursive: true, force: true });
  return bin;
}

function ensureLibdmg() {
  const dmgFound = which("dmg");
  const hfsFound = which("hfsplus");
  if (dmgFound && hfsFound) return { dmg: dmgFound, hfsplus: hfsFound };
  const dir = path.join(TOOLS, "libdmg-hfsplus");
  const dmg = path.join(dir, "build", "dmg", "dmg");
  const hfsplus = path.join(dir, "build", "hfs", "hfsplus");
  if (fs.existsSync(dmg) && fs.existsSync(hfsplus)) return { dmg, hfsplus };
  console.log("[mac] buduję libdmg-hfsplus (narzędzia dmg/hfsplus)…");
  fs.rmSync(dir, { recursive: true, force: true });
  run("git", ["clone", "--quiet", LIBDMG_REPO, dir]);
  run("git", ["-C", dir, "checkout", "--quiet", LIBDMG_COMMIT]);
  run("cmake", ["-S", dir, "-B", path.join(dir, "build"), "-DCMAKE_BUILD_TYPE=Release"], { stdio: "ignore" });
  run("cmake", ["--build", path.join(dir, "build"), "-j", String(os.cpus().length), "--target", "dmg-bin", "hfsplus"]);
  return { dmg, hfsplus };
}

// ─── Składanie .app ───────────────────────────────────────────────────────────────────────────
async function packageApp(arch) {
  const { packager } = await import("@electron/packager");
  const appPkg = JSON.parse(fs.readFileSync(path.join(DIST, "app", "package.json"), "utf8"));
  const electronVersion = JSON.parse(fs.readFileSync(path.join(ROOT, "node_modules", "electron", "package.json"), "utf8")).version;
  const out = path.join(RELEASE, "mac-build");
  const [appDir] = await packager({
    dir: path.join(DIST, "app"),
    out,
    platform: "darwin",
    arch,
    electronVersion,
    name: PRODUCT,
    executableName: PRODUCT,
    appBundleId: APP_ID,
    helperBundleId: `${APP_ID}.helper`,
    appCategoryType: "public.app-category.business",
    appVersion: appPkg.version,
    buildVersion: appPkg.version,
    appCopyright: "© Trinity Trust Corporate Counsel",
    icon: path.join(DIST, "build-res", "icon.icns"),
    asar: true,
    prune: false,
    overwrite: true,
    quiet: true,
    darwinDarkModeSupport: true,
    extendInfo: { LSMinimumSystemVersion: "11.0", NSHumanReadableCopyright: "© Trinity Trust Corporate Counsel" },
  });
  const app = path.join(appDir, `${PRODUCT}.app`);
  const { copyResources } = require("./after-pack.cjs");
  await copyResources(path.join(app, "Contents", "Resources"), "darwin", arch);
  return app;
}

function signApp(rcodesign, app) {
  // Podpis ad-hoc (bez certyfikatu Apple): wymagany, by Apple Silicon w ogóle uruchomił kod;
  // rcodesign podpisuje też zagnieżdżone pakiety (Frameworks/*, pomocnicy) i pliki Mach-O
  // w Resources (binaria PostgreSQL).
  run(rcodesign, ["sign", app], { stdio: ["ignore", "ignore", "inherit"] });
  return verifyBundleSignatures(rcodesign, app);
}

function makeDmg(tools, app, arch, version) {
  const stage = fs.mkdtempSync(path.join(RELEASE, `.dmg-stage-${arch}-`));
  try {
    run("cp", ["-a", app, stage]);
    fs.symlinkSync("/Applications", path.join(stage, "Applications"));
    fs.copyFileSync(path.join(DIST, "build-res", "icon.icns"), path.join(stage, ".VolumeIcon.icns"));
    const size = Math.ceil((duBytes(stage) * 1.12 + 32 * 1024 * 1024) / (1024 * 1024)) * 1024 * 1024;
    const hfs = path.join(stage, "..", `.${PRODUCT}-${arch}.hfs`);
    fs.rmSync(hfs, { force: true });
    fs.closeSync(fs.openSync(hfs, "w"));
    fs.truncateSync(hfs, size);
    run(which("mkfs.hfsplus") || "/usr/sbin/mkfs.hfsplus", ["-v", PRODUCT, hfs], { stdio: "ignore" });
    sh(tools.hfsplus, ["--symlinks", "clone_link", hfs, "addall", stage]);
    sh(tools.hfsplus, [hfs, "attr", "/", "C"]); // własna ikona woluminu (.VolumeIcon.icns)
    const dmg = path.join(RELEASE, `${PRODUCT}-${version}-${arch}.dmg`);
    fs.rmSync(dmg, { force: true });
    sh(tools.dmg, ["build", hfs, dmg]);
    fs.rmSync(hfs, { force: true });
    return dmg;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

const rcodesign = ensureRcodesign();
const tools = ensureLibdmg();
if (!which("mkfs.hfsplus") && !fs.existsSync("/usr/sbin/mkfs.hfsplus")) {
  throw new Error("Brak mkfs.hfsplus — zainstaluj pakiet hfsprogs (apt-get install hfsprogs).");
}
const version = JSON.parse(fs.readFileSync(path.join(DIST, "app", "package.json"), "utf8")).version;
for (const arch of ARCHS) {
  console.log(`\n▶ macOS ${arch}`);
  const app = await packageApp(arch);
  console.log(`  .app: ${app}`);
  const signed = signApp(rcodesign, app);
  console.log(`  podpis ad-hoc: OK (rcodesign verify: ${signed} plików Mach-O)`);
  const dmg = makeDmg(tools, app, arch, version);
  console.log(`  ✔ ${path.relative(ROOT, dmg)} (${(fs.statSync(dmg).size / 1e6).toFixed(1)} MB)`);
}
