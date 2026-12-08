// Generuje źródła SVG marki Omnitoring (symbol, wordmark, ikona aplikacji).
// Użycie (poza projektem, w katalogu z zainstalowanym `opentype.js`):
//   node gen-brand.mjs <repo>/public/brand <Newsreader-500-opsz72.ttf>
// Następnie: NODE_PATH=<globalne node_modules z playwright> node render-icons.mjs <repo>
import fs from "node:fs";
import path from "node:path";
import opentype from "opentype.js";

const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });

const INK = "#0E1120";
const INK_DARK = "#E9EBF3";
const ACCENT = "#4F46E5";
const ACCENT_DARK = "#8B87FF";

// --- Symbol: pierścień z 5 segmentów (kanały) wokół jednego rdzenia (inteligencja) ---
// viewBox 64×64, środek (32,32). Segmenty jako łuki z zaokrąglonymi końcami.
function arcPath(cx, cy, r, a0, a1) {
  const rad = (d) => ((d - 90) * Math.PI) / 180;
  const x0 = cx + r * Math.cos(rad(a0));
  const y0 = cy + r * Math.sin(rad(a0));
  const x1 = cx + r * Math.cos(rad(a1));
  const y1 = cy + r * Math.sin(rad(a1));
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function symbolParts({ r = 23, stroke = 6.5, segments = 5, gapDeg = 21, core = 8, rotate = 18 } = {}) {
  const step = 360 / segments;
  const arcs = [];
  for (let i = 0; i < segments; i++) {
    const a0 = rotate + i * step + gapDeg / 2;
    const a1 = rotate + (i + 1) * step - gapDeg / 2;
    arcs.push(arcPath(32, 32, r, a0, a1));
  }
  return { d: arcs.join(""), stroke, core };
}

function symbolSvg({ ring, coreColor, bg = null, size = 64, pad = 0, rx = 0 }) {
  const { d, stroke, core } = symbolParts();
  const scale = (size - pad * 2) / 64;
  const bgRect = bg
    ? `<rect width="${size}" height="${size}" rx="${rx}" fill="${bg}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${bgRect}<g transform="translate(${pad} ${pad}) scale(${scale})"><path d="${d}" fill="none" stroke="${ring}" stroke-width="${stroke}" stroke-linecap="round"/><circle cx="32" cy="32" r="${core}" fill="${coreColor}"/></g></svg>\n`;
}

// Symbol (kolor)
fs.writeFileSync(path.join(out, "omnitoring-symbol.svg"), symbolSvg({ ring: INK, coreColor: ACCENT }));
fs.writeFileSync(path.join(out, "omnitoring-symbol-dark.svg"), symbolSvg({ ring: INK_DARK, coreColor: ACCENT_DARK }));
fs.writeFileSync(path.join(out, "omnitoring-symbol-mono.svg"), symbolSvg({ ring: "currentColor", coreColor: "currentColor" }));

// Ikona aplikacji (instalator, PWA, favicon): kafel z gradientem indygo, biały symbol.
const { d, stroke, core } = symbolParts();
const appIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#6A62F7"/>
      <stop offset="1" stop-color="#3A31C2"/>
    </linearGradient>
    <radialGradient id="h" cx="0.28" cy="0.18" r="0.9">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.20"/>
      <stop offset="0.6" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1024" height="1024" rx="228" fill="url(#g)"/>
  <rect width="1024" height="1024" rx="228" fill="url(#h)"/>
  <g transform="translate(160 160) scale(11)">
    <path d="${d}" fill="none" stroke="#ffffff" stroke-width="${stroke}" stroke-linecap="round"/>
    <circle cx="32" cy="32" r="${core}" fill="#ffffff"/>
  </g>
</svg>
`;
fs.writeFileSync(path.join(out, "omnitoring-app-icon.svg"), appIconSvg);

// --- Wordmark: symbol + "Omnitoring" (Newsreader 500, opsz 72) jako ścieżki ---
const buf = fs.readFileSync(process.argv[3]); const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const fontSize = 46;
const unitsPerEm = font.unitsPerEm;
const capH = (font.tables.os2.sCapHeight || 0.68 * unitsPerEm) / unitsPerEm * fontSize;
const baseline = 32 + capH / 2;
const textX = 64 + 14;
const p = font.getPath("Omnitoring", textX, baseline, fontSize, { kerning: true, letterSpacing: -0.01 });
const bb = p.getBoundingBox();
const width = Math.ceil(bb.x2 + 2);
const textD = p.toPathData(2);

function wordmarkSvg(ink, coreColor) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="64" viewBox="0 0 ${width} 64" role="img" aria-label="Omnitoring"><title>Omnitoring</title><path d="${d}" fill="none" stroke="${ink}" stroke-width="${stroke}" stroke-linecap="round"/><circle cx="32" cy="32" r="${core}" fill="${coreColor}"/><path d="${textD}" fill="${ink}"/></svg>\n`;
}
fs.writeFileSync(path.join(out, "omnitoring-wordmark.svg"), wordmarkSvg(INK, ACCENT));
fs.writeFileSync(path.join(out, "omnitoring-wordmark-dark.svg"), wordmarkSvg(INK_DARK, ACCENT_DARK));

// Lockup z taglinem (dokumenty, instalator, materiały)
const tagFontSize = 13.5;
const lockupH = 92;
const tag = `<text x="${textX + 1}" y="84" font-family="Inter, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="${tagFontSize}" font-weight="500" letter-spacing="0.6" fill="#5D6478">All Channels. One Intelligence.</text>`;
fs.writeFileSync(
  path.join(out, "omnitoring-lockup.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${lockupH}" viewBox="0 0 ${width} ${lockupH}" role="img" aria-label="Omnitoring — All Channels. One Intelligence."><title>Omnitoring — All Channels. One Intelligence.</title><path d="${d}" fill="none" stroke="${INK}" stroke-width="${stroke}" stroke-linecap="round"/><circle cx="32" cy="32" r="${core}" fill="${ACCENT}"/><path d="${textD}" fill="${INK}"/>${tag}</svg>\n`,
);

console.log(JSON.stringify({ width, capH, symbolPath: d, stroke, core }, null, 2));
