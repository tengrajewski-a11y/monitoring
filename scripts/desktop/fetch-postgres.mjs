#!/usr/bin/env node
// Pobiera binaria PostgreSQL dla wskazanej platformy (pakiety npm @embedded-postgres/<platforma>)
// i przygotowuje je do aplikacji desktopowej w dist/desktop/pg/<platforma>-<arch>/{bin,lib,share}.
//
//   node scripts/desktop/fetch-postgres.mjs win32-x64 darwin-arm64 darwin-x64 linux-x64
//
// - pobieramy tarballe przez `npm pack` (pakiety mają ograniczenia os/cpu, więc nie instalujemy
//   ich do node_modules) do pamięci podręcznej .desktop-cache/,
// - usuwamy zbędne pliki (biblioteki statyczne, nagłówki, DLL-e pgAdmina), na macOS duplikaty
//   bibliotek i niepotrzebną architekturę (binaria są uniwersalne — lipo -thin),
// - na Windows dokładamy biblioteki Visual C++ (vcruntime140.dll, msvcp140.dll), których
//   wymagają postgres.exe/initdb.exe, a których może nie być na świeżym systemie.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PG_VERSION = "17.12.0-beta.19";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = path.join(ROOT, ".desktop-cache");
const OUT = path.join(ROOT, "dist", "desktop", "pg");

const PACKAGES = {
  "win32-x64": "@embedded-postgres/windows-x64",
  "darwin-arm64": "@embedded-postgres/darwin-arm64",
  "darwin-x64": "@embedded-postgres/darwin-x64",
  "linux-x64": "@embedded-postgres/linux-x64",
};

// Visual C++ 2015–2022 Redistributable (x64) — oficjalny link Microsoftu.
const VC_REDIST_URL = "https://aka.ms/vs/17/release/vc_redist.x64.exe";
const VC_DLLS = ["vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll"];

function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024, ...opts })
    .toString()
    .trim();
}

function which(names) {
  for (const n of names) {
    try {
      if (process.platform === "win32") sh("where", [n]);
      else sh("sh", ["-c", `command -v ${n}`]);
      return n;
    } catch {
      // dalej
    }
  }
  return null;
}

function rm(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function dirSize(dir) {
  return walk(dir).reduce((s, f) => s + fs.lstatSync(f).size, 0);
}

function fetchTarball(target) {
  const pkg = PACKAGES[target];
  const dir = path.join(CACHE, "pg-tarballs");
  fs.mkdirSync(dir, { recursive: true });
  const name = `${pkg.replace("@", "").replace("/", "-")}-${PG_VERSION}.tgz`;
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) {
    console.log(`[pg] pobieram ${pkg}@${PG_VERSION}…`);
    sh("npm", ["pack", `${pkg}@${PG_VERSION}`, "--silent", "--pack-destination", dir], { shell: process.platform === "win32" });
  }
  if (!fs.existsSync(file)) throw new Error(`Nie znaleziono pobranego pliku ${file}`);
  return file;
}

/** Biblioteki Visual C++ z oficjalnego instalatora (7z rozpakowuje pakiet WiX Burn i pliki .cab). */
function fetchVcRuntime() {
  const dir = path.join(CACHE, "vcredist");
  const done = path.join(dir, "dlls");
  if (VC_DLLS.every((d) => fs.existsSync(path.join(done, d)))) return done;
  const sevenZip = which(["7z", "7za", "7zz"]);
  if (!sevenZip) throw new Error("Do przygotowania wersji Windows potrzebny jest 7-Zip (polecenie 7z).");
  rm(dir);
  fs.mkdirSync(dir, { recursive: true });
  const exe = path.join(dir, "vc_redist.x64.exe");
  console.log("[pg] pobieram Visual C++ Redistributable (x64)…");
  sh("curl", ["-fsSL", "-o", exe, VC_REDIST_URL]);
  fs.mkdirSync(done, { recursive: true });
  // Instalator WiX Burn: kontener z pakietami to archiwum CAB doklejone do .exe, a w nim kolejne
  // pliki CAB (bez rozszerzeń). Wycinamy każdy CAB po sygnaturze i rozpakowujemy rekurencyjnie.
  const data = fs.readFileSync(exe);
  const cabs = [];
  for (let i = data.indexOf("MSCF\0\0\0\0", 0, "latin1"); i >= 0; i = data.indexOf("MSCF\0\0\0\0", i + 4, "latin1")) {
    const size = data.readUInt32LE(i + 8);
    if (size > 0 && i + size <= data.length) {
      const f = path.join(dir, `attached-${i}.cab`);
      fs.writeFileSync(f, data.subarray(i, i + size));
      cabs.push(f);
    }
  }
  const seen = new Set();
  const extract = (file, depth) => {
    if (depth > 3 || seen.has(file)) return;
    seen.add(file);
    const head = Buffer.alloc(4);
    const fd = fs.openSync(file, "r");
    fs.readSync(fd, head, 0, 4, 0);
    fs.closeSync(fd);
    if (head.toString("latin1") !== "MSCF") return;
    const out = path.join(dir, "x-" + crypto.createHash("md5").update(file).digest("hex").slice(0, 10));
    try {
      sh(sevenZip, ["x", "-y", `-o${out}`, file]);
    } catch {
      return;
    }
    for (const g of walk(out)) {
      const base = path.basename(g).toLowerCase().replace(/_amd64$/, "");
      if (VC_DLLS.includes(base) && !fs.existsSync(path.join(done, base))) fs.copyFileSync(g, path.join(done, base));
      else extract(g, depth + 1);
    }
  };
  for (const c of cabs) extract(c, 0);
  const missing = VC_DLLS.filter((d) => !fs.existsSync(path.join(done, d)));
  if (missing.length) throw new Error(`Nie znaleziono w vc_redist.x64.exe: ${missing.join(", ")}`);
  // Sprawdzamy, że to 64-bitowe biblioteki (PE32+).
  for (const d of VC_DLLS) {
    const buf = fs.readFileSync(path.join(done, d));
    const pe = buf.readUInt32LE(0x3c);
    if (buf.readUInt16LE(pe + 4) !== 0x8664) throw new Error(`${d} nie jest biblioteką x64`);
  }
  return done;
}

/** Zależności Mach-O (@rpath / @loader_path) — do usunięcia nieużywanych duplikatów bibliotek. */
function machoDeps(file, arch, tool) {
  let out = "";
  try {
    out =
      tool === "otool"
        ? sh("otool", ["-arch", arch, "-L", file])
        : sh(tool, ["--macho", "--dylibs-used", `--arch=${arch}`, file]);
  } catch {
    return [];
  }
  return out
    .split("\n")
    .slice(1)
    .map((l) => l.trim().split(" (")[0])
    .filter((l) => l.startsWith("@rpath/") || l.startsWith("@loader_path/"))
    .map((l) => path.basename(l));
}

function pruneDarwin(dir, arch) {
  const lipoArch = arch === "arm64" ? "arm64" : "x86_64";
  const lipo = which(["llvm-lipo", "llvm-lipo-18", "llvm-lipo-17", "lipo"]);
  // Linux: llvm-objdump (pakiet llvm); macOS: otool (Xcode Command Line Tools).
  const objdump = which(["llvm-objdump", "llvm-objdump-18", "llvm-objdump-17", "otool"]);
  if (!objdump) throw new Error("Do przygotowania wersji macOS potrzebny jest llvm-objdump (pakiet llvm) albo otool.");
  const lib = path.join(dir, "lib");
  // 1) Zostawiamy tylko biblioteki osiągalne z bin/* i lib/postgresql/* (pakiet zawiera kopie
  //    zamiast dowiązań, np. libicudata.dylib, libicudata.68.dylib i libicudata.68.2.dylib po 55 MB).
  const needed = new Set();
  const queue = [...walk(path.join(dir, "bin")), ...walk(path.join(lib, "postgresql"))];
  while (queue.length) {
    const f = queue.pop();
    for (const dep of machoDeps(f, lipoArch, objdump)) {
      if (!needed.has(dep) && fs.existsSync(path.join(lib, dep))) {
        needed.add(dep);
        queue.push(path.join(lib, dep));
      }
    }
  }
  for (const e of fs.readdirSync(lib, { withFileTypes: true })) {
    if (e.isFile() && !needed.has(e.name)) rm(path.join(lib, e.name));
  }
  console.log(`[pg] darwin: biblioteki potrzebne (${needed.size}): ${[...needed].sort().join(", ")}`);
  // 2) Zostawiamy jedną architekturę (lipo -thin zachowuje podpis wycinka).
  if (lipo) {
    for (const f of [...walk(path.join(dir, "bin")), ...walk(lib)]) {
      let info = "";
      try {
        info = sh(lipo, ["-info", f]);
      } catch {
        continue;
      }
      if (!info.includes("Architectures in the fat file")) continue;
      const tmp = `${f}.thin`;
      sh(lipo, ["-thin", lipoArch, "-output", tmp, f]);
      const mode = fs.statSync(f).mode;
      fs.renameSync(tmp, f);
      fs.chmodSync(f, mode);
    }
  } else {
    console.warn("[pg] brak lipo — binaria macOS pozostaną uniwersalne (większy rozmiar).");
  }
  // 3) Identyczne kopie (np. libicudata.68.dylib = libicudata.68.2.dylib) → dowiązania symboliczne.
  const byHash = new Map();
  for (const f of fs.readdirSync(lib).sort()) {
    const p = path.join(lib, f);
    if (!fs.lstatSync(p).isFile()) continue;
    const h = crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
    const first = byHash.get(h);
    if (!first) {
      byHash.set(h, f);
      continue;
    }
    // Zostawiamy plik o najdłuższej nazwie (pełna wersja), krótsze nazwy jako dowiązania.
    const [keep, link] = first.length >= f.length ? [first, f] : [f, first];
    rm(path.join(lib, link));
    if (!fs.existsSync(path.join(lib, keep))) fs.renameSync(p, path.join(lib, keep));
    fs.symlinkSync(keep, path.join(lib, link));
    byHash.set(h, keep);
  }
}

function hydrateSymlinks(pkgDir) {
  const file = path.join(pkgDir, "native", "pg-symlinks.json");
  if (!fs.existsSync(file)) return;
  for (const { source, target } of JSON.parse(fs.readFileSync(file, "utf8"))) {
    const src = path.join(pkgDir, source);
    const dst = path.join(pkgDir, target);
    if (!fs.existsSync(dst)) fs.symlinkSync(path.relative(path.dirname(dst), src), dst);
  }
}

export function preparePostgres(target) {
  if (!PACKAGES[target]) throw new Error(`Nieznana platforma: ${target} (dostępne: ${Object.keys(PACKAGES).join(", ")})`);
  const outDir = path.join(OUT, target);
  const stamp = path.join(outDir, ".omnitoring-pg");
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8").trim() === PG_VERSION) {
    console.log(`[pg] ${target}: gotowe (${PG_VERSION}, ${(dirSize(outDir) / 1e6).toFixed(1)} MB)`);
    return outDir;
  }
  const tgz = fetchTarball(target);
  const tmp = path.join(CACHE, `pg-extract-${target}`);
  rm(tmp);
  fs.mkdirSync(tmp, { recursive: true });
  sh("tar", ["xzf", tgz, "-C", tmp]);
  const pkgDir = path.join(tmp, "package");
  hydrateSymlinks(pkgDir);
  rm(outDir);
  fs.mkdirSync(path.dirname(outDir), { recursive: true });
  fs.renameSync(path.join(pkgDir, "native"), outDir);
  rm(path.join(outDir, "pg-symlinks.json"));
  rm(path.join(outDir, "include"));
  rm(path.join(outDir, "lib", "pkgconfig"));
  // Tłumaczenia komunikatów (serwer działa z lc_messages = 'C') i dokumentacja.
  for (const share of [path.join(outDir, "share"), path.join(outDir, "share", "postgresql")]) {
    rm(path.join(share, "locale"));
    rm(path.join(share, "doc"));
  }
  for (const f of walk(path.join(outDir, "lib"))) {
    if (/\.(a|lib|pdb)$/i.test(f)) rm(f);
  }
  if (target === "win32-x64") {
    const bin = path.join(outDir, "bin");
    // DLL-e pgAdmina/wxWidgets i bibliotek klienckich nie są potrzebne serwerowi.
    for (const f of fs.readdirSync(bin)) {
      if (/^wx|^libcurl|^testplug|^icuio|^icutu|^libecpg|^libpgtypes|^libxslt/i.test(f)) rm(path.join(bin, f));
    }
    const vc = fetchVcRuntime();
    for (const d of VC_DLLS) fs.copyFileSync(path.join(vc, d), path.join(bin, d));
  }
  if (target.startsWith("darwin-")) pruneDarwin(outDir, target.split("-")[1]);
  if (!target.startsWith("win32")) {
    for (const n of ["initdb", "pg_ctl", "postgres"]) fs.chmodSync(path.join(outDir, "bin", n), 0o755);
  }
  fs.writeFileSync(stamp, `${PG_VERSION}\n`);
  rm(tmp);
  console.log(`[pg] ${target}: ${(dirSize(outDir) / 1e6).toFixed(1)} MB → ${path.relative(ROOT, outDir)}`);
  return outDir;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const targets = process.argv.slice(2);
  if (!targets.length) targets.push(`${process.platform}-${process.arch}`);
  for (const t of targets) preparePostgres(t);
}
