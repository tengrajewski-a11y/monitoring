import type { NextConfig } from "next";

// ─── Nagłówki bezpieczeństwa (ekspert C) ─────────────────────────────────────
// CSP bez nonce (strony są dynamiczne, ale nonce wymagałby zmian w proxy i
// wyłączenia cache) — 'unsafe-inline' dla skryptów jest potrzebne dla
// skryptów inline Next.js; reszta polityki (frame-ancestors, form-action,
// object-src, base-uri, connect-src) nadal znacząco ogranicza skutki XSS.
// Brak `upgrade-insecure-requests` i HSTS: aplikacja desktopowa działa na
// http://127.0.0.1 — HSTS ustawia Nginx na VPS (deploy/nginx.conf.example).
const isDev = process.env.NODE_ENV === "development";
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];
// ─────────────────────────────────────────────────────────────────────────────

// Aplikacja desktopowa (Electron, `npm run desktop:build`) potrzebuje samodzielnego
// serwera z `.next/standalone`. Włączane tylko przez NEXT_OUTPUT=standalone — build
// na VPS / Vercelu pozostaje bez zmian. Korzeń śledzenia plików = katalog projektu
// (inaczej Next może wybrać katalog nadrzędny z innym package-lock.json).
const standalone: Partial<NextConfig> =
  process.env.NEXT_OUTPUT === "standalone"
    ? { output: "standalone", outputFileTracingRoot: process.cwd(), turbopack: { root: process.cwd() } }
    : {};

const nextConfig: NextConfig = {
  ...standalone,
  poweredByHeader: false,
  experimental: {
    serverActions: {
      // Whisper API przyjmuje pliki do 25MB — zostawiamy zapas na narzut multipart/form-data.
      bodySizeLimit: "30mb",
    },
    // Proxy (src/proxy.ts) buforuje treść żądania — domyślnie tylko 10MB, co
    // obcinałoby upload nagrań (Server Action na /komisje/[code]) do 10MB.
    proxyClientMaxBodySize: "30mb",
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
