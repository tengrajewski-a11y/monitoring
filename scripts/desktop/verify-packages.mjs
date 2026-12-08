#!/usr/bin/env node
// Weryfikacja gotowych pakietów w release/ (bez uruchamiania na docelowym systemie):
//
//   node scripts/desktop/verify-packages.mjs [--win] [--mac] [--linux] [--wine]
//
// Windows (.exe NSIS): rozpakowanie 7-Zipem i kontrola struktury (Omnitoring.exe x64, app.asar,
//   serwer Next.js z klientem Prisma i WASM, binaria PostgreSQL + biblioteki VC++, migracje,
//   brak natywnych modułów/plików ELF z Linuksa); z --wine: initdb.exe/postgres.exe pod Wine.
// macOS (.dmg arm64/x64): odczyt obrazu narzędziami libdmg-hfsplus, wypakowanie .app,
//   Info.plist, architektura plików Mach-O, uprawnienia i dowiązania, podpisy ad-hoc (rcodesign).
// Linux (.AppImage): --appimage-extract i kontrola struktury.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { findMachO, verifyBundleSignatures } from "./macho.mjs";

const require = createRequire(import.meta.url);
const asar = require("@electron/asar");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const RELEASE = path.join(ROOT, "release");
const TOOLS = path.join(ROOT, ".desktop-cache", "tools");
const argv = process.argv.slice(2);
const all = !argv.some((a) => ["--win", "--mac", "--linux"].includes(a));
const want = (p) => all || argv.includes(`--${p}`);

const results = [];
function check(name, fn) {
  try {
    const d = fn();
    results.push({ ok: true });
    console.log(`  ✔ ${name}${d ? ` — ${d}` : ""}`);
  } catch (err) {
    results.push({ ok: false });
    console.log(`  ✘ ${name} — ${String(err.message || err).split("\n").slice(0, 6).join(" | ")}`);
  }
}
function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} → ${r.status}\n${r.stderr || r.stdout}`);
  return r.stdout;
}
function mustExist(base, rels) {
  const missing = rels.filter((r) => !fs.existsSync(path.join(base, r)));
  if (missing.length) throw new Error(`brak: ${missing.join(", ")}`);
  return `${rels.length} ścieżek`;
}
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    out.push(p);
    if (e.isDirectory()) walk(p, out);
  }
  return out;
}
function magic(file, n = 4) {
  const fd = fs.openSync(file, "r");
  const b = Buffer.alloc(n);
  fs.readSync(fd, b, 0, n, 0);
  fs.closeSync(fd);
  return b;
}
function mb(file) {
  return `${(fs.statSync(file).size / 1e6).toFixed(1)} MB`;
}
function peMachine(file) {
  const b = fs.readFileSync(file);
  return b.readUInt16LE(b.readUInt32LE(0x3c) + 4); // 0x8664 = x64
}
function findOne(pattern) {
  if (!fs.existsSync(RELEASE)) return null;
  return fs.readdirSync(RELEASE).filter((f) => pattern.test(f)).map((f) => path.join(RELEASE, f))[0] || null;
}

/** Wspólne dla wszystkich platform: zawartość resources/. */
function checkResources(res, platform) {
  const exe = platform === "win32" ? ".exe" : "";
  check("app.asar: proces główny + okna UI", () => {
    const files = asar.listPackage(path.join(res, "app.asar")).map((f) => f.replace(/\\/g, "/"));
    const need = ["/main.cjs", "/preload.cjs", "/package.json", "/ui/setup.html", "/ui/diagnostic.html", "/ui/notice.html", "/ui/brand/omnitoring-wordmark.svg"];
    const missing = need.filter((n) => !files.includes(n));
    if (missing.length) throw new Error(`brak w app.asar: ${missing.join(", ")}`);
    if (files.some((f) => f.startsWith("/node_modules"))) throw new Error("app.asar zawiera node_modules");
    return `${files.length} plików`;
  });
  check("serwer Next.js (standalone)", () =>
    mustExist(path.join(res, "server"), [
      "server.js",
      "server-runner.cjs",
      ".next/BUILD_ID",
      ".next/static",
      ".next/server/app",
      "public/brand/omnitoring-app-icon-512.png",
      "node_modules/next/package.json",
      "node_modules/react/package.json",
      "node_modules/pg/package.json",
      "node_modules/@prisma/client/runtime/client.js",
      "node_modules/@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs",
    ]),
  );
  check("klient Prisma (wygenerowany) i silnik WASM w paczkach serwera", () => {
    const chunks = walk(path.join(res, "server", ".next", "server")).filter((f) => f.endsWith(".js"));
    const hasClient = chunks.some((f) => /query_compiler_fast_bg_postgresql/.test(path.basename(f)));
    const hashed = fs.readdirSync(path.join(res, "server", ".next", "node_modules"));
    if (!hasClient) throw new Error("brak chunków klienta Prisma");
    if (!hashed.some((h) => h.startsWith("pg-"))) throw new Error("brak .next/node_modules/pg-<hash>");
    return `.next/node_modules: ${hashed.join(", ")}`;
  });
  check("serwer bez natywnych modułów, dowiązań i plików .env", () => {
    const files = walk(path.join(res, "server"));
    const links = files.filter((f) => fs.lstatSync(f).isSymbolicLink());
    const natives = files.filter((f) => f.endsWith(".node"));
    const envs = files.filter((f) => /[\\/]\.env/.test(f));
    const elf = files.filter((f) => fs.lstatSync(f).isFile() && fs.statSync(f).size > 4 && magic(f).toString("latin1") === "\x7fELF");
    const bad = [...links, ...natives, ...envs, ...elf];
    if (bad.length) throw new Error(bad.slice(0, 5).join(", "));
    return `${files.length} plików`;
  });
  check("migracje bazy", () => mustExist(path.join(res, "migrations"), ["0_init/migration.sql", "migration_lock.toml"]));
  const pgBin = path.join(res, "pg", "bin");
  const share = fs.existsSync(path.join(res, "pg", "share", "postgresql")) ? "share/postgresql" : "share";
  const libExt = platform === "win32" ? "dll" : platform === "darwin" ? "dylib" : "so";
  const pkglib = platform === "win32" ? "lib" : "lib/postgresql";
  check(`PostgreSQL (${platform})`, () =>
    mustExist(path.join(res, "pg"), [
      `bin/initdb${exe}`,
      `bin/pg_ctl${exe}`,
      `bin/postgres${exe}`,
      `${share}/postgres.bki`,
      `${share}/timezone/Europe/Warsaw`,
      `${share}/extension/unaccent.control`,
      `${share}/tsearch_data/unaccent.rules`,
      `${pkglib}/plpgsql.${libExt}`,
      `${pkglib}/unaccent.${libExt}`,
      ...(platform === "win32" ? ["bin/vcruntime140.dll", "bin/vcruntime140_1.dll", "bin/msvcp140.dll", "bin/libpq.dll"] : []),
    ]),
  );
  return pgBin;
}

// ─── Windows ───────────────────────────────────────────────────────────────────────────────────
function verifyWindows() {
  const setup = findOne(/^Omnitoring-Setup-.*-x64\.exe$/);
  console.log(`\n■ Windows: ${setup ? path.relative(ROOT, setup) : "(brak instalatora)"}`);
  if (!setup) return results.push({ ok: false });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "omnitoring-win-"));
  try {
    check("instalator NSIS (PE, rozmiar)", () => {
      if (magic(setup, 2).toString("latin1") !== "MZ") throw new Error("to nie jest plik PE");
      return mb(setup);
    });
    const outer = path.join(tmp, "outer");
    sh("7z", ["x", "-y", `-o${outer}`, setup]);
    const payload = walk(outer).find((f) => /app-64\.7z$/.test(f));
    check("pakiet aplikacji w instalatorze ($PLUGINSDIR/app-64.7z)", () => {
      if (!payload) throw new Error(`brak app-64.7z (jest: ${fs.readdirSync(outer).join(", ")})`);
      return mb(payload);
    });
    if (!payload) return;
    const app = path.join(tmp, "app");
    sh("7z", ["x", "-y", `-o${app}`, payload]);
    check("Omnitoring.exe (PE32+ x64)", () => {
      const exe = path.join(app, "Omnitoring.exe");
      if (peMachine(exe) !== 0x8664) throw new Error("nie x64");
      const buf = fs.readFileSync(exe);
      if (!buf.includes(Buffer.from("Omnitoring", "utf16le"))) throw new Error("brak informacji o wersji (Omnitoring)");
      return mb(exe);
    });
    check("deinstalator i biblioteki Electron", () => {
      const uninst = walk(outer).find((f) => /Uninstall Omnitoring\.exe$/.test(f));
      if (!uninst || peMachine(uninst) === 0) throw new Error("brak deinstalatora w instalatorze");
      return mustExist(app, ["ffmpeg.dll", "resources.pak", "icudtl.dat", "locales/pl.pak"]);
    });
    const pgBin = checkResources(path.join(app, "resources"), "win32");
    check("binaria PostgreSQL x64", () => {
      for (const f of ["postgres.exe", "initdb.exe", "pg_ctl.exe", "vcruntime140.dll", "msvcp140.dll"]) {
        if (peMachine(path.join(pgBin, f)) !== 0x8664) throw new Error(`${f} nie jest x64`);
      }
      return "postgres/initdb/pg_ctl + VC++ runtime";
    });
    if (argv.includes("--wine")) verifyUnderWine(pgBin);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Uruchamia binaria PostgreSQL z instalatora pod Wine — sprawdza, że wszystkie DLL-e się ładują. */
function verifyUnderWine(pgBin) {
  const env = { ...process.env, WINEDEBUG: "-all", WINEPREFIX: process.env.WINEPREFIX || path.join(os.tmpdir(), "omnitoring-wine") };
  delete env.TMPDIR; // Wine 9 (Ubuntu 24.04) wywraca się przy ustawionym TMPDIR
  // DLL-e VC++ muszą pochodzić z pakietu, nie z prefiksu Wine (wbudowane odpowiedniki Wine).
  env.WINEDLLOVERRIDES = "vcruntime140,vcruntime140_1,msvcp140=n";
  for (const name of ["postgres.exe", "initdb.exe", "pg_ctl.exe"]) {
    check(`Wine: ${name} --version`, () => {
      const out = sh("wine", [path.join(pgBin, name), "--version"], { env, timeout: 180_000 });
      if (!/17\.\d+/.test(out)) throw new Error(out);
      return out.trim().split("\n").pop().trim();
    });
  }
}

// ─── macOS ─────────────────────────────────────────────────────────────────────────────────────
function tool(name, rel) {
  const r = spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" });
  if (r.status === 0) return r.stdout.trim();
  const p = path.join(TOOLS, rel);
  if (fs.existsSync(p)) return p;
  return null;
}

function verifyMac(arch) {
  const dmg = findOne(new RegExp(`^Omnitoring-.*-${arch}\\.dmg$`));
  console.log(`\n■ macOS ${arch}: ${dmg ? path.relative(ROOT, dmg) : "(brak .dmg)"}`);
  if (!dmg) return results.push({ ok: false });
  const dmgTool = tool("dmg", "libdmg-hfsplus/build/dmg/dmg");
  const hfsTool = tool("hfsplus", "libdmg-hfsplus/build/hfs/hfsplus");
  const rcodesign = tool("rcodesign", "rcodesign-0.29.0/rcodesign");
  if (!dmgTool || !hfsTool || !rcodesign) {
    console.log("  (brak narzędzi dmg/hfsplus/rcodesign — uruchom najpierw scripts/desktop/build-mac.mjs)");
    return results.push({ ok: false });
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `omnitoring-mac-${arch}-`));
  try {
    check("obraz .dmg (UDIF „koly”)", () => {
      const buf = fs.readFileSync(dmg);
      if (buf.subarray(buf.length - 512, buf.length - 508).toString("latin1") !== "koly") throw new Error("brak nagłówka koly");
      return mb(dmg);
    });
    const hfs = path.join(tmp, "image.hfs");
    sh(dmgTool, ["extract", dmg, hfs]);
    check("wolumin HFS+: Omnitoring.app, skrót Applications, ikona", () => {
      const ls = sh(hfsTool, [hfs, "ls", "/"]);
      for (const n of ["Omnitoring.app", "Applications", ".VolumeIcon.icns"]) if (!ls.includes(n)) throw new Error(`brak ${n}`);
      if (!/^12\d{4}.*Applications/m.test(ls)) throw new Error("Applications nie jest dowiązaniem");
      return "OK";
    });
    const out = path.join(tmp, "x");
    fs.mkdirSync(out);
    sh(hfsTool, [hfs, "extractall", "/", out]);
    const app = path.join(out, "Omnitoring.app");
    check("Info.plist", () => {
      const plist = fs.readFileSync(path.join(app, "Contents", "Info.plist"), "utf8");
      const val = (k) => (plist.match(new RegExp(`<key>${k}</key>\\s*<string>([^<]*)</string>`)) || [])[1];
      const exp = { CFBundleIdentifier: "pl.trinitytrust.omnitoring", CFBundleExecutable: "Omnitoring", CFBundleName: "Omnitoring" };
      for (const [k, v] of Object.entries(exp)) if (val(k) !== v) throw new Error(`${k}=${val(k)}`);
      const min = val("LSMinimumSystemVersion");
      if (!min || parseFloat(min) > 11) throw new Error(`LSMinimumSystemVersion=${min}`);
      return `${val("CFBundleIdentifier")} ${val("CFBundleShortVersionString")}, min. macOS ${min}`;
    });
    check("ikona aplikacji (icns)", () => {
      const icns = path.join(app, "Contents", "Resources", "electron.icns");
      const alt = path.join(app, "Contents", "Resources", "Omnitoring.icns");
      const f = fs.existsSync(alt) ? alt : icns;
      if (magic(f).toString("latin1") !== "icns") throw new Error("brak icns");
      return path.basename(f);
    });
    const machos = findMachO(app);
    check(`architektura Mach-O = ${arch}`, () => {
      const want = arch === "arm64" ? 0x0100000c : 0x01000007; // CPU_TYPE_ARM64 / CPU_TYPE_X86_64
      const wrong = [];
      for (const f of machos) {
        const b = magic(f, 8);
        if (b.readUInt32BE(0) === 0xcafebabe) continue; // uniwersalny — dopuszczalny
        if (b.readUInt32LE(4) !== want) wrong.push(path.relative(app, f));
      }
      if (wrong.length) throw new Error(wrong.slice(0, 5).join(", "));
      return `${machos.length} plików`;
    });
    check("uprawnienia wykonywania i dowiązania frameworków", () => {
      const execs = ["Contents/MacOS/Omnitoring", "Contents/Resources/pg/bin/postgres", "Contents/Resources/pg/bin/initdb", "Contents/Resources/pg/bin/pg_ctl"];
      for (const e of execs) if ((fs.statSync(path.join(app, e)).mode & 0o111) === 0) throw new Error(`${e} bez +x`);
      const cur = path.join(app, "Contents", "Frameworks", "Electron Framework.framework", "Versions", "Current");
      if (!fs.lstatSync(cur).isSymbolicLink()) throw new Error("Versions/Current nie jest dowiązaniem");
      return "OK";
    });
    checkResources(path.join(app, "Contents", "Resources"), "darwin");
    check("podpisy ad-hoc (po odczycie z .dmg)", () => `${verifyBundleSignatures(rcodesign, app)} plików Mach-O`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ─── Linux ─────────────────────────────────────────────────────────────────────────────────────
function verifyLinux() {
  const img = findOne(/^Omnitoring-.*\.AppImage$/);
  console.log(`\n■ Linux: ${img ? path.relative(ROOT, img) : "(brak AppImage)"}`);
  if (!img) return results.push({ ok: false });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "omnitoring-linux-"));
  try {
    check("AppImage", () => mb(img));
    sh(img, ["--appimage-extract"], { cwd: tmp, env: { ...process.env, APPIMAGE_EXTRACT_AND_RUN: "" } });
    const root = path.join(tmp, "squashfs-root");
    check("plik wykonywalny i .desktop", () => mustExist(root, ["omnitoring", "omnitoring.desktop", "resources/app.asar"]));
    checkResources(path.join(root, "resources"), "linux");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (want("win")) verifyWindows();
if (want("mac")) for (const a of ["arm64", "x64"]) verifyMac(a);
if (want("linux")) verifyLinux();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${failed ? "✘" : "✔"} ${results.length - failed}/${results.length} sprawdzeń OK`);
process.exit(failed ? 1 : 0);
