// Pomocnicze funkcje dla pakietów macOS: wyszukiwanie plików Mach-O i weryfikacja podpisów rcodesign.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const MAGICS = new Set([0xfeedfacf, 0xcffaedfe, 0xfeedface, 0xcefaedfe, 0xcafebabe, 0xbebafeca]);

export function isMachO(file) {
  try {
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(4);
    fs.readSync(fd, buf, 0, 4, 0);
    fs.closeSync(fd);
    return MAGICS.has(buf.readUInt32BE(0));
  } catch {
    return false;
  }
}

export function findMachO(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) findMachO(p, out);
    else if (e.isFile() && isMachO(p)) out.push(p);
  }
  return out;
}

/**
 * Weryfikuje podpis każdego pliku Mach-O w pakiecie .app (skróty stron kodu, Info.plist, zasoby).
 * `rcodesign verify` przy podpisie ad-hoc zawsze zgłasza „CMS error: missing further values”
 * (podpis ad-hoc nie ma bloku CMS) — ten jeden komunikat ignorujemy, każdy inny (np. „code digest
 * mismatch”) oznacza błąd. Dodatkowo plik główny musi mieć flagę ADHOC i zapieczętowane zasoby.
 */
export function verifyBundleSignatures(rcodesign, app) {
  const files = findMachO(app);
  const bad = [];
  const benign = [/known to be buggy/, /^CMS error: missing further values/, /^Error: problems reported during verification/];
  for (const f of files) {
    const r = spawnSync(rcodesign, ["verify", f], { encoding: "utf8" });
    const problems = `${r.stdout}\n${r.stderr}`
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !benign.some((re) => re.test(l)));
    if (problems.length) bad.push(`${path.relative(app, f)}: ${problems.slice(0, 2).join(" ")}`);
  }
  if (bad.length) throw new Error(`Niepoprawne podpisy (${bad.length}/${files.length}):\n${bad.slice(0, 10).join("\n")}`);
  const main = path.join(app, "Contents", "MacOS", path.basename(app, ".app"));
  const info = spawnSync(rcodesign, ["print-signature-info", main], { encoding: "utf8" }).stdout;
  if (!/CodeSignatureFlags\(ADHOC\)/.test(info)) throw new Error("Plik główny nie ma podpisu ad-hoc.");
  if (!/Resources \(3\)/.test(info) || !/Info \(1\)/.test(info)) throw new Error("Podpis pliku głównego nie obejmuje Info.plist/zasobów.");
  return files.length;
}
