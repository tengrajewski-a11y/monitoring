// Ikony aplikacji desktopowej z public/brand/omnitoring-app-icon-1024.png:
//   icon.png (1024, Linux), icon.ico (Windows: BMP 16–48 + PNG 64–256), icon.icns (macOS,
//   z marginesem jak ikony systemowe Big Sur+). Generowane przy każdym buildzie (sharp).
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

async function pngOf(src, size, { pad = 0 } = {}) {
  const inner = Math.round(size * (1 - 2 * pad));
  const img = await sharp(src).resize(inner, inner, { kernel: "lanczos3" }).png().toBuffer();
  if (!pad) return img;
  const off = Math.round((size - inner) / 2);
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: img, left: off, top: off }])
    .png()
    .toBuffer();
}

/** Wpis ICO w formacie DIB (BITMAPINFOHEADER, 32 bpp BGRA, od dołu + maska AND). */
async function dibOf(src, size) {
  const { data } = await sharp(src).resize(size, size, { kernel: "lanczos3" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = (y * size + x) * 4;
      const d = ((size - 1 - y) * size + x) * 4;
      pixels[d] = data[s + 2];
      pixels[d + 1] = data[s + 1];
      pixels[d + 2] = data[s];
      pixels[d + 3] = data[s + 3];
    }
  }
  const maskRow = Math.ceil(size / 32) * 4;
  const mask = Buffer.alloc(maskRow * size); // zera = piksel widoczny (o przezroczystości decyduje alfa)
  return Buffer.concat([header, pixels, mask]);
}

async function makeIco(src) {
  const entries = [];
  for (const s of [16, 24, 32, 48]) entries.push({ size: s, data: await dibOf(src, s) });
  for (const s of [64, 128, 256]) entries.push({ size: s, data: await pngOf(src, s) });
  const head = Buffer.alloc(6 + 16 * entries.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(entries.length, 4);
  let offset = head.length;
  entries.forEach((e, i) => {
    const o = 6 + i * 16;
    head.writeUInt8(e.size >= 256 ? 0 : e.size, o);
    head.writeUInt8(e.size >= 256 ? 0 : e.size, o + 1);
    head.writeUInt8(0, o + 2);
    head.writeUInt8(0, o + 3);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(e.data.length, o + 8);
    head.writeUInt32LE(offset, o + 12);
    offset += e.data.length;
  });
  return Buffer.concat([head, ...entries.map((e) => e.data)]);
}

async function makeIcns(src) {
  // Margines ~9% jak w szablonie ikon macOS 11+ (824 px treści na 1024 px).
  const pad = 0.0977;
  const types = [
    ["icp4", 16],
    ["icp5", 32],
    ["ic11", 32],
    ["icp6", 64],
    ["ic12", 64],
    ["ic07", 128],
    ["ic13", 256],
    ["ic08", 256],
    ["ic14", 512],
    ["ic09", 512],
    ["ic10", 1024],
  ];
  const chunks = [];
  for (const [type, size] of types) {
    const data = await pngOf(src, size, { pad });
    const h = Buffer.alloc(8);
    h.write(type, 0, "latin1");
    h.writeUInt32BE(data.length + 8, 4);
    chunks.push(h, data);
  }
  const body = Buffer.concat(chunks);
  const h = Buffer.alloc(8);
  h.write("icns", 0, "latin1");
  h.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([h, body]);
}

export async function makeIcons(root, outDir) {
  const src = path.join(root, "public", "brand", "omnitoring-app-icon-1024.png");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "icon.png"), await pngOf(src, 512));
  fs.writeFileSync(path.join(outDir, "icon.ico"), await makeIco(src));
  fs.writeFileSync(path.join(outDir, "icon.icns"), await makeIcns(src));
  // Linux: zestaw rozmiarów (electron-builder: linux.icon = katalog z <rozmiar>x<rozmiar>.png)
  const linuxDir = path.join(outDir, "icons");
  fs.mkdirSync(linuxDir, { recursive: true });
  for (const s of [16, 32, 48, 64, 128, 256, 512]) fs.writeFileSync(path.join(linuxDir, `${s}x${s}.png`), await pngOf(src, s));
}
