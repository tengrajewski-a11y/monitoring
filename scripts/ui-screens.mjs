#!/usr/bin/env node
/**
 * QA wizualne Omnitoring — zrzuty ekranów wszystkich stron (telefon/desktop,
 * jasny/ciemny) + automatyczne kontrole:
 *  - błędy konsoli i nieobsłużone wyjątki strony,
 *  - poziome przewijanie strony (szerokość dokumentu > viewport),
 *  - widoczność fokusu klawiatury (kilka Tab na stronie głównej),
 *  - odpowiedzi HTTP ≥ 400 dla dokumentu.
 *
 * Wymaga uruchomionej aplikacji (np. `npx next dev -p 3106`) i Playwrighta:
 *   NODE_PATH=/opt/node22/lib/node_modules node scripts/ui-screens.mjs
 *
 * Zmienne: BASE_URL (domyślnie http://localhost:3106), WIDTHS (np. "390,768,1440"),
 * SCHEMES ("light,dark"), PALETTES ("calm,full" — „Pełny kolor” tylko dla stron
 * z listy FULL_PAGES), ONLY (fragment nazwy strony), ADMIN_EMAIL/ADMIN_PASSWORD
 * (domyślnie z .env). Strony z `branze` ustawiają ciasteczko globalnego filtra
 * branż. Wynik: screenshots/*.png (+ sufiks -full) + screenshots/report.json.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const outDir = path.join(root, "screenshots");
fs.mkdirSync(outDir, { recursive: true });

function readEnv() {
  const env = {};
  try {
    for (const line of fs.readFileSync(path.join(root, ".env"), "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/);
      if (m) env[m[1]] = m[2];
    }
  } catch {
    /* brak .env */
  }
  return env;
}

const env = { ...readEnv(), ...process.env };
const BASE = env.BASE_URL || "http://localhost:3106";
const EMAIL = env.ADMIN_EMAIL || "admin@trinity-trust.pl";
const PASSWORD = env.ADMIN_PASSWORD;
const WIDTHS = (env.WIDTHS || "390,1440").split(",").map(Number);
const SCHEMES = (env.SCHEMES || "light,dark").split(",");
const ONLY = env.ONLY || "";
const PALETTES = (env.PALETTES || "calm,full").split(",");
/** Kluczowe strony fotografowane także w wariancie „Pełny kolor”. */
const FULL_PAGES = new Set(["przeglad", "przeglad-branze", "monitoring", "pozycja", "alerty", "komisje-branze", "media", "szukaj", "login"]);
const FILTER = "energetyka-i-klimat,technologie";

if (!PASSWORD) {
  console.error("Brak ADMIN_PASSWORD (w .env lub zmiennej środowiskowej).");
  process.exit(2);
}

const browser = await chromium.launch();
const report = [];

async function login(context) {
  const page = await context.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill("#email", EMAIL);
  await page.fill("#password", PASSWORD);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 }), page.click("button[type=submit]")]);
  await page.close();
}

async function discover(context) {
  const page = await context.newPage();
  await page.goto(`${BASE}/monitoring`);
  const item = await page.locator('a[href^="/monitoring/"]').first().getAttribute("href").catch(() => null);
  await page.goto(`${BASE}/komisje`);
  const committee = await page.locator('a[href^="/komisje/"]').first().getAttribute("href").catch(() => null);
  await page.goto(`${BASE}/sejm`);
  const first = async (sel) => page.locator(sel).first().getAttribute("href", { timeout: 3000 }).catch(() => null);
  const sejmDay = await first('a[href^="/sejm/"][href*="-"]:not([href*="szukaj"])');
  const record = await first('a[href^="/sejm/komisje/"]');
  let statement = null;
  if (sejmDay) {
    await page.goto(`${BASE}${sejmDay}`);
    statement = await first('a[href^="/sejm/wypowiedz/"]');
  }
  await page.goto(`${BASE}/ludzie`);
  const mp = await first('a[href^="/ludzie/"]');
  await page.close();
  return { item, committee, sejmDay, record, statement, mp };
}

const authed = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await login(authed);
const state = await authed.storageState();
const { item, committee, sejmDay, record, statement, mp } = await discover(authed);
await authed.close();

const PAGES = [
  ["przeglad", "/"],
  ["przeglad-branze", "/", { branze: FILTER }],
  ["monitoring", "/monitoring"],
  ["monitoring-branze", "/monitoring", { branze: FILTER }],
  ["monitoring-filtr", "/monitoring?dziedzina=energetyka-i-klimat"],
  ...(item ? [["pozycja", item]] : []),
  ["dziedziny", "/dziedziny"],
  ["media", "/media"],
  ["komisje", "/komisje"],
  ["komisje-branze", "/komisje", { branze: FILTER }],
  ...(committee ? [["komisja", committee]] : []),
  ["alerty", "/alerty"],
  ["admin-uzytkownicy", "/panel-admina/uzytkownicy"],
  ["admin-klienci", "/panel-admina/klienci"],
  ["admin-dziedziny", "/panel-admina/dziedziny"],
  ["sejm", "/sejm"],
  ["sejm-szukaj", "/sejm/szukaj?q=elektrownia%20j%C4%85drowa"],
  ...(sejmDay ? [["sejm-dzien", sejmDay]] : []),
  ...(record ? [["sejm-zapis-komisji", record]] : []),
  ...(statement ? [["sejm-wypowiedz", statement]] : []),
  ["ludzie", "/ludzie"],
  ["ludzie-komisje", "/ludzie?widok=komisje&komisja=ESK#sklad"],
  ["ludzie-kluby", "/ludzie?widok=kluby"],
  ...(mp ? [["posel", mp]] : []),
  ["szukaj", "/szukaj?q=ceny%20energii%20dla%20firm"],
  ["social", "/media?typ=SOCIAL"],
  ["admin-frazy", "/panel-admina/frazy"],
  ["dziennik", "/dziennik"],
  ["procesy", "/procesy"],
  ["klienci", "/klienci"],
  ["klient", "/klienci/trinity-trust-demo"],
  ["ekosystem", "/ludzie/ekosystem"],
  ["stan-danych", "/panel-admina/stan-danych"],
  ["nie-znaleziono", "/nie-ma-takiej-strony"],
  ["login", "/login", { anonymous: true }],
].filter(([name]) => !ONLY || name.includes(ONLY));

for (const palette of PALETTES) {
for (const scheme of SCHEMES) {
  for (const width of WIDTHS) {
    const height = width < 600 ? 844 : width < 1100 ? 1024 : 900;
    const context = await browser.newContext({
      viewport: { width, height },
      colorScheme: scheme,
      deviceScaleFactor: width < 600 ? 2 : 1,
      isMobile: width < 600,
      hasTouch: width < 600,
      storageState: state,
    });
    const anon = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, isMobile: width < 600 });
    for (const c of [context, anon]) {
      await c.addInitScript((p) => {
        try {
          if (p === "full") localStorage.setItem("omni-palette", "full");
          else localStorage.removeItem("omni-palette");
        } catch {
          /* brak localStorage */
        }
      }, palette);
    }

    for (const [name, url, opts = {}] of PAGES) {
      if (palette === "full" && !FULL_PAGES.has(name)) continue;
      const ctx = opts.anonymous ? anon : context;
      await ctx.clearCookies({ name: "omni-branze" });
      if (opts.branze) await ctx.addCookies([{ name: "omni-branze", value: opts.branze, url: BASE }]);
      const page = await ctx.newPage();
      const errors = [];
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text().slice(0, 300));
      });
      page.on("pageerror", (e) => errors.push(`pageerror: ${String(e).slice(0, 300)}`));
      const res = await page.goto(`${BASE}${url}`, { waitUntil: "load", timeout: 60000 }).catch((e) => {
        errors.push(`goto: ${e}`);
        return null;
      });
      // W buildzie produkcyjnym Next.js prefetchuje linki — czekamy na ciszę w sieci, ale z limitem.
      await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(250);
      // Strony 404 celowo zwracają status 404 — to nie błąd konsoli.
      if (opts.expect404 || name === "nie-znaleziono" || name === "wkrotce-sejm") {
        for (let i = errors.length - 1; i >= 0; i--) if (/status of 404/.test(errors[i])) errors.splice(i, 1);
      }
      // Porównanie z zadaną szerokością (na mobile Chromium poszerza viewport układu, gdy coś wystaje).
      const overflow = await page.evaluate((w) => document.documentElement.scrollWidth - w, width);
      const file = path.join(outDir, `${name}-${width}-${scheme}${palette === "full" ? "-full" : ""}.png`);
      await page.screenshot({ path: file, fullPage: true });

      let focus = null;
      if (name === "przeglad" || name === "login") {
        const samples = [];
        for (let i = 0; i < 4; i++) {
          await page.keyboard.press("Tab");
          samples.push(
            await page.evaluate(() => {
              const el = document.activeElement;
              // Pomijamy body i nakładkę narzędzi deweloperskich Next.js (tylko w `next dev`).
              if (!el || el === document.body || el.tagName === "NEXTJS-PORTAL") return null;
              const cs = getComputedStyle(el);
              const visible =
                (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) ||
                (cs.boxShadow && cs.boxShadow !== "none");
              return { tag: el.tagName, text: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 40), visible };
            }),
          );
        }
        focus = samples;
        if (samples.some((s) => s && !s.visible)) errors.push("fokus: element bez widocznego wskaźnika");
      }

      const entry = {
        page: name,
        url,
        width,
        scheme,
        palette,
        status: res?.status() ?? null,
        horizontalOverflowPx: overflow,
        consoleErrors: errors,
        focus,
        file: path.relative(root, file),
      };
      report.push(entry);
      const flags = [
        entry.status && entry.status >= 400 && entry.page !== "nie-znaleziono" && entry.page !== "wkrotce-sejm" ? `HTTP ${entry.status}` : null,
        overflow > 0 ? `poziomy scroll +${overflow}px` : null,
        errors.length ? `${errors.length} błąd(y) konsoli` : null,
      ].filter(Boolean);
      console.log(
        `${flags.length ? "✗" : "✓"} ${name.padEnd(20)} ${String(width).padStart(4)} ${scheme.padEnd(5)} ${palette.padEnd(4)} ${flags.join(", ")}`,
      );
      for (const e of errors) console.log(`    · ${e}`);
      await page.close();
    }
    await context.close();
    await anon.close();
  }
}
}

await browser.close();
fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
const problems = report.filter((r) => r.horizontalOverflowPx > 0 || r.consoleErrors.length);
console.log(`\nZrzuty: ${outDir} (${report.length}). Problemy: ${problems.length}.`);
process.exitCode = problems.length ? 1 : 0;
