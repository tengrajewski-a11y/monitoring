// Renderuje PNG ikon (instalator / PWA / apple-icon), favicon.ico oraz obraz OG.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const root = process.argv[2];
const brand = path.join(root, "public/brand");
const app = path.join(root, "src/app");
const svg = fs.readFileSync(path.join(brand, "omnitoring-app-icon.svg"), "utf8");

const b = await chromium.launch();

async function renderSvg(size) {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  await p.setContent(
    `<html><body style="margin:0;background:transparent">${svg.replace(
      /width="1024" height="1024"/,
      `width="${size}" height="${size}"`,
    )}</body></html>`,
  );
  const buf = await p.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  await p.close();
  return buf;
}

const pngs = {};
for (const s of [16, 32, 48, 180, 192, 512, 1024]) pngs[s] = await renderSvg(s);

fs.writeFileSync(path.join(brand, "omnitoring-app-icon-1024.png"), pngs[1024]);
fs.writeFileSync(path.join(brand, "omnitoring-app-icon-512.png"), pngs[512]);
fs.writeFileSync(path.join(brand, "omnitoring-app-icon-192.png"), pngs[192]);
fs.writeFileSync(path.join(app, "apple-icon.png"), pngs[180]);
fs.writeFileSync(path.join(app, "icon.svg"), svg);

// favicon.ico — kontener ICO z osadzonymi PNG 16/32/48
const entries = [16, 32, 48].map((s) => ({ s, data: pngs[s] }));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(entries.length, 4);
let offset = 6 + 16 * entries.length;
const dir = [];
for (const e of entries) {
  const d = Buffer.alloc(16);
  d.writeUInt8(e.s, 0);
  d.writeUInt8(e.s, 1);
  d.writeUInt8(0, 2);
  d.writeUInt8(0, 3);
  d.writeUInt16LE(1, 4);
  d.writeUInt16LE(32, 6);
  d.writeUInt32LE(e.data.length, 8);
  d.writeUInt32LE(offset, 12);
  offset += e.data.length;
  dir.push(d);
}
fs.writeFileSync(path.join(app, "favicon.ico"), Buffer.concat([header, ...dir, ...entries.map((e) => e.data)]));

// Obraz Open Graph 1200×630
const og = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "og.html"), "utf8")
  .replaceAll("{{BRAND}}", "file://" + brand);
const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
const ogFile = path.join(path.dirname(new URL(import.meta.url).pathname), "og.rendered.html");
fs.writeFileSync(ogFile, og);
await p.goto("file://" + ogFile, { waitUntil: "networkidle" });
await p.waitForTimeout(400);
await p.screenshot({ path: path.join(app, "opengraph-image.png") });
await b.close();
console.log("ok");
