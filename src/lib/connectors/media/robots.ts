/**
 * robots.txt (RFC 9309) — konektory mediów pobierają kanał/sitemapę tylko wtedy, gdy
 * robots.txt wydawcy na to pozwala. Grupa reguł: najpierw ta, której nazwa jest
 * zawarta w naszym tokenie User-Agent („trinitytrustmonitor”), potem „*”.
 * Rozstrzygnięcie: najdłuższe pasujące Allow/Disallow (remis — Allow), wzorce `*` i `$`.
 *
 * Brak robots.txt (404) = wszystko dozwolone. Odmowa dostępu do samego robots.txt
 * (401/403) — RFC 9309 §2.3.1.3 formalnie pozwala wtedy pobierać, ale interpretujemy to
 * ostrożnie jako „wydawca nie życzy sobie automatów” (status blocked) i nie obchodzimy tego.
 */
import { fetchText, HttpError, mediaUserAgent } from "./http";

export type RobotsRules = { allow: string[]; disallow: string[] };
export type Robots = { groups: Map<string, RobotsRules>; sitemaps: string[] };

export function parseRobots(txt: string): Robots {
  const groups = new Map<string, RobotsRules>();
  const sitemaps: string[] = [];
  let current: string[] = [];
  let lastWasAgent = false;
  for (const rawLine of txt.replace(/^﻿/, "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === "user-agent") {
      if (!lastWasAgent) current = [];
      const ua = value.toLowerCase();
      current.push(ua);
      if (!groups.has(ua)) groups.set(ua, { allow: [], disallow: [] });
      lastWasAgent = true;
      continue;
    }
    if (key === "sitemap") {
      if (value) sitemaps.push(value);
      continue;
    }
    lastWasAgent = false;
    if (key === "allow" || key === "disallow") {
      for (const ua of current) {
        const g = groups.get(ua)!;
        if (value) (key === "allow" ? g.allow : g.disallow).push(value);
      }
    }
  }
  return { groups, sitemaps };
}

function toRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split("*")
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`);
}

/** Token produktu z User-Agent ("TrinityTrustMonitor/1.0 (…)" -> "trinitytrustmonitor"). */
export function userAgentToken(ua = mediaUserAgent()): string {
  return ua.split(/[/\s]/)[0].toLowerCase();
}

/** Czy ścieżka (z query) jest dozwolona dla naszego automatu. */
export function isPathAllowed(robots: Robots, pathWithQuery: string, uaToken = userAgentToken()): boolean {
  const specific = [...robots.groups.entries()].find(([k]) => k !== "*" && k.length > 0 && uaToken.includes(k));
  const rules = specific?.[1] ?? robots.groups.get("*");
  if (!rules) return true;
  let best = { len: -1, allow: true };
  for (const a of rules.allow) if (toRegex(a).test(pathWithQuery) && a.length > best.len) best = { len: a.length, allow: true };
  for (const d of rules.disallow) if (toRegex(d).test(pathWithQuery) && d.length > best.len) best = { len: d.length, allow: false };
  return best.allow;
}

/** Strona-wyzwanie systemów anty-botowych (zamiast treści) — traktujemy jak odmowę dostępu. */
export function isBotChallenge(html: string): boolean {
  return /_Incapsula_Resource|Just a moment\.\.\.|cf-mitigated|challenge-platform|captcha-delivery|px-captcha|sgcaptcha|Access Denied/i.test(
    html.slice(0, 20_000),
  );
}

export type RobotsVerdict = { allowed: true } | { allowed: false; reason: string };

/** Pamięć podręczna robots.txt na czas procesu (TTL 6 h) — jedno pobranie na host. */
const cache = new Map<string, { at: number; robots: Robots | "forbidden" }>();
const TTL_MS = 6 * 3600_000;

export async function loadRobots(origin: string, fetcher: typeof fetchText = fetchText): Promise<Robots | "forbidden"> {
  const hit = cache.get(origin);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.robots;
  let robots: Robots | "forbidden";
  try {
    const { text } = await fetcher(`${origin}/robots.txt`, { timeoutMs: 10_000, maxBytes: 500_000, headers: { Accept: "text/plain" } });
    // Strona HTML zamiast robots.txt: wyzwanie anty-botowe (Imperva, Cloudflare…) = odmowa;
    // inna strona (np. przekierowanie na stronę główną) = brak reguł.
    if (/<html[\s>]/i.test(text.slice(0, 500))) robots = isBotChallenge(text) ? "forbidden" : parseRobots("");
    else robots = parseRobots(text);
  } catch (err) {
    if (err instanceof HttpError && (err.status === 401 || err.status === 403)) robots = "forbidden";
    else robots = parseRobots(""); // 404 / 5xx / sieć — brak reguł
  }
  cache.set(origin, { at: Date.now(), robots });
  return robots;
}

export async function checkRobots(url: string, fetcher: typeof fetchText = fetchText): Promise<RobotsVerdict> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { allowed: false, reason: "niepoprawny adres" };
  }
  const robots = await loadRobots(u.origin, fetcher);
  if (robots === "forbidden") return { allowed: false, reason: "robots.txt niedostępny (401/403) — wydawca blokuje automaty" };
  if (!isPathAllowed(robots, `${u.pathname}${u.search}`)) return { allowed: false, reason: "zablokowane przez robots.txt" };
  return { allowed: true };
}

/** Tylko do testów. */
export function clearRobotsCache() {
  cache.clear();
}
